import { t } from '../i18n';
import { ConnectionLog, type ConnectionStage } from './connectionLog';
import { ConnectAbortedError, ConnectError, MissingPartError, PickerCancelledError, StepTimeoutError, describeError, hintFor, isPickerCancelled } from './connectError';
import { GattLink, ProtocolLink, fullUuid, shortUuid, uuidName } from './gattLink';
import { MetricsCompleter } from './metricsCompleter';
import { candidates, pickerOptions, protocolLabel, simplerOptions, type ProtocolChoice, type RowerProtocol } from './protocols';
import { Emitter, type ConnectionState, type RowerSource } from './rowerSource';
import type { RowerMetrics } from './types';

export { ConnectAbortedError, ConnectError, PickerCancelledError } from './connectError';

const AVAILABILITY_TIMEOUT_MS = 1500;
/** Android often fails the first connection to a device it has just found. */
/** A picker that fails this fast was never shown. */
const REFUSED_WITHIN_MS = 300;
const CONNECT_TRIES = 3;
const CONNECT_TIMEOUT_MS = 12000;
const RETRY_PAUSE_MS = 800;
/** Connected but silent for this long: the next protocol joins in, and the user is told. */
const NO_DATA_MS = 12000;
/** Data stopped for this long: a line in the log. */
const SILENCE_MS = 10000;
/** How long an unknown device is listened to for the diagnosis. */
const LISTEN_MS = 20000;
/** Time for a better protocol to show the same strokes, when a fallback notices them first. */
const DECIDE_MS = 5000;

const DEVICE_INFO = 0x180a;
const DEVICE_INFO_FIELDS: ReadonlyArray<[number, string]> = [
  [0x2a29, 'Hersteller'],
  [0x2a24, 'Modell'],
  [0x2a26, 'Firmware'],
  [0x2a28, 'Software'],
];

export type BluetoothSupport =
  | { ok: true }
  | { ok: false; reason: 'insecure-context' | 'no-web-bluetooth' | 'no-adapter' };

/** Checks whether this browser can talk to a rower over Web Bluetooth (spec: unsupported browsers). `win`: the window that makes the connection. */
export async function checkBluetoothSupport(win: { isSecureContext: boolean; navigator: Navigator } = { isSecureContext: window.isSecureContext, navigator }): Promise<BluetoothSupport> {
  if (!win.isSecureContext) return { ok: false, reason: 'insecure-context' };
  if (!('bluetooth' in win.navigator) || !win.navigator.bluetooth) return { ok: false, reason: 'no-web-bluetooth' };
  try {
    // getAvailability is optional and can hang on some platforms: never wait long for it.
    const available = win.navigator.bluetooth.getAvailability
      ? await Promise.race([
          win.navigator.bluetooth.getAvailability(),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(true), AVAILABILITY_TIMEOUT_MS)),
        ])
      : true;
    if (!available) return { ok: false, reason: 'no-adapter' };
  } catch {
    // If the check fails, let the device picker report problems.
  }
  return { ok: true };
}

/** A protocol at work on the device. */
interface ActiveProtocol {
  protocol: RowerProtocol;
  link: ProtocolLink;
  /** First distance and stroke count, to see whether they grow. */
  first: RowerMetrics;
  /** It has sent something, even if only zeros. */
  sends: boolean;
  /** It has shown that somebody rows. */
  rows: boolean;
}

export interface ConnectOptions {
  /** Protocol to use; `auto` finds out. Stays for later calls that leave it out. */
  choice?: ProtocolChoice;
  /** Open the device picker even if a device was chosen before. */
  pick?: boolean;
  /** Let the picker show every Bluetooth device, not only those that look like a rower. */
  allDevices?: boolean;
}

/**
 * Rower over Web Bluetooth, in any of the protocols in `./protocols`.
 * The first connect() must run inside a user gesture, because it opens the browser's
 * device picker. Later calls reconnect to the same device without a picker.
 *
 * On "auto" the best protocol for the device's services starts first. If it stays silent, the
 * others join one by one, and the one that shows strokes stays. Every step goes to `log`.
 */
