import { PacketError, PacketReader } from './packetReader';
import type { RowerMetrics } from './types';

/** Bluetooth SIG UUIDs for the Fitness Machine Service. */
export const FTMS_SERVICE = 0x1826;
export const ROWER_DATA_CHARACTERISTIC = 0x2ad1;
export const INDOOR_BIKE_DATA_CHARACTERISTIC = 0x2ad2;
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

/** An FTMS packet shorter than its flags announce. */
export { PacketError as FtmsParseError } from './packetReader';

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
  const r = new PacketReader(view, 'Rower Data');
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
  if (has(RowerFlags.EXPENDED_ENERGY)) readEnergy(r, m);
  if (has(RowerFlags.HEART_RATE)) m.heartRate = r.uint8('heart rate');
  if (has(RowerFlags.METABOLIC_EQUIVALENT)) m.met = r.uint8('metabolic equivalent') / 10;
  if (has(RowerFlags.ELAPSED_TIME)) m.elapsedTime = r.uint16('elapsed time');
  if (has(RowerFlags.REMAINING_TIME)) m.remainingTime = r.uint16('remaining time');

  return m;
}

/** The three energy fields that all FTMS machines share. */
function readEnergy(r: PacketReader, m: RowerMetrics): void {
  const total = r.uint16('total energy');
  const perHour = r.uint16('energy per hour');
  const perMinute = r.uint8('energy per minute');
  if (total !== UINT16_NOT_AVAILABLE) m.totalEnergy = total;
  if (perHour !== UINT16_NOT_AVAILABLE) m.energyPerHour = perHour;
  if (perMinute !== UINT8_NOT_AVAILABLE) m.energyPerMinute = perMinute;
}

/**
 * Decodes one Indoor Bike Data (0x2AD2) notification. Some rowers report themselves as a bike:
 * cadence then stands for the stroke rate, speed for the pace.
 */
export function parseIndoorBikeData(view: DataView): RowerMetrics {
  const r = new PacketReader(view, 'Indoor Bike Data');
  const flags = r.uint16('flags');
  const has = (bit: number): boolean => (flags & (1 << bit)) !== 0;
  const m: RowerMetrics = {};
  // Bit 0 is inverted here as well: speed is present when it is cleared.
  if (!has(0)) {
    const kmh = r.uint16('speed') / 100;
    m.pace = kmh > 0 ? 1800 / kmh : 0;
  }
  if (has(1)) r.skip(2, 'average speed');
  if (has(2)) m.strokeRate = r.uint16('cadence') / 2;
  if (has(3)) m.avgStrokeRate = r.uint16('average cadence') / 2;
  if (has(4)) m.totalDistance = r.uint24('total distance');
  if (has(5)) m.resistanceLevel = r.sint16('resistance level');
  if (has(6)) m.power = r.sint16('instantaneous power');
  if (has(7)) m.avgPower = r.sint16('average power');
  if (has(8)) readEnergy(r, m);
  if (has(9)) m.heartRate = r.uint8('heart rate');
  if (has(10)) m.met = r.uint8('metabolic equivalent') / 10;
  if (has(11)) m.elapsedTime = r.uint16('elapsed time');
  if (has(12)) m.remainingTime = r.uint16('remaining time');
  return m;
}

/** Parses a hex dump such as nRF Connect shows ("0x2C-00-..." or "2c 00 ..."). */
export function hexToDataView(hex: string): DataView {
  const clean = hex.replace(/^0x/i, '').replace(/[^0-9a-f]/gi, '');
  if (clean.length % 2 !== 0) throw new PacketError(`Odd number of hex digits: "${hex}"`);
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return new DataView(bytes.buffer);
}
