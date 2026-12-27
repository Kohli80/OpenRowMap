import type { Progress } from './session';

// Where the rower stopped on a route, kept in the browser (save-ride-progress).

/** Who rowed: the simulation never replaces what was rowed on a machine. */
export type RideKind = 'ble' | 'sim';

export interface SavedRide extends Progress {
  kind: RideKind;
}

const KEY = 'openrowmap.ride.';
/** Shorter rides are not worth a question, and leave alone what was saved before, metres. */
export const SHORTEST_RIDE = 50;

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** The ride left unfinished on a route; storage may be blocked or hold something else. */
export function loadRide(route: string): SavedRide | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(KEY + route) ?? 'null') as Partial<SavedRide> | null;
    if (!v || (v.kind !== 'ble' && v.kind !== 'sim')) return undefined;
    const { kind, distance, elapsed, strokes, strokeRateSum, strokeRateSamples } = v;
    if (!isCount(distance) || !isCount(elapsed) || !isCount(strokes) || !isCount(strokeRateSum) || !isCount(strokeRateSamples)) return undefined;
    if (distance < SHORTEST_RIDE) return undefined;
    const ride: SavedRide = { kind, distance, elapsed, strokes, strokeRateSum, strokeRateSamples };
    const { powerSum, powerSamples, heartRateSum, heartRateSamples } = v;
    if (isCount(powerSum) && isCount(powerSamples)) Object.assign(ride, { powerSum, powerSamples });
    if (isCount(heartRateSum) && isCount(heartRateSamples)) Object.assign(ride, { heartRateSum, heartRateSamples });
    return ride;
  } catch {
    return undefined;
  }
}

const mayReplace = (route: string, kind: RideKind) => kind === 'ble' || loadRide(route)?.kind !== 'ble';

/** Remembers where a ride has got to. */
export function saveRide(route: string, ride: SavedRide): void {
  if (ride.distance < SHORTEST_RIDE || !mayReplace(route, ride.kind)) return;
  try {
    localStorage.setItem(KEY + route, JSON.stringify(ride));
  } catch {
    // Not remembered; the ride goes on.
  }
}

/** Forgets the ride of a route that has been rowed to its end. */
export function clearRide(route: string, kind: RideKind): void {
  if (!mayReplace(route, kind)) return;
  try {
    localStorage.removeItem(KEY + route);
  } catch {
    // Nothing was remembered either.
  }
}
