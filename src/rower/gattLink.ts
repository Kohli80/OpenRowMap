import { t } from '../i18n';
import type { ConnectionLog, ConnectionStage, LogLevel } from './connectionLog';
import { ConnectAbortedError, MissingPartError, StepTimeoutError, describeError } from './connectError';
import { PacketError, toHex } from './packetReader';
import type { RowerMetrics } from './types';

const STEP_TIMEOUT_MS = 8000;
/** The first packets of a characteristic are logged in full, later ones only now and then. */
const LOGGED_PACKETS = 8;
const LOG_PACKET_EVERY_MS = 5000;
/** Every so many failed polls leave a line in the log. */
const LOG_FAILED_POLL_EVERY = 20;

export function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new StepTimeoutError(what, ms)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err as Error);
      },
    );
  });
}

/** Full 128-bit form of a UUID, as the browser reports it. */
export function fullUuid(uuid: number | string): string {
  return typeof uuid === 'number' ? `${uuid.toString(16).padStart(8, '0')}-0000-1000-8000-00805f9b34fb` : uuid.toLowerCase();
}

/** `0x2AD1` for assigned numbers, the full UUID for all others. */
export function shortUuid(uuid: number | string): string {
  const full = fullUuid(uuid);
  return full.startsWith('0000') && full.endsWith('-0000-1000-8000-00805f9b34fb') ? `0x${full.slice(4, 8).toUpperCase()}` : full;
}

const NAMES: Record<string, string> = {
  '0x180A': 'Geräteinformation',
  '0x180D': 'Herzfrequenz',
  '0x180F': 'Batterie',
  '0x1816': 'Trittfrequenz',
  '0x1818': 'Leistungsmesser',
  '0x1826': 'Fitness Machine (FTMS)',
  '0x2ACC': 'FTMS-Merkmale',
  '0x2ACD': 'Laufband-Daten',
  '0x2ACE': 'Crosstrainer-Daten',
  '0x2AD1': 'Ruder-Daten',
  '0x2AD2': 'Fahrrad-Daten',
  '0x2AD3': 'Trainingsstatus',
  '0x2AD9': 'FTMS-Steuerpunkt',
  '0x2ADA': 'FTMS-Status',
  '0x2A63': 'Leistungsmessung',
  '0xFFF0': 'Herstellerdienst FFF0',
  '0xFFE0': 'Herstellerdienst FFE0',
  '0x1234': 'SmartRow',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455': 'Serieller Dienst (iConsole)',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e': 'Serieller Dienst (Nordic)',
  'ce060030-43e5-11e4-916c-0800200c9a66': 'Concept2 Rudern',
  'ce060010-43e5-11e4-916c-0800200c9a66': 'Concept2 Geräteinfo',
  'ce060020-43e5-11e4-916c-0800200c9a66': 'Concept2 Steuerung',
};

/** UUID with its meaning, if known. */
export function uuidName(uuid: number | string): string {
  const short = shortUuid(uuid);
  return NAMES[short] ? `${short} ${NAMES[short]}` : short;
}

/** `notify,write` … as a reader of the log needs them. */
export function propertyList(p: BluetoothCharacteristicProperties): string {
  const all: Array<[keyof BluetoothCharacteristicProperties, string]> = [
    ['read', 'read'],
    ['write', 'write'],
    ['writeWithoutResponse', 'writeNoResp'],
    ['notify', 'notify'],
    ['indicate', 'indicate'],
  ];
  return all.filter(([key]) => p[key]).map(([, label]) => label).join(',') || 'keine Rechte';
}

export interface FoundService {
  uuid: string;
  characteristics: Map<string, BluetoothRemoteGATTCharacteristic>;
}

/**
 * One GATT connection. Bluetooth allows a single operation at a time, so all of them wait in one
 * queue; each has a time limit and leaves a line in the log.
 */
export class GattLink {
  private queue: Promise<unknown> = Promise.resolve();
  /** Why the link is closed; undefined while it lives. */
  closedBy: Error | undefined;
  private stop!: (reason: Error) => void;
  /** Rejects when the link closes, so nothing keeps waiting for a device that is gone. */
  private readonly stopped = new Promise<never>((_, reject) => {
    this.stop = reject;
  });
  readonly services = new Map<string, FoundService>();

  constructor(private readonly logger: ConnectionLog) {
    this.stopped.catch(() => undefined);
  }

