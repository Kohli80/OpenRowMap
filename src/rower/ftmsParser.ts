import type { RowerMetrics } from './types';

/** Bluetooth SIG UUIDs for the Fitness Machine Service. */
export const FTMS_SERVICE = 0x1826;
export const ROWER_DATA_CHARACTERISTIC = 0x2ad1;
export const FTMS_CONTROL_POINT = 0x2ad9;

/** Rower Data flag bits (FTMS v1.0, section 4.8). */
export const RowerFlags = {
  /** Inverted: when CLEARED, Stroke Rate and Stroke Count are present. */
  MORE_DATA: 1 << 0,
  AVG_STROKE_RATE: 1 << 1,
  TOTAL_DISTANCE: 1 << 2,
  INSTANT_PACE: 1 << 3,
  AVG_PACE: 1 << 4,
  INSTANT_POWER: 1 << 5,
  AVG_POWER: 1 << 6,
  RESISTANCE_LEVEL: 1 << 7,
  EXPENDED_ENERGY: 1 << 8,
  HEART_RATE: 1 << 9,
  METABOLIC_EQUIVALENT: 1 << 10,
  ELAPSED_TIME: 1 << 11,
  REMAINING_TIME: 1 << 12,
} as const;

/** FTMS marks an energy field as "not available" with all bits set. */
const UINT16_NOT_AVAILABLE = 0xffff;
const UINT8_NOT_AVAILABLE = 0xff;

export class FtmsParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FtmsParseError';
  }
}

/** Little-endian reader that fails loudly on a truncated packet. */
class Reader {
  private offset = 0;
  constructor(private readonly view: DataView) {}

  private need(bytes: number, field: string): void {
    if (this.offset + bytes > this.view.byteLength) {
      throw new FtmsParseError(
        `Rower Data truncated: ${field} needs ${bytes} byte(s) at offset ${this.offset}, packet has ${this.view.byteLength}`,
      );
    }
  }

  uint8(field: string): number {
    this.need(1, field);
    return this.view.getUint8(this.offset++);
  }

  uint16(field: string): number {
    this.need(2, field);
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  sint16(field: string): number {
    this.need(2, field);
    const v = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return v;
  }

  uint24(field: string): number {
    this.need(3, field);
    const v = this.view.getUint16(this.offset, true) | (this.view.getUint8(this.offset + 2) << 16);
    this.offset += 3;
    return v;
  }
}

/**
 * Decodes one Rower Data (0x2AD1) notification.
 *
 * Returns only the fields present in this packet. Rowers may spread one
 * reading over several notifications, so callers merge the results into
 * their last known metrics. Reserved flag bits (13-15) are ignored.
 *
 * @throws FtmsParseError if the packet is shorter than its flags announce.
 */
export function parseRowerData(view: DataView): RowerMetrics {
  const r = new Reader(view);
  const flags = r.uint16('flags');
  const has = (bit: number): boolean => (flags & bit) !== 0;
  const m: RowerMetrics = {};

  if (!has(RowerFlags.MORE_DATA)) {
    m.strokeRate = r.uint8('stroke rate') / 2;
    m.strokeCount = r.uint16('stroke count');
  }
  if (has(RowerFlags.AVG_STROKE_RATE)) m.avgStrokeRate = r.uint8('average stroke rate') / 2;
  if (has(RowerFlags.TOTAL_DISTANCE)) m.totalDistance = r.uint24('total distance');
  if (has(RowerFlags.INSTANT_PACE)) m.pace = r.uint16('instantaneous pace');
  if (has(RowerFlags.AVG_PACE)) m.avgPace = r.uint16('average pace');
  if (has(RowerFlags.INSTANT_POWER)) m.power = r.sint16('instantaneous power');
  if (has(RowerFlags.AVG_POWER)) m.avgPower = r.sint16('average power');
  if (has(RowerFlags.RESISTANCE_LEVEL)) m.resistanceLevel = r.sint16('resistance level');
  if (has(RowerFlags.EXPENDED_ENERGY)) {
    const total = r.uint16('total energy');
    const perHour = r.uint16('energy per hour');
    const perMinute = r.uint8('energy per minute');
    if (total !== UINT16_NOT_AVAILABLE) m.totalEnergy = total;
    if (perHour !== UINT16_NOT_AVAILABLE) m.energyPerHour = perHour;
    if (perMinute !== UINT8_NOT_AVAILABLE) m.energyPerMinute = perMinute;
  }
  if (has(RowerFlags.HEART_RATE)) m.heartRate = r.uint8('heart rate');
  if (has(RowerFlags.METABOLIC_EQUIVALENT)) m.met = r.uint8('metabolic equivalent') / 10;
  if (has(RowerFlags.ELAPSED_TIME)) m.elapsedTime = r.uint16('elapsed time');
  if (has(RowerFlags.REMAINING_TIME)) m.remainingTime = r.uint16('remaining time');

  return m;
}

/** Parses a hex dump such as nRF Connect shows ("0x2C-00-..." or "2c 00 ..."). */
export function hexToDataView(hex: string): DataView {
  const clean = hex.replace(/^0x/i, '').replace(/[^0-9a-f]/gi, '');
  if (clean.length % 2 !== 0) throw new FtmsParseError(`Odd number of hex digits: "${hex}"`);
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return new DataView(bytes.buffer);
}
