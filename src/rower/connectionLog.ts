import { Emitter } from './rowerSource';

/** The way to a running connection, in order. */
export const CONNECTION_STAGES = [
  { id: 'browser', label: 'Browser' },
  { id: 'picker', label: 'Gerät wählen' },
  { id: 'gatt', label: 'Verbinden' },
  { id: 'services', label: 'Dienste lesen' },
  { id: 'protocol', label: 'Protokoll starten' },
  { id: 'data', label: 'Daten empfangen' },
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
/** Lines kept of the attempt before, from its end. */
const PREVIOUS_LINES = 150;

/** Everything that happens between the tap on "connect" and the first rowing data, for the debug panel. */
export class ConnectionLog {
  private started = 0;
  private header = '';
  private _entries: LogEntry[] = [];
  private dropped = 0;
  private previous = '';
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
    return this.previous ? `${text}\n\n--- Voriger Versuch ---\n${this.previous}` : text;
  }

  private stagesText(): string {
    return CONNECTION_STAGES.map((s) => `${s.label}: ${STAGE_TEXT[this.stage(s.id)]}`).join(' | ');
  }
}

export const STAGE_TEXT: Record<StageState, string> = { open: 'offen', running: 'läuft', ok: 'ok', failed: 'gescheitert' };

export function formatEntry(e: LogEntry): string {
  return `${e.at.toFixed(2).padStart(7)} ${LEVEL_MARK[e.level]} ${e.text}`;
}
