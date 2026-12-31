import { CONNECTION_STAGES, type ConnectionStage } from './connectionLog';

/** The user closed the device picker without choosing a rower. */
export class PickerCancelledError extends Error {
  readonly kind = 'cancelled';

  constructor() {
    super('No rower selected');
    this.name = 'PickerCancelledError';
  }
}

/** The app itself gave up the attempt, e.g. because the user went back to the start screen. */
export class ConnectAbortedError extends Error {
  readonly kind = 'aborted';

  constructor() {
    super('Connection attempt aborted');
    this.name = 'ConnectAbortedError';
  }
}

/** The device lacks a service or characteristic that a protocol needs. */
export class MissingPartError extends Error {
  constructor(what: string) {
    super(`${what} fehlt`);
    this.name = 'MissingPartError';
  }
}

/** A Bluetooth step that did not answer in time. */
export class StepTimeoutError extends Error {
  constructor(what: string, ms: number) {
    super(`${what}: keine Antwort nach ${Math.round(ms / 1000)} s`);
    this.name = 'StepTimeoutError';
  }
}

/** A failed connection: at which stage, what happened, and what may help. */
export class ConnectError extends Error {
  readonly kind = 'failed';
  readonly stage: ConnectionStage;
  readonly hint: string | undefined;

  constructor(stage: ConnectionStage, message: string, hint?: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ConnectError';
    this.stage = stage;
    this.hint = hint;
  }

  /** One text for the start screen. */
  get userText(): string {
    const label = CONNECTION_STAGES.find((s) => s.id === this.stage)!.label;
    return [`Schritt „${label}“: ${this.message}`, this.hint].filter(Boolean).join(' ');
  }
}

/**
 * What became of a connection attempt. Told by a field, not by the class: the errors come from the page around the app,
 * which has classes of its own (src/host.ts).
 */
export function connectOutcome(err: unknown): 'cancelled' | 'aborted' | 'failed' {
  const kind = (err as { kind?: unknown } | undefined)?.kind;
  return kind === 'cancelled' || kind === 'aborted' ? kind : 'failed';
}

/** Text of a failed attempt for the user. */
export function connectErrorText(err: unknown): string {
  const { userText, message } = (err ?? {}) as { userText?: unknown; message?: unknown };
  return typeof userText === 'string' ? userText : typeof message === 'string' ? message : String(err);
}

/** Browser errors as `NetworkError: Connection failed`; the name is what a search finds. */
export function describeError(err: unknown): string {
  if (err instanceof MissingPartError || err instanceof StepTimeoutError) return err.message;
  if (err instanceof Error || err instanceof DOMException) return err.name && err.name !== 'Error' ? `${err.name}: ${err.message}` : err.message;
  if (typeof err === 'object' && err !== null) {
    const { code, name, message } = err as { code?: unknown; name?: unknown; message?: unknown };
    return [name, code, message].filter((v) => v !== undefined && v !== '').join(' ') || JSON.stringify(err);
  }
  return typeof err === 'number' || /^\d+$/.test(String(err)) ? `Fehler ${String(err)} ohne Beschreibung` : String(err);
}

const PAIRING_HINT = 'Das Gerät erlaubt diesen Zugriff nicht. Vielleicht verlangt es eine Kopplung in den Android-Einstellungen.';

/** Chrome reports a closed picker, a missing adapter and a missing permission all as NotFoundError. */
export function isPickerCancelled(err: unknown): boolean {
  return errorName(err) === 'NotFoundError' && /cancel/i.test((err as Error).message);
}

const errorName = (err: unknown): string => (err instanceof Error || err instanceof DOMException ? err.name : '');

/** What usually causes this error at this stage, in words the rower's owner can act on. */
export function hintFor(stage: ConnectionStage, err: unknown): string | undefined {
  const name = errorName(err);
  const message = err instanceof Error || err instanceof DOMException ? err.message : '';
  if (stage === 'picker') {
    if (err !== undefined && name === '') return 'Der Browser nennt keinen Grund. Ist Bluetooth eingeschaltet, und darf der Browser es verwenden? Auf iPad und iPhone: Einstellungen → Datenschutz & Sicherheit → Bluetooth.';
    if (/denied.*permission/i.test(message) || name === 'NotAllowedError') return 'Erlaube Chrome in den Android-Einstellungen „Geräte in der Nähe“ und den Standort.';
    if (/disabled/i.test(message)) return 'Web Bluetooth ist in diesem Browser gesperrt.';
    if (/adapter|not available|low energy/i.test(message)) return 'Schalte Bluetooth am Tablet ein.';
    if (name === 'SecurityError') return 'Der Browser verlangt einen direkten Tipp auf den Knopf und eine https-Seite.';
    return undefined;
  }
  if (name === 'MissingPartError') return 'Das Gerät bietet dieses Protokoll nicht an. Wähle „Automatisch“ oder ein anderes.';
  if (/paired|authenti|encrypt/i.test(message)) return PAIRING_HINT;
  if (/disconnected/i.test(message)) return 'Das Gerät hat die Verbindung selbst getrennt. Meist ist noch eine andere App verbunden.';
  if (stage === 'gatt') {
    return 'Schließe andere Apps, die mit dem Gerät verbunden sind (z. B. Kinomap), rudere kurz an, damit der Monitor wach ist, und geh näher heran.';
  }
  if (stage === 'services' && name === 'NotFoundError') return 'Das Gerät spricht keines der eingebauten Protokolle, oder ein anderes Gerät wurde gewählt.';
  if (name === 'StepTimeoutError') return 'Schalte den Monitor aus und wieder ein und versuche es noch einmal.';
  if (name === 'NotSupportedError' || name === 'NotAllowedError' || name === 'SecurityError') return PAIRING_HINT;
  return undefined;
}
