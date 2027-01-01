import { t } from '../../i18n';
import { fullUuid, type ProtocolLink } from '../gattLink';
import { PacketReader } from '../packetReader';
import type { RowerMetrics } from '../types';
import type { RowerProtocol } from './protocol';

const SERVICE = 0x1818;
const MEASUREMENT = 0x2a63;

const CRANK_TICKS = 1024;
/** No turn for this long means that nobody is rowing. */
const STANDSTILL_MS = 6000;

interface PowerReading {
  power: number;
  crank?: { turns: number; ticks: number };
}

export function parseCyclingPower(view: DataView): PowerReading {
  const r = new PacketReader(view, 'Cycling Power Measurement');
  const flags = r.uint16('flags');
  const reading: PowerReading = { power: r.sint16('power') };
  if (flags & (1 << 0)) r.skip(1, 'pedal balance');
  if (flags & (1 << 2)) r.skip(2, 'torque');
  if (flags & (1 << 4)) r.skip(6, 'wheel revolutions');
  if (flags & (1 << 5)) reading.crank = { turns: r.uint16('crank revolutions'), ticks: r.uint16('crank time') };
  return reading;
}

/** Turns crank readings into strokes: one turn is one stroke. */
export class CrankStrokes {
  private last: { turns: number; ticks: number } | undefined;
  private lastTurnAt = -Infinity;
  private strokes = 0;
  /** Unknown until the first turn; some devices have a crank field that never counts. */
  private rate: number | undefined;

  update(crank: { turns: number; ticks: number }, now: number): RowerMetrics {
    if (this.last) {
      // Both counters are 16 bits wide and start again at 0.
      const turns = (crank.turns - this.last.turns) & 0xffff;
      const ticks = (crank.ticks - this.last.ticks) & 0xffff;
      if (turns > 0 && ticks > 0) {
        this.strokes += turns;
        // After a break the clock of the crank may have gone round (every 64 s): count, but do not divide.
        const rested = now - this.lastTurnAt > STANDSTILL_MS;
        this.rate = rested ? undefined : (turns * 60 * CRANK_TICKS) / ticks;
        this.lastTurnAt = now;
      } else if (this.strokes > 0 && now - this.lastTurnAt > STANDSTILL_MS) {
        this.rate = 0;
      }
    }
    this.last = crank;
    if (this.strokes === 0) return {};
    return { strokeCount: this.strokes, ...(this.rate !== undefined && { strokeRate: Math.round(this.rate * 2) / 2 }) };
  }
}

async function open(link: ProtocolLink): Promise<void> {
  const strokes = new CrankStrokes();
  await link.subscribe(SERVICE, MEASUREMENT, (view) => {
    const { power, crank } = parseCyclingPower(view);
    return { power, ...(crank && strokes.update(crank, performance.now())) };
  });
}

/** Power meter standard; pace and distance follow from the watts. */
export const cyclingPower: RowerProtocol = {
  id: 'power',
  get label() {
    return t('Leistungsmesser', 'Power meter');
  },
  tested: false,
  get machines() {
    return t('Geräte und Brücken, die nur Watt senden (Pace und Distanz werden daraus berechnet)', 'Machines and bridges that send only watts (pace and distance are worked out from them)');
  },
  filters: [{ services: [SERVICE] }],
  services: [SERVICE],
  suits: (services) => (services.has(fullUuid(SERVICE)) ? 20 : 0),
  open,
};
