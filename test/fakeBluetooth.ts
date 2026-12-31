import { fullUuid } from '../src/rower/gattLink';

type Props = Partial<Record<'read' | 'write' | 'writeWithoutResponse' | 'notify' | 'indicate', boolean>>;

export class FakeCharacteristic extends EventTarget {
  readonly uuid: string;
  readonly properties: Props;
  value: DataView | undefined;
  subscribed = false;
  readonly written: number[][] = [];
  /** Answers a write, e.g. by sending a packet. */
  onWrite: ((bytes: number[]) => void) | undefined;
  startError: DOMException | undefined;
  readText = '';

  constructor(uuid: number | string, properties: Props) {
    super();
    this.uuid = fullUuid(uuid);
    this.properties = properties;
  }

  async startNotifications(): Promise<this> {
    if (this.startError) throw this.startError;
    this.subscribed = true;
    return this;
  }

  async writeValueWithResponse(data: Uint8Array): Promise<void> {
    this.written.push([...data]);
    this.onWrite?.([...data]);
  }

  writeValueWithoutResponse(data: Uint8Array): Promise<void> {
    return this.writeValueWithResponse(data);
  }

  async readValue(): Promise<DataView> {
    return new DataView(new TextEncoder().encode(this.readText).buffer as ArrayBuffer);
  }

  /** Sends a packet to whoever subscribed. */
  send(bytes: ArrayLike<number> | string): void {
    if (!this.subscribed) return;
    const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : Uint8Array.from(bytes);
    this.value = new DataView(data.buffer as ArrayBuffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

export type FakeServices = Array<{ uuid: number | string; characteristics: FakeCharacteristic[] }>;

export class FakeDevice extends EventTarget {
  connects = 0;
  /** Errors of the next connection attempts, in order. */
  readonly connectErrors: DOMException[] = [];
  /** The device never answers. */
  hangs = false;
  readonly gatt: { connected: boolean; connect(): Promise<unknown>; disconnect(): void };

  constructor(
    readonly name: string,
    readonly services: FakeServices,
  ) {
    super();
    const server = {
      getPrimaryServices: async () => {
        if (services.length === 0) throw new DOMException('No Services found in device.', 'NotFoundError');
        return services.map((s) => ({ uuid: fullUuid(s.uuid), getCharacteristics: async () => s.characteristics }));
      },
    };
    this.gatt = {
      connected: false,
      connect: async () => {
        this.connects++;
        if (this.hangs) return new Promise(() => undefined);
        const error = this.connectErrors.shift();
        if (error) throw error;
        this.gatt.connected = true;
        return server;
      },
      disconnect: () => {
        if (this.gatt.connected) this.drop();
      },
    };
  }

  /** The radio link breaks. */
  drop(): void {
    this.gatt.connected = false;
    this.dispatchEvent(new Event('gattserverdisconnected'));
  }
}

/** Puts a Web Bluetooth into the page whose picker returns `device` or fails; returns the picker's requests. */
export function installBluetooth(device: FakeDevice | DOMException, refuse: (options: RequestDeviceOptions) => unknown = () => undefined): RequestDeviceOptions[] {
  const requests: RequestDeviceOptions[] = [];
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: {
      getAvailability: async () => true,
      requestDevice: async (options: RequestDeviceOptions) => {
        requests.push(options);
        const refusal = refuse(options);
        // As Bluefy does: not an Error, only a number.
        if (refusal !== undefined) throw refusal;
        if (device instanceof DOMException) throw device;
        return device;
      },
    },
  });
  return requests;
}
