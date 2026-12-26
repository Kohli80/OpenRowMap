/** A packet that does not have the form its protocol promises. */
export class PacketError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PacketError';
  }
}

/** Little-endian reader that fails loudly on a truncated packet. */
export class PacketReader {
  private offset = 0;
  constructor(
    private readonly view: DataView,
    private readonly what: string,
  ) {}

  private take(bytes: number, field: string): number {
    const at = this.offset;
    if (at + bytes > this.view.byteLength) {
      throw new PacketError(`${this.what} truncated: ${field} needs ${bytes} byte(s) at offset ${at}, packet has ${this.view.byteLength}`);
    }
    this.offset += bytes;
    return at;
  }

  uint8(field: string): number {
    return this.view.getUint8(this.take(1, field));
  }

  uint16(field: string): number {
    return this.view.getUint16(this.take(2, field), true);
  }

  sint16(field: string): number {
    return this.view.getInt16(this.take(2, field), true);
  }

  uint24(field: string): number {
    const at = this.take(3, field);
    return this.view.getUint16(at, true) | (this.view.getUint8(at + 2) << 16);
  }

  skip(bytes: number, field: string): void {
    this.take(bytes, field);
  }
}

/** Bytes as `f0 b2 01`, the way Bluetooth tools show them. */
export function toHex(data: DataView | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}
