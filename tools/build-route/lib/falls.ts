// Waterfalls from the mapped streams and the terrain: wherever a stream drops steeply for long enough it is drawn as one.
import type { Fall } from '../../../src/route/routeFormat.ts';
import { dist, type Vec2 } from './geo.ts';
import { resample } from './path.ts';

export interface Stream {
  id: number;
  river: boolean;
  name?: string;
  points: Vec2[];
}

const STEP = 6;
/** Streams further than this from the rowing line are left out, metres. */
export const FALL_RANGE = 1700;
/** Rise per metre from which water shows white, measured over 24 m, and gaps in it that are bridged. */
const STEEP = 0.55;
const GAP = 60;
/** Least drop of a fall, metres. */
export const FALL_DROP = 35;

export function findFalls(
  streams: Stream[],
  heightAt: (p: Vec2) => number,
  distanceToPath: (p: Vec2) => number,
  known: Record<string, { name?: string; width: number }>,
): Fall[] {
  const out: Fall[] = [];
  for (const s of streams) {
    const own = known[`w${s.id}`];
    if (own?.width === 0 || s.points.length < 2 || !s.points.some((p) => distanceToPath(p) < FALL_RANGE)) continue;
    let { samples } = resample(s.points, STEP);
    let y = samples.map(heightAt);
    if (y[0] < y[y.length - 1]) [samples, y] = [samples.slice().reverse(), y.slice().reverse()];
    const steep = y.map((_, i) => {
      const [a, b] = [Math.max(0, i - 2), Math.min(y.length - 1, i + 2)];
      return b > a && (y[a] - y[b]) / ((b - a) * STEP) > STEEP;
    });
    // Runs of steep water, joined over short ledges.
    const runs: Array<[number, number]> = [];
    steep.forEach((v, i) => {
      if (!v) return;
      const last = runs[runs.length - 1];
      if (last && (i - last[1]) * STEP <= GAP) last[1] = i;
      else runs.push([i, i]);
    });
    for (const [a, b] of runs) {
      const from = Math.max(0, a - 1);
      const to = Math.min(samples.length - 1, b + 2);
      if (y[from] - y[to] < (own ? 12 : FALL_DROP) || distanceToPath(samples[to]) > FALL_RANGE) continue;
      // Longer streams have gathered more water by the time they get here.
      const width = own?.width ?? (s.river ? 5 : Math.min(3, 0.9 + (a * STEP) / 900));
      const points = samples.slice(from, to + 1).filter((p, i, all) => i === 0 || dist(p, all[i - 1]) > 0.5);
      out.push({ ...(own?.name ?? s.name ? { name: own?.name ?? s.name } : {}), width: Math.round(width * 10) / 10, points: points.map((p): [number, number] => [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10]) });
    }
  }
  return out;
}