export class BleRowerSource implements RowerSource {
  readonly kind = 'ble' as const;
  readonly log = new ConnectionLog();
  private readonly diagnose: boolean;
  private _state: ConnectionState = 'disconnected';
  private device: BluetoothDevice | undefined;
  private choice: ProtocolChoice = 'auto';
  /** Counts attempts, so that an old one notices that it was replaced. */
  private attempt = 0;
  private gatt: GattLink | undefined;
  private gattUp = false;
  /** The one whose values were passed on last. */
  private source: ActiveProtocol | undefined;
  /** Best suited first. */
  private links: ActiveProtocol[] = [];
  /** Only writes down what comes in; see `listenToRest`. */
  private listener: ProtocolLink | undefined;
  private waiting: RowerProtocol[] = [];
  /** The protocol that brought strokes; kept for reconnecting. */
  private winner: RowerProtocol | undefined;
  private decided = false;
  private completer = new MetricsCompleter();
  private lastData = 0;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private lost = false;
  private _silent = false;
  private _problem: string | undefined;
  private readonly metricsEmitter = new Emitter<RowerMetrics>();
  private readonly stateEmitter = new Emitter<ConnectionState>();
  private readonly statusEmitter = new Emitter<void>();

  /** `diagnose`: also read the device information and listen to unknown devices, for the log. */
  constructor({ diagnose = false }: { diagnose?: boolean } = {}) {
    this.diagnose = diagnose;
  }

  get state(): ConnectionState {
    return this._state;
  }

  /** Name the rower advertises, once a device was chosen. */
  get deviceName(): string | undefined {
    return this.device?.name;
  }

  /** Names of the protocols in use, with the note about untested ones. */
  get protocolName(): string | undefined {
    const sending = this.links.find((l) => l.sends);
    if (sending) return protocolLabel(sending.protocol);
    return this.links.map((l) => protocolLabel(l.protocol)).join(', ') || undefined;
  }

  /** Ms from the start of the pull to the count of the stroke, where that was measured for the protocol in use. */
  get strokeShift(): number {
    return this.links.find((l) => l.sends)?.protocol.strokeShift ?? 0;
  }

  /** True while the rower is connected but has sent no rowing data for a while. */
  get silent(): boolean {
    return this._silent;
  }

  /** Reason why no data will come, if the device gave one. */
  get problem(): string | undefined {
    return this._problem;
  }

  /** True when the last disconnect was not requested by the app (connection lost). */
  get lostConnection(): boolean {
    return this._state === 'disconnected' && this.lost;
  }