  /** Runs one Bluetooth operation after those before it. */
  run<T>(stage: ConnectionStage, what: string, operation: () => Promise<T>, { timeout = STEP_TIMEOUT_MS, quiet = false } = {}): Promise<T> {
    const result = this.queue.then(async () => {
      if (this.closedBy) throw this.closedBy;
      try {
        return await withTimeout(Promise.race([operation(), this.stopped]), timeout, what);
      } catch (err) {
        if (this.closedBy) throw this.closedBy;
        if (!quiet) this.logger.add(stage, 'warn', `${what} gescheitert – ${describeError(err)}`);
        throw err;
      }
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Reads services and characteristics; only those the app asked for in the picker are visible. */
  async discover(server: BluetoothRemoteGATTServer): Promise<void> {
    const found = await this.run('services', t('Dienste lesen', 'Read the services'), () => server.getPrimaryServices(), { timeout: 15000 });
    this.logger.add('services', 'ok', `${found.length} Dienst(e) sichtbar`);
    for (const service of found) {
      const entry: FoundService = { uuid: fullUuid(service.uuid), characteristics: new Map() };
      this.services.set(entry.uuid, entry);
      this.logger.add('services', 'info', `Dienst ${uuidName(service.uuid)}`);
      try {
        const list = await this.run('services', t(`Merkmale von ${shortUuid(service.uuid)} lesen`, `Read the characteristics of ${shortUuid(service.uuid)}`), () => service.getCharacteristics());
        for (const c of list) {
          entry.characteristics.set(fullUuid(c.uuid), c);
          this.logger.add('services', 'info', `  · ${uuidName(c.uuid)} [${propertyList(c.properties)}]`);
        }
      } catch (err) {
        if (this.closedBy) throw err;
        // Already in the log; the other services may still do.
      }
    }
  }

  find(service: number | string, characteristic: number | string): BluetoothRemoteGATTCharacteristic | undefined {
    return this.services.get(fullUuid(service))?.characteristics.get(fullUuid(characteristic));
  }

  /** Waits, but not longer than the link lives. */
  pause(ms: number): Promise<void> {
    return Promise.race([new Promise<void>((resolve) => setTimeout(resolve, ms)), this.stopped]);
  }

  /** Ends the link; operations still waiting fail with `reason`. */
  close(reason: Error = new ConnectAbortedError()): void {
    if (this.closedBy) return;
    this.closedBy = reason;
    this.stop(reason);
  }
}

/** What a protocol driver works with; closing it ends its polls and its listeners. */
export class ProtocolLink {
  private readonly cleanups: Array<() => void> = [];
  private closed = false;
  private failedPolls = 0;

  constructor(
    private readonly gatt: GattLink,
    private readonly logger: ConnectionLog,
    /** Name of the protocol, in front of its log lines. */
    private readonly tag: string,
    /** Name the device advertises; some machines are told apart only by it. */
    readonly deviceName: string,
    private readonly onMetrics: (metrics: RowerMetrics) => void,
    private readonly onProblem: (text: string) => void = () => undefined,
  ) {}

  log(level: LogLevel, text: string, stage: ConnectionStage = 'protocol'): void {
    if (!this.closed) this.logger.add(stage, level, `${this.tag}: ${text}`);
  }

  /** Something the user must know, because no data will come. */
  problem(text: string): void {
    this.log('error', text);
    if (!this.closed) this.onProblem(text);
  }

  has(service: number | string, characteristic: number | string): boolean {
    return this.gatt.find(service, characteristic) !== undefined;
  }

  private require(service: number | string, characteristic: number | string): BluetoothRemoteGATTCharacteristic {
    const c = this.gatt.find(service, characteristic);
    if (c) return c;
    const missing = this.gatt.services.has(fullUuid(service)) ? `${t('Merkmal', 'Characteristic')} ${uuidName(characteristic)}` : `${t('Dienst', 'Service')} ${uuidName(service)}`;
    this.log('warn', `${missing} fehlt`);
    throw new MissingPartError(missing);
  }

  /** Subscribes to notifications (or indications); what `decode` makes of a packet goes to the app. */
  async subscribe(service: number | string, characteristic: number | string, decode: (view: DataView) => RowerMetrics | undefined): Promise<void> {
    const c = this.require(service, characteristic);
    const name = shortUuid(characteristic);
    let count = 0;
    let lastLogged = 0;
    const listener = (event: Event) => {
      const view = (event.target as BluetoothRemoteGATTCharacteristic).value;
      if (!view || this.closed) return;
      count++;
      const now = performance.now();
      const logged = count <= LOGGED_PACKETS || now - lastLogged >= LOG_PACKET_EVERY_MS;
      if (logged) lastLogged = now;
      const packet = `${name} Paket ${count}: ${toHex(view)}`;
      this.logger.record(`${name} ${toHex(view)}`);
      let metrics: RowerMetrics | undefined;
      try {
        metrics = decode(view);
      } catch (err) {
        // A malformed packet must not end the session; skip it.
        if (!(err instanceof PacketError)) throw err;
        if (logged) this.log('warn', `${packet} – nicht lesbar: ${err.message}`, 'data');
        return;
      }
      if (logged) this.log('data', `${packet} → ${metricsText(metrics)}`, 'data');
      if (metrics && Object.keys(metrics).length > 0) this.onMetrics(metrics);
    };
    c.addEventListener('characteristicvaluechanged', listener);
    this.cleanups.push(() => c.removeEventListener('characteristicvaluechanged', listener));
    await this.gatt.run('protocol', `${this.tag}: ${t(`${name} abonnieren`, `subscribe to ${name}`)}`, () => c.startNotifications());
    this.log('ok', `${name} abonniert, warte auf Pakete`);
  }

  /** Writes with or without response, whichever the characteristic allows. `quiet` is for polls. */
  async write(service: number | string, characteristic: number | string, bytes: readonly number[], what: string, quiet = false): Promise<void> {
    if (this.closed) return;
    const c = this.require(service, characteristic);
    const data = new Uint8Array(bytes);
    if (!quiet) this.log('info', `sende ${toHex(data)} an ${shortUuid(characteristic)} (${what})`);
    try {
      await this.gatt.run(
        'protocol',
        `${this.tag}: ${t(`${what} senden`, `send ${what}`)}`,
        () => (c.properties.writeWithoutResponse ? c.writeValueWithoutResponse(data) : c.writeValueWithResponse(data)),
        { quiet },
      );
    } catch (err) {
      if (quiet && this.failedPolls++ % LOG_FAILED_POLL_EVERY === 0) this.log('warn', `${what} senden gescheitert (${this.failedPolls}×) – ${describeError(err)}`);
      throw err;
    }
  }

  /**
   * Sends the commands that greet a machine, with a pause after each. Machines differ in what they
   * accept, so a refused command does not stop the rest; only when none gets through is it an error.
   */
  async greet(service: number | string, characteristic: number | string, commands: ReadonlyArray<[readonly number[], string]>, pauseMs: number): Promise<void> {
    let sent = 0;
    let failure: unknown;
    for (const [bytes, what] of commands) {
      try {
        await this.write(service, characteristic, bytes, what);
        sent++;
      } catch (err) {
        if (this.gatt.closedBy || err instanceof MissingPartError) throw err;
        failure = err; // in the log already
      }
      await this.pause(pauseMs);
    }
    if (sent === 0) throw failure;
  }

  /** Repeats a task until the link closes; a round is skipped while the last one still runs. */
  every(ms: number, task: () => Promise<void>): void {
    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      void task()
        .catch(() => undefined) // logged by the queue
        .finally(() => {
          busy = false;
        });
    }, ms);
    this.cleanups.push(() => clearInterval(timer));
  }

  /** Runs a task once after a while, unless the link closes before. */
  after(ms: number, task: () => Promise<void>): void {
    const timer = setTimeout(() => void task().catch(() => undefined), ms);
    this.cleanups.push(() => clearTimeout(timer));
  }

  pause(ms: number): Promise<void> {
    return this.gatt.pause(ms);
  }

  close(): void {
    this.closed = true;
    for (const off of this.cleanups.splice(0)) off();
  }
}

const METRIC_LABELS: Partial<Record<keyof RowerMetrics, string>> = {
  strokeRate: 'Schlagzahl',
  strokeCount: 'Schläge',
  totalDistance: 'Distanz',
  pace: 'Pace',
  power: 'Watt',
  heartRate: 'Puls',
  elapsedTime: 'Zeit',
  totalEnergy: 'kcal',
};

function metricsText(m: RowerMetrics | undefined): string {
  const parts = Object.entries(m ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${METRIC_LABELS[key as keyof RowerMetrics] ?? key} ${Math.round(value * 10) / 10}`);
  return parts.join(', ') || 'keine Ruderwerte';
}
