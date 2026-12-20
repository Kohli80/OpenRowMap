import { FTMS_SERVICE, FtmsParseError, ROWER_DATA_CHARACTERISTIC, parseRowerData } from './ftmsParser';
import { Emitter, type ConnectionState, type RowerSource } from './rowerSource';
import type { RowerMetrics } from './types';

const AVAILABILITY_TIMEOUT_MS = 1500;

export type BluetoothSupport =
  | { ok: true }
  | { ok: false; reason: 'insecure-context' | 'no-web-bluetooth' | 'no-adapter' };

/** Checks whether this browser can talk to a rower over Web Bluetooth (spec: unsupported browsers). */
export async function checkBluetoothSupport(): Promise<BluetoothSupport> {
  if (!window.isSecureContext) return { ok: false, reason: 'insecure-context' };
  if (!('bluetooth' in navigator) || !navigator.bluetooth) return { ok: false, reason: 'no-web-bluetooth' };
  try {
    // getAvailability is optional and can hang on some platforms: never wait long for it.
    const available = navigator.bluetooth.getAvailability
      ? await Promise.race([
          navigator.bluetooth.getAvailability(),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(true), AVAILABILITY_TIMEOUT_MS)),
        ])
      : true;
    if (!available) return { ok: false, reason: 'no-adapter' };
  } catch {
    // If the check fails, let the device picker report problems.
  }
  return { ok: true };
}

/** The user closed the device picker without choosing a rower. */
export class PickerCancelledError extends Error {
  constructor() {
    super('No rower selected');
    this.name = 'PickerCancelledError';
  }
}

/**
 * Rower over Web Bluetooth (FTMS Rower Data notifications).
 * The first connect() must run inside a user gesture, because it opens the browser's
 * device picker. Later calls reconnect to the same device without a picker.
 */
export class BleRowerSource implements RowerSource {
  readonly kind = 'ble' as const;
  private _state: ConnectionState = 'disconnected';
  private device: BluetoothDevice | undefined;
  private characteristic: BluetoothRemoteGATTCharacteristic | undefined;
  private readonly metricsEmitter = new Emitter<RowerMetrics>();
  private readonly stateEmitter = new Emitter<ConnectionState>();
  private manualDisconnect = false;

  get state(): ConnectionState {
    return this._state;
  }

  /** Name the rower advertises, once a device was chosen. */
  get deviceName(): string | undefined {
    return this.device?.name;
  }

  async connect(): Promise<void> {
    if (this._state !== 'disconnected') return;
    this.manualDisconnect = false;
    if (!this.device) {
      try {
        this.device = await navigator.bluetooth.requestDevice({ filters: [{ services: [FTMS_SERVICE] }] });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotFoundError') throw new PickerCancelledError();
        throw err;
      }
      this.device.addEventListener('gattserverdisconnected', this.onDisconnected);
    }

    this.setState('connecting');
    try {
      const server = await this.device.gatt!.connect();
      const service = await server.getPrimaryService(FTMS_SERVICE);
      this.characteristic = await service.getCharacteristic(ROWER_DATA_CHARACTERISTIC);
      this.characteristic.addEventListener('characteristicvaluechanged', this.onNotification);
      await this.characteristic.startNotifications();
      // Note: some rowers only stream after a Fitness Machine Control Point "start" command (0x2AD9).
      // Whether the MR380 needs it is open (task 1.3); add the write here if it does.
      this.setState('connected');
    } catch (err) {
      this.setState('disconnected');
      throw err;
    }
  }

  disconnect(): void {
    this.manualDisconnect = true;
    this.characteristic?.removeEventListener('characteristicvaluechanged', this.onNotification);
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    this.setState('disconnected');
  }

  /** True when the last disconnect was not requested by the app (connection lost). */
  get lostConnection(): boolean {
    return this._state === 'disconnected' && !this.manualDisconnect && this.device !== undefined;
  }

  onMetrics(listener: (metrics: RowerMetrics) => void): () => void {
    return this.metricsEmitter.on(listener);
  }

  onStateChange(listener: (state: ConnectionState) => void): () => void {
    return this.stateEmitter.on(listener);
  }

  private readonly onNotification = (event: Event): void => {
    const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
    if (!value) return;
    try {
      this.metricsEmitter.emit(parseRowerData(value));
    } catch (err) {
      // A malformed packet must not end the session; skip it.
      if (err instanceof FtmsParseError) console.warn(err.message);
      else throw err;
    }
  };

  private readonly onDisconnected = (): void => {
    this.characteristic?.removeEventListener('characteristicvaluechanged', this.onNotification);
    this.characteristic = undefined;
    this.setState('disconnected');
  };

  private setState(state: ConnectionState): void {
    if (state === this._state) return;
    this._state = state;
    this.stateEmitter.emit(state);
  }
}
