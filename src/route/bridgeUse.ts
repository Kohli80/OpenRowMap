import type { Crossing, Street } from './routeFormat';

export type BridgeUse = 'road' | 'rail' | 'tram' | 'bus' | 'foot' | 'none';

/** What runs over a bridge. */
export function bridgeUse(c: Pick<Crossing, 'kind' | 'name' | 'width' | 'style' | 'area' | 'traffic'>): BridgeUse {
  if (c.kind !== 'bridge' || c.area || c.style === 'columns') return 'none';
  if (c.traffic) return c.traffic;
  // Planned tracks only (Linz).
  if (/Stadtbahn/.test(c.name ?? '')) return 'none';
  if (/Railway|Hungerford/.test(c.name ?? '')) return 'rail';
  if (c.width < 5) return 'foot';
  return c.name ? 'road' : 'none';
}

/** Width of the road or viaduct that leads on from a bridge, metres. */
export function leadWidth(c: Pick<Crossing, 'width' | 'oneway'>, use: BridgeUse): number {
  const most = use === 'rail' ? 15 : use === 'tram' || use === 'bus' ? 4.5 : use === 'foot' ? 4 : c.oneway ? 9 : 16;
  return Math.min(c.width, most);
}

/** Width of a street with all its lanes, metres. */
export function streetWidth(s: Pick<Street, 'rank' | 'oneway' | 'lanes'>): number {
  const usual = s.oneway ? (s.rank === 2 ? 2 : 1) : 2;
  const lanes = Math.min(6, Math.max(s.oneway ? 1 : 2, s.lanes ?? usual));
  return lanes * (s.rank === 2 ? 3.5 : 3) + (s.rank === 2 ? 1 : 0);
}