  async connect(options: ConnectOptions = {}): Promise<void> {
    if (this._state !== 'disconnected') return;
    const id = ++this.attempt;
    this.choice = options.choice ?? this.choice;
    this.lost = false;
    this.decided = false;
    this._silent = false;
    this._problem = undefined;
    this.lastData = 0;
    this.source = undefined;
    this.completer = new MetricsCompleter();
    this.log.begin(`OpenRowMap Bluetooth-Diagnose · ${new Date().toISOString()}\n${navigator.userAgent}`);
    this.log.setStage('browser', 'ok');

    if (options.pick || !this.device) await this.pickDevice(id, options.allDevices ?? false);
    else this.log.add('picker', 'info', `Verbinde wieder mit „${this.device.name ?? 'ohne Namen'}“`);
    this.log.setStage('picker', 'ok');

    this.setState('connecting');
    let stage: ConnectionStage = 'gatt';
    const enter = (next: ConnectionStage) => {
      this.log.setStage(stage, next === 'gatt' ? 'open' : 'ok'); // a further try begins again at "gatt"
      stage = next;
      this.log.setStage(next, 'running');
    };
    try {
      this.log.setStage('gatt', 'running');
      const gatt = await this.openGatt(id, enter);
      const name = this.device!.name ?? '';
      this.waiting = candidates(this.choice, new Set(gatt.services.keys()), name);
      if (this.winner && this.waiting.includes(this.winner)) this.waiting = [this.winner, ...this.waiting.filter((p) => p !== this.winner)];
      if (this.waiting.length === 0) {
        if (this.diagnose) {
          await this.listen(gatt).catch(() => {
            // Listening is an extra; that the device hung up meanwhile is not why it does not work.
            if (id !== this.attempt) throw new ConnectAbortedError();
          });
        }
        const found = [...gatt.services.keys()].map(shortUuid).join(', ') || 'keine';
        throw new ConnectError('services', t(`Kein bekannter Rudergeräte-Dienst gefunden (sichtbar: ${found}).`, `No known rowing machine service found (visible: ${found}).`), hintFor('services', new DOMException('', 'NotFoundError')));
      }
      this.log.add('protocol', 'info', `Reihenfolge der Versuche: ${this.waiting.map(protocolLabel).join(', ')}`);
      enter('protocol');
      const opened = await this.openNext(gatt);
      if (opened !== undefined) throw opened;
      if (id !== this.attempt) throw new ConnectAbortedError();
      if (gatt.closedBy) throw gatt.closedBy;
      this.log.setStage('protocol', 'ok');
      if (this.log.stage('data') === 'open') this.log.setStage('data', 'running');
      this.setState('connected');
      this.statusEmitter.emit(); // a problem may have come up on the way
      this.watch(id, gatt);
      if (this.diagnose) void this.readDeviceInfo(gatt);
    } catch (err) {
      if (err instanceof ConnectAbortedError || id !== this.attempt) throw new ConnectAbortedError();
      const failure = err instanceof ConnectError ? err : new ConnectError(stage, describeError(err), hintFor(stage, err), err);
      this.log.setStage(failure.stage, 'failed');
      this.log.add(failure.stage, 'error', `Gescheitert: ${failure.message}`);
      if (failure.hint) this.log.add(failure.stage, 'info', `Hinweis: ${failure.hint}`);
      this.release(new ConnectAbortedError());
      this.setState('disconnected');
      throw failure;
    }
  }

  disconnect(): void {
    this.attempt++;
    this.lost = false;
    if (this._state !== 'disconnected') this.log.add('data', 'info', 'Von der App getrennt');
    this.log.endRunning('open');
    this.release(new ConnectAbortedError());
    this.setState('disconnected');
  }

  /** The ride is over: an established connection stays for the next one, an attempt under way ends. */
  leave(): void {
    if (this._state !== 'connected') this.disconnect();
  }

  onMetrics(listener: (metrics: RowerMetrics) => void): () => void {
    return this.metricsEmitter.on(listener);
  }

  onStateChange(listener: (state: ConnectionState) => void): () => void {
    return this.stateEmitter.on(listener);
  }

  /** Called when the protocol, `silent` or `problem` changed. */
  onStatus(listener: () => void): () => void {
    return this.statusEmitter.on(listener);
  }

  /** Opens the browser's picker; everything before it runs synchronously inside the tap. */
  private async pickDevice(id: number, allDevices: boolean): Promise<void> {
    this.log.add('browser', 'info', `Sichere Seite: ${window.isSecureContext ? 'ja' : 'nein'}, Web Bluetooth: ${navigator.bluetooth ? 'ja' : 'nein'}`);
    this.log.setStage('picker', 'running');
    const options = pickerOptions(this.choice, allDevices);
    this.log.add('picker', 'info', `Geräteauswahl geöffnet, ${describeFilters(options)}`);
    let device: BluetoothDevice;
    try {
      device = await this.requestDevice(id, options);
    } catch (err) {
      const hint = hintFor('picker', err);
      this.log.setStage('picker', 'failed');
      this.log.add('picker', 'error', describeError(err));
      if (isPickerCancelled(err)) {
        this.log.add('picker', 'info', 'Kein Gerät gewählt. Fehlt das Rudergerät in der Liste: Monitor wecken, andere Apps schließen, Bluetooth und Standort einschalten oder alle Geräte zeigen.');
        throw new PickerCancelledError();
      }
      if (hint) this.log.add('picker', 'info', `Hinweis: ${hint}`);
      throw new ConnectError('picker', describeError(err), hint, err);
    }
    if (id !== this.attempt) throw new ConnectAbortedError();
    if (this.device !== device) {
      this.device?.removeEventListener('gattserverdisconnected', this.onDisconnected);
      if (this.device?.gatt?.connected) this.device.gatt.disconnect();
      device.addEventListener('gattserverdisconnected', this.onDisconnected);
      this.device = device;
    }
    this.winner = undefined;
    this.log.add('picker', 'ok', `Gewählt: „${device.name ?? 'ohne Namen'}“`);
  }

