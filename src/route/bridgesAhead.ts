import type { RoutePath } from './route';
import type { Crossing } from './routeFormat';

export interface BridgeAhead {
  name: string;
  /** Metres from the start to the near edge of the bridge. */
  at: number;
}

/** The map names the line that runs over this one, not the bridge. */
const NAMES: Record<string, string> = { 'Regional Stadtbahn Linz': 'Eisenbahnbrücke' };
/** Only piers are left of it. */
const GONE = ['Old Blackfriars Railway Bridge'];
/** From here on the next bridge is announced, metres. */
const ANNOUNCED = 1000;
const STEP = 5;

/** Where the segments p1-p2 and q1-q2 cross, as the share of p1-p2; undefined if they do not. */
function crossAt(p1: readonly number[], p2: readonly number[], q1: readonly number[], q2: readonly number[]): number | undefined {
  const [rx, rz, sx, sz] = [p2[0] - p1[0], p2[1] - p1[1], q2[0] - q1[0], q2[1] - q1[1]];
  const d = rx * sz - rz * sx;
  if (d === 0) return undefined;
  const [ox, oz] = [q1[0] - p1[0], q1[1] - p1[1]];
  const t = (ox * sz - oz * sx) / d;
  const u = (ox * rz - oz * rx) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : undefined;
}

/** The bridges with a name that a way passes under, in their order; the carriageways of one bridge count as one. */
export function bridgesAlong(path: Pick<RoutePath, 'length' | 'poseAt'>, crossings: Crossing[]): BridgeAhead[] {
  const first = new Map<string, number>();
  const points: Array<[number, number]> = [];
  for (let d = 0; d < path.length + STEP; d += STEP) {
    const { x, z } = path.poseAt(d);
    points.push([x, z]);
  }
  for (const c of crossings) {
    if (c.kind !== 'bridge' || !c.name || GONE.includes(c.name)) continue;
    const name = NAMES[c.name] ?? c.name.replace(/^Bypass /, '');
    for (let i = 0; i < points.length - 1; i++) {
      for (let j = 0; j < c.points.length - 1; j++) {
        const t = crossAt(points[i], points[i + 1], c.points[j], c.points[j + 1]);
        if (t === undefined) continue;
        const at = (i + t) * STEP - c.width / 2;
        if (at < (first.get(name) ?? Infinity)) first.set(name, at);
      }
    }
  }
  return [...first].map(([name, at]) => ({ name, at })).sort((a, b) => a.at - b.at);
}

/** Tells whether a place on the water lies under the deck of a bridge. */
export function deckAbove(crossings: readonly Crossing[]): (x: number, z: number) => boolean {
  const spans = crossings.filter((c) => c.kind === 'bridge' && !c.area).flatMap((c) => c.points.slice(1).map((b, i) => ({ a: c.points[i], b, half: c.width / 2 })));
  return (x, z) =>
    spans.some(({ a, b, half }) => {
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < half;
    });
}

/** The bridge the boat comes to next, with the metres up to it; undefined while it is far off. */
export function nextBridge(bridges: BridgeAhead[], distance: number): { name: string; distance: number } | undefined {
  const next = bridges.find((b) => b.at > distance);
  return next && next.at - distance <= ANNOUNCED ? { name: next.name, distance: next.at - distance } : undefined;
}
