import { RowerFlags as F } from './ftmsParser';
import type { RowerMetrics } from './types';

/**
 * Encodes metrics as an FTMS Rower Data (0x2AD1) packet, the inverse of parseRowerData.
 * Used by the simulator so simulated data takes the same path as real Bluetooth data.
 * Only the fields present in `m` are written; stroke rate and count go together (bit 0).
 */
export function encodeRowerData(m: RowerMetrics): DataView {
  const bytes: number[] = [];
  const u8 = (v: number) => bytes.push(Math.round(v) & 0xff);
  const u16 = (v: number) => {
    const x = Math.round(v) & 0xffff;
    bytes.push(x & 0xff, x >> 8);
  };
  const u24 = (v: number) => {
    const x = Math.round(v) & 0xffffff;
    bytes.push(x & 0xff, (x >> 8) & 0xff, x >> 16);
  };

  let flags = 0;
  if (m.strokeRate !== undefined && m.strokeCount !== undefined) {
    u8(m.strokeRate * 2);
    u16(m.strokeCount);
  } else {
    flags |= F.MORE_DATA;
  }
  if (m.avgStrokeRate !== undefined) { flags |= F.AVG_STROKE_RATE; u8(m.avgStrokeRate * 2); }
  if (m.totalDistance !== undefined) { flags |= F.TOTAL_DISTANCE; u24(m.totalDistance); }
  if (m.pace !== undefined) { flags |= F.INSTANT_PACE; u16(m.pace); }
  if (m.avgPace !== undefined) { flags |= F.AVG_PACE; u16(m.avgPace); }
  if (m.power !== undefined) { flags |= F.INSTANT_POWER; u16(m.power); }
  if (m.avgPower !== undefined) { flags |= F.AVG_POWER; u16(m.avgPower); }
  if (m.resistanceLevel !== undefined) { flags |= F.RESISTANCE_LEVEL; u16(m.resistanceLevel); }
  if (m.totalEnergy !== undefined || m.energyPerHour !== undefined || m.energyPerMinute !== undefined) {
    flags |= F.EXPENDED_ENERGY;
    u16(m.totalEnergy ?? 0xffff);
    u16(m.energyPerHour ?? 0xffff);
    u8(m.energyPerMinute ?? 0xff);
  }
  if (m.heartRate !== undefined) { flags |= F.HEART_RATE; u8(m.heartRate); }
  if (m.met !== undefined) { flags |= F.METABOLIC_EQUIVALENT; u8(m.met * 10); }
  if (m.elapsedTime !== undefined) { flags |= F.ELAPSED_TIME; u16(m.elapsedTime); }
  if (m.remainingTime !== undefined) { flags |= F.REMAINING_TIME; u16(m.remainingTime); }

  return new DataView(new Uint8Array([flags & 0xff, flags >> 8, ...bytes]).buffer);
}
