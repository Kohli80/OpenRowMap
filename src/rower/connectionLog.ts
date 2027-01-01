import { t } from '../i18n';
import { Emitter } from './rowerSource';

/** The way to a running connection, in order. */
export const CONNECTION_STAGES = [
  { id: 'browser', get label() { return t('Browser', 'Browser'); } },
  { id: 'picker', get label() { return t('Gerät wählen', 'Choose the device'); } },
  { id: 'gatt', get label() { return t('Verbinden', 'Connect'); } },
  { id: 'services', get label() { return t('Dienste lesen', 'Read the services'); } },
  { id: 'protocol', get label() { return t('Protokoll starten', 'Start the protocol'); } },
  { id: 'data', get label() { return t('Daten empfangen', 'Receive data'); } },
] as const;

export type ConnectionStage = (typeof CONNECTION_STAGES)[number]['id'];
export type StageState = 'open' | 'running' | 'ok' | 'failed';
export type LogLevel = 'info' | 'ok' | 'warn' | 'error' | 'data';

export interface LogEntry {
  /** Seconds since the connection attempt began. */
  at: number;
  stage: ConnectionStage;
  level: LogLevel;
  text: string;
}

const LEVEL_MARK: Record<LogLevel, string> = { info: ' ', ok: '+', warn: '!', error: 'X', data: '<' };
const MAX_ENTRIES = 500;
/** So much of the end is kept packet by packet, to see the rhythm in which a machine reports, ms. */
const RECORDED_MS = 150_000;
/** Lines kept of the attempt before, from its end. */
const PREVIOUS_LINES = 150;

/** Everything that happens between the tap on "connect" and the first rowing data, for the debug panel. */
export class ConnectionLog {
  private started = 0;
  private header = '';
  private _entries: LogEntry[] = [];
  private dropped = 0;
  private previous = '';
  private packets: Array<{ at: number; text: string }> = [];
  private readonly stages = new Map<ConnectionStage, StageState>();
  private readonly changed = new Emitter<LogEntry | undefined>();

  constructor(private readonly now: () => number = () => performance.now()) {
    this.started = now();
  }

  get entries(): readonly LogEntry[] {
    return this._entries;
  }

  stage(id: ConnectionStage): StageState {
    return this.stages.get(id) ?? 'open';
  }

  /** Starts a new attempt. The end of the last one stays for `toText`, as it tells why there is a new one. */
  begin(header: string): void {
    if (this.header) this.previous = [this.header, this.stagesText(), ...this._entries.slice(-PREVIOUS_LINES).map(formatEntry)].join('\n');
    this.started = this.now();
    this.header = header;
    this._entries = [];
    this.dropped = 0;
    this.packets = [];
    this.stages.clear();
    this.changed.emit(undefined);
  }

  add(stage: ConnectionStage, level: LogLevel, text: string): void {
    const entry: LogEntry = { at: (this.now() - this.started) / 1000, stage, level, text };
    this._entries.push(entry);
    // The beginning explains a failure best, so the oldest packets in the middle go first.
    if (this._entries.length > MAX_ENTRIES) {
      this._entries.splice(MAX_ENTRIES / 2, 1);
      this.dropped++;
    }
    this.changed.emit(entry);
  }

  /** Keeps a packet of the last minutes; it shows only in `toText`. */
  record(text: string): void {
    const at = this.now();
    this.packets.push({ at, text });
    // Dropped in larger pieces, as this runs with each packet.
    if (this.packets.length % 100 === 0) this.packets = this.packets.filter((p) => at - p.at <= RECORDED_MS);
  }

  /** Changes the state of a stage that is still running, e.g. when the app gives up. */
  endRunning(state: StageState): void {
    for (const { id } of CONNECTION_STAGES) if (this.stage(id) === 'running') this.setStage(id, state);
  }

  setStage(id: ConnectionStage, state: StageState): void {
    if (this.stage(id) === state) return;
    this.stages.set(id, state);
    this.changed.emit(undefined);
  }

  /** Called with each new entry, and with undefined when a stage changed or the log was emptied. */
  onChange(listener: (entry: LogEntry | undefined) => void): () => void {
    return this.changed.on(listener);
  }

  /** The whole log as text, to copy and send. */
  toText(): string {
    const lines = this._entries.map(formatEntry);
    if (this.dropped > 0) lines.splice(MAX_ENTRIES / 2, 0, `… ${this.dropped} Einträge ausgelassen …`);
    const text = [this.header, this.stagesText(), ...lines].filter(Boolean).join('\n');
    const packets = this.packets.length ? `\n\n--- Alle Pakete der letzten Minuten ---\n${this.packets.map((p) => `${((p.at - this.started) / 1000).toFixed(3)} ${p.text}`).join('\n')}` : '';
    return this.previous ? `${text}${packets}\n\n--- Voriger Versuch ---\n${this.previous}` : text + packets;
  }

  private stagesText(): string {
    return CONNECTION_STAGES.map((s) => `${s.label}: ${STAGE_TEXT[this.stage(s.id)]}`).join(' | ');
  }
}

export const STAGE_TEXT: Record<StageState, string> = { open: 'offen', running: 'läuft', ok: 'ok', failed: 'gescheitert' };

export function formatEntry(e: LogEntry): string {
  return `${e.at.toFixed(2).padStart(7)} ${LEVEL_MARK[e.level]} ${e.text}`;
}
