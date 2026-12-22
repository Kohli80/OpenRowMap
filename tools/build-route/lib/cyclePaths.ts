// Cycle paths near the river, for the cyclists in the app (improve-water-sky-and-life).
import type { LonLat, Vec2 } from './geo.ts';
import { overpass, type BBox, type OsmWay } from './osm.ts';

/** Shorter lines are left out: cyclists would appear and vanish in view. */
export const MIN_PATH_LENGTH = 300;

export async function fetchCyclePaths(cacheDir: string, bbox: BBox): Promise<LonLat[][]> {
  const b = bbox.join(',');
  const q =
    `[out:json][timeout:180];(` +
    `way["highway"="cycleway"](${b});` +
    `way["highway"~"^(path|track|footway|service|unclassified)$"]["bicycle"="designated"](${b});` +
    `);out body geom;`;
  const ways = (await overpass(cacheDir, q)).filter((e): e is OsmWay => e.type === 'way');
  return ways
    .filter((w) => !(w.tags?.bridge && w.tags.bridge !== 'no') && !(w.tags?.tunnel && w.tags.tunnel !== 'no'))
    .map((w) => w.geometry.map((g) => ({ lon: g.lon, lat: g.lat })));
}

const length = (line: Vec2[]) => line.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z) : 0), 0);

/** Joins lines whose ends meet, going on as straight as possible at junctions. */
export function joinLines(lines: Vec2[][]): Vec2[][] {
  const pending = lines.filter((l) => l.length >= 2).map((l) => l.slice());
  const same = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z) < 0.05;
  const out: Vec2[][] = [];
  const extend = (line: Vec2[]): boolean => {
    const end = line[line.length - 1];
    const before = line[line.length - 2];
    let best = -1;
    let bestTurn = 0.3; // cosine: no sharp turns
    let bestLine: Vec2[] = [];
    pending.forEach((l, i) => {
      for (const c of [l, l.slice().reverse()]) {
        if (!same(c[0], end)) continue;
        const [ax, az, bx, bz] = [end.x - before.x, end.z - before.z, c[1].x - c[0].x, c[1].z - c[0].z];
        const turn = (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
        if (turn > bestTurn) [best, bestTurn, bestLine] = [i, turn, c];
      }
    });
    if (best < 0) return false;
    pending.splice(best, 1);
    line.push(...bestLine.slice(1));
    return true;
  };
  while (pending.length > 0) {
    const line = pending.shift()!;
    while (extend(line));
    line.reverse();
    while (extend(line));
    out.push(line);
  }
  return out;
}

/** Parts of the lines for which `keep` holds at every point, joined, at least MIN_PATH_LENGTH long. */
export function selectPaths(lines: Vec2[][], keep: (p: Vec2) => boolean): Vec2[][] {
  const parts: Vec2[][] = [];
  for (const line of joinLines(lines)) {
    let run: Vec2[] = [];
    for (const p of line) {
      if (keep(p)) run.push(p);
      else {
        parts.push(run);
        run = [];
      }
    }
    parts.push(run);
  }
  return parts.filter((p) => p.length >= 2 && length(p) >= MIN_PATH_LENGTH);
}