  /** Asks the browser for a device, in simpler words if it refuses at once and without a proper error (Bluefy on iPad and iPhone). */
  private async requestDevice(id: number, options: RequestDeviceOptions): Promise<BluetoothDevice> {
    const simpler = simplerOptions(options);
    for (let next: RequestDeviceOptions = options; ; ) {
      const asked = performance.now();
      try {
        return await navigator.bluetooth.requestDevice(next);
      } catch (err) {
        // Nobody closes a picker that fast; a proper error says itself what is wrong.
        const bare = !(err instanceof Error || err instanceof DOMException);
        const refused = performance.now() - asked < REFUSED_WITHIN_MS;
        // Bluefy reports a closed picker with the same bare number.
        if (bare && !refused) throw new DOMException(`Picker cancelled (${describeError(err)})`, 'NotFoundError');
        const other = bare && refused && id === this.attempt ? simpler.shift() : undefined;
        if (!other) throw err;
        this.log.add('picker', 'warn', `Der Browser lehnt die Anfrage sofort ab (${describeError(err)}). Neuer Versuch: ${other.what}`);
        next = other.options;
      }
    }
  }

  /** Connects and reads the services, with a few tries, as the radio link often fails at first. */
  private async openGatt(id: number, enter: (stage: ConnectionStage) => void): Promise<GattLink> {
    const device = this.device!;
    for (let tryNo = 1; ; tryNo++) {
      const gatt = new GattLink(this.log);
      this.gatt = gatt;
      this.gattUp = false;
      try {
        if (!device.gatt) throw new DOMException('Device has no GATT server', 'NotSupportedError');
        this.log.add('gatt', 'info', `Verbindungsaufbau, Versuch ${tryNo} von ${CONNECT_TRIES}`);
        const server = await gatt.run('gatt', t('Verbinden', 'Connect'), () => device.gatt!.connect(), { timeout: CONNECT_TIMEOUT_MS });
        this.gattUp = true;
        this.log.add('gatt', 'ok', 'Funkverbindung steht');
        enter('services');
        await gatt.discover(server);
        return gatt;
      } catch (err) {
        if (id !== this.attempt) throw new ConnectAbortedError();
        const again = tryNo < CONNECT_TRIES && (err instanceof StepTimeoutError || (err instanceof DOMException && err.name === 'NetworkError'));
        if (!again) throw err;
        this.release(new ConnectAbortedError());
        await new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS));
        if (id !== this.attempt) throw new ConnectAbortedError();
        enter('gatt');
      }
    }
  }

  /** Starts the next waiting protocol that opens. Returns the most telling error when none does. */
  private async openNext(gatt: GattLink): Promise<unknown> {
    let failure: unknown;
    for (let protocol = this.waiting.shift(); protocol; protocol = this.waiting.shift()) {
      const label = protocolLabel(protocol);
      this.log.add('protocol', 'info', `Starte ${label}`);
      const link = new ProtocolLink(
        gatt,
        this.log,
        protocol.label,
        this.device?.name ?? '',
        (metrics) => this.receive(entry, metrics),
        (problem) => {
          this._problem = problem;
          this.log.setStage('data', 'failed');
          this.statusEmitter.emit();
        },
      );
      const entry: ActiveProtocol = { protocol, link, first: {}, sends: false, rows: false };
      this.links.push(entry);
      try {
        await protocol.open(link);
        this.log.add('protocol', 'ok', `${label} läuft`);
        this.statusEmitter.emit();
        return undefined;
      } catch (err) {
        if (gatt.closedBy) return gatt.closedBy;
        if (entry.sends) {
          this.log.add('protocol', 'warn', `${label}: ${describeError(err)}. Das Gerät sendet trotzdem.`);
          return undefined;
        }
        link.close();
        this.links = this.links.filter((l) => l !== entry);
        // The error of the best protocol counts, unless the device just does not have its parts.
        if (failure === undefined || (failure instanceof MissingPartError && !(err instanceof MissingPartError))) failure = err;
        this.log.add('protocol', 'warn', `${label} passt nicht: ${describeError(err)}`);
      }
    }
    return failure;
  }

  private receive(from: ActiveProtocol, metrics: RowerMetrics): void {
    if (!this.links.includes(from)) return;
    this.lastData = performance.now();
    if (!from.sends) {
      from.sends = true;
      this._silent = false;
      this._problem = undefined;
      this.log.setStage('data', 'ok');
      this.log.add('data', 'ok', `Daten kommen über ${protocolLabel(from.protocol)}`);
      this.statusEmitter.emit();
    }
    if (!this.decided && !from.rows && showsRowing(from.first, metrics)) {
      from.rows = true;
      if (from === this.links[0]) this.decide(from);
      else {
        // A fallback sees the strokes first: the better protocols get a moment to show them as well.
        const timer = setTimeout(() => {
          const best = this.links.find((l) => l.rows);
          if (best && !this.decided) this.decide(best);
        }, DECIDE_MS);
        this.timers.push(timer);
      }
    }
    // Before the decision only the best protocol counts, so two counters never mix.
    if (from !== (this.decided ? this.links[0] : this.links.find((l) => l.sends))) return;
    if (this.source && this.source !== from) this.completer.changeCounter();
    this.source = from;
    const before = this.completer.estimatesDistance;
    const complete = this.completer.complete(metrics, this.lastData);
    if (!before && this.completer.estimatesDistance) this.log.add('data', 'info', 'Das Gerät zählt keine Distanz, sie wird aus Pace oder Leistung berechnet');
    this.metricsEmitter.emit(complete);
  }

  /** Somebody rows and this protocol shows it: it stays, all others end. */
  private decide(chosen: ActiveProtocol): void {
    this.decided = true;
    this.winner = chosen.protocol;
    this.waiting = [];
    for (const other of this.links) if (other !== chosen) other.link.close();
    this.links = [chosen];
    this.listener?.close();
    this.log.add('data', 'ok', `Ruderschläge erkannt, es bleibt bei ${protocolLabel(chosen.protocol)}`);
    this.statusEmitter.emit();
  }

  /** Watches a running connection: brings in further protocols and notes when data stop. */
  private watch(id: number, gatt: GattLink): void {
    const noData = async () => {
      if (id !== this.attempt || this.gatt !== gatt || this.links.some((l) => l.sends)) return;
      const more = this.waiting.length > 0;
      this.log.add('data', 'warn', `Seit ${NO_DATA_MS / 1000} s keine Ruderdaten. ${more ? 'Nächstes Protokoll kommt dazu.' : 'Viele Geräte senden erst nach einigen Schlägen.'}`);
      this._silent = true;
      this.statusEmitter.emit();
      if (more) await this.openNext(gatt);
      else if (this.diagnose) await this.listenToRest(gatt);
      if (more && id === this.attempt && this.gatt === gatt) this.timers.push(setTimeout(() => void noData(), NO_DATA_MS));
    };
    this.timers.push(setTimeout(() => void noData(), NO_DATA_MS));

    let quiet = false;
    this.timers.push(
      setInterval(() => {
        const silence = performance.now() - this.lastData;
        if (this.lastData === 0 || quiet === silence > SILENCE_MS) return;
        quiet = !quiet;
        this.log.add('data', quiet ? 'warn' : 'ok', quiet ? `Seit ${Math.round(silence / 1000)} s kommen keine Daten mehr` : 'Daten kommen wieder');
      }, 2000),
    );
  }

  /** Diagnosis: shows what every other characteristic sends, to find out an unknown protocol. */
  private async listenToRest(gatt: GattLink): Promise<void> {
    const link = new ProtocolLink(gatt, this.log, 'Mithören', this.device?.name ?? '', () => undefined);
    this.listener = link;
    this.log.add('data', 'info', 'Höre auf allen Merkmalen mit. Rudere jetzt, damit das Gerät etwas sendet.');
    for (const service of gatt.services.values()) {
      for (const [uuid, c] of service.characteristics) {
        if (!c.properties.notify && !c.properties.indicate) continue;
        await link.subscribe(service.uuid, uuid, () => undefined).catch(() => undefined); // in the log
      }
    }
  }

  private async listen(gatt: GattLink): Promise<void> {
    this.log.add('services', 'warn', 'Kein bekanntes Protokoll');
    await this.readDeviceInfo(gatt);
    await this.listenToRest(gatt);
    await gatt.pause(LISTEN_MS);
  }

  private async readDeviceInfo(gatt: GattLink): Promise<void> {
    for (const [uuid, label] of DEVICE_INFO_FIELDS) {
      const c = gatt.find(DEVICE_INFO, uuid);
      if (!c?.properties.read) continue;
      try {
        const value = await gatt.run('services', `${label} lesen`, () => c.readValue());
        this.log.add('services', 'info', `${label}: ${new TextDecoder().decode(value).replace(/\0/g, '').trim()}`);
      } catch {
        // In the log; only for information anyway.
      }
    }
  }

  private readonly onDisconnected = (): void => {
    // Also fires after our own disconnect() and between two tries.
    if (!this.gatt || !this.gattUp) return;
    const reason = new DOMException('GATT Server is disconnected', 'NetworkError');
    this.log.add('gatt', 'error', 'Das Gerät hat die Verbindung getrennt');
    if (this._state !== 'connected') {
      // connect() is still at work and reports this error itself.
      this.gattUp = false;
      this.gatt.close(reason);
      return;
    }
    this.attempt++;
    this.lost = true;
    this.log.setStage('data', 'failed');
    this.log.add('data', 'info', `Hinweis: ${hintFor('data', reason)}`);
    this.release(new ConnectAbortedError());
    this.setState('disconnected');
  };

  /** Stops drivers and timers and drops the radio link. */
  private release(reason: Error): void {
    for (const timer of this.timers.splice(0)) clearTimeout(timer);
    for (const { link } of this.links.splice(0)) link.close();
    this.listener?.close();
    this.listener = undefined;
    this.waiting = [];
    this._silent = false;
    const gatt = this.gatt;
    this.gatt = undefined;
    this.gattUp = false;
    gatt?.close(reason);
    // Also cancels an attempt that is still running.
    if (gatt) this.device?.gatt?.disconnect();
  }

  private setState(state: ConnectionState): void {
    if (state === this._state) return;
    this._state = state;
    this.stateEmitter.emit(state);
  }
}

/** Values that only appear while somebody rows. `first` keeps the counters it began with. */
function showsRowing(first: RowerMetrics, m: RowerMetrics): boolean {
  const grows = (key: 'totalDistance' | 'strokeCount'): boolean => {
    const value = m[key];
    if (value === undefined) return false;
    first[key] ??= value;
    return value > first[key];
  };
  const moves = grows('totalDistance');
  const strokes = grows('strokeCount');
  return moves || strokes || (m.strokeRate ?? 0) > 0 || (m.power ?? 0) > 0;
}

function describeFilters(options: RequestDeviceOptions): string {
  const filters = 'filters' in options ? (options.filters ?? []) : [];
  if (filters.length === 0) return 'alle Geräte in Reichweite';
  const services = filters.flatMap((f) => f.services ?? []).map((uuid) => uuidName(typeof uuid === 'number' ? uuid : fullUuid(uuid)));
  const names = filters.flatMap((f) => (f.namePrefix ? [`${f.namePrefix}…`] : []));
  return `gesucht: Dienst ${services.join(' / ')}${names.length > 0 ? ` oder Name ${names.join(' / ')}` : ''}`;
}
