// Even roads (smooth-street-heights): measured ground jumps by metres from one point to the next, above all where a
// road runs along the foot of a slope. Every road gets a smooth course without outliers, and the ground under it is
// cut away or filled up to fit. Asphalt and vehicles then follow the same course.
import { bridgeUse, leadWidth, streetWidth } from '../../../src/route/bridgeUse.ts';
import type { Building, Crossing, RouteMeta, Street } from '../../../src/route/routeFormat.ts';

/** Metres between two heights of a street. */
const STEP = 6;
/** The ground ends this far below the asphalt, metres: never above it, and never so low that the road floats. */
const CLEAR = 0.1;
const DEEPEST = 0.35;
/** Ups and downs shorter than this vanish, metres, by rank (side street, through street, main road). */
const WAVE = [110, 170, 260] as const;
/** Steepest road, by rank. */
const STEEPEST = [0.16, 0.13, 0.1] as const;
/** Measured heights further than this from the course, metres, count less and less; strict only at the end. */
const DOUBT = [6, 4, 3, 2, 1.5, 1, 0.7, 0.5, 0.5, 0.5, 0.5, 0.5];
/** A road this far below the ground is in a tunnel, and this far above it on a ramp or viaduct, metres. */
const TUNNEL = 2.5;
const RAISED = 1.5;
/** Roads further apart in height than this do not meet, metres. */
const APART = 3;
/** How far a cutting or an embankment may go beyond the road's own height, metres. */
const BEYOND = 1;
/** How far an embankment may rise at the wall of a house, metres. */
const AT_HOUSE = 0;
const ROUNDS = 300;
const LAST_CUTS = 20;

/** The last metres of a road, where it joins another one. */
const TIP = 12;
/** Spacing of the spots under a road that the ground has to fit, metres. */
const SPOT = 2;

type Point = [number, number];
/** Heights a road has to meet, by the number of the point, with their weights. */
type Fixed = Map<number, { height: number; weight: number }>;

export interface EvenRoads<B = Building> {
  /** Terrain heights with cuttings and embankments. */
  heights: Float32Array;
  /** The streets with their heights. */
  streets: Street[];
  /** The crossings with even roads beyond the bridges. */
  crossings: Crossing[];
  /** Buildings whose walls have to reach further down now, with the new height of their bottom. */
  deeper: Map<B, number>;
}

export interface RoadRoute<B extends Pick<Building, 'base' | 'rings'> = Building> {
  terrain: RouteMeta['terrain'];
  /** Cells along the edge of a terrain chunk. */
  chunkCells: number;
  heights: Float32Array;
  streets: Array<Omit<Street, 'heights'>>;
  crossings: Crossing[];
  buildings: B[];
  /** Outlines with the height of their bottom that cannot change: landmarks and detailed building parts. */
  models: Array<{ base: number; ring: Point[] }>;
  /** Whether a grid point lies in the water. */
  wet: (column: number, row: number) => boolean;
  /** Walls along the river: the ground behind them stays as it is as well. */
  quay: boolean;
}

const pairsOf = (ring: ArrayLike<number>): Point[] => Array.from({ length: ring.length / 2 }, (_, k): Point => [ring[k * 2], ring[k * 2 + 1]]);

/** Distance from the start at each point. */
function alongOf(points: readonly Point[]): number[] {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return at;
}

/** `count` + 1 evenly spaced points along a line; without `count` every `step` metres or so. */
export function resample(points: readonly Point[], count?: number, step = STEP): Point[] {
  const at = alongOf(points);
  const length = at[at.length - 1];
  const n = count ?? Math.max(1, Math.round(length / step));
  let k = 1;
  return Array.from({ length: n + 1 }, (_, i): Point => {
    const d = (i / n) * length;
    while (k < points.length - 1 && at[k] < d) k++;
    const t = Math.min(1, (d - at[k - 1]) / (at[k] - at[k - 1] || 1));
    return [points[k - 1][0] + (points[k][0] - points[k - 1][0]) * t, points[k - 1][1] + (points[k][1] - points[k - 1][1]) * t];
  });
}

/**
 * Smooth heights through `measured` at the distances `at`: ups and downs shorter than `wave` metres vanish. `weights`
 * say how much each height counts (Whittaker smoothing: least squares plus a penalty on bends).
 */
export function smoothHeights(at: readonly number[], measured: readonly number[], weights: readonly number[], wave: number): number[] {
  const n = at.length;
  if (n < 3) return [...measured];
  // Symmetric matrix with two side diagonals, a: main, b: next, c: the one after.
  const [a, b, c, y] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  const gap = (i: number) => Math.max(0.5, at[i + 1] - at[i]);
  for (let i = 0; i < n; i++) {
    const w = weights[i] * ((i > 0 ? gap(i - 1) : gap(0)) + (i < n - 1 ? gap(i) : gap(n - 2))) * 0.5;
    a[i] = w;
    y[i] = w * measured[i];
  }
  const stiff = (wave / (2 * Math.PI)) ** 4;
  for (let i = 1; i < n - 1; i++) {
    const [u, v] = [1 / gap(i - 1), 1 / gap(i)];
    const k = (2 * stiff) / (gap(i - 1) + gap(i));
    const m = -(u + v);
    a[i - 1] += k * u * u;
    a[i] += k * m * m;
    a[i + 1] += k * v * v;
    b[i - 1] += k * u * m;
    b[i] += k * m * v;
    c[i - 1] += k * u * v;
  }
  for (let i = 0; i < n; i++) {
    for (const [j, l] of [[i + 1, b[i]], [i + 2, c[i]]] as const) {
      if (j >= n) continue;
      const f = l / a[i];
      if (j === i + 1) {
        a[j] -= f * b[i];
        if (j + 1 < n) b[j] -= f * c[i];
      } else a[j] -= f * c[i];
      y[j] -= f * y[i];
    }
  }
  const out = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--) out[i] = (y[i] - (i + 1 < n ? b[i] * out[i + 1] : 0) - (i + 2 < n ? c[i] * out[i + 2] : 0)) / a[i];
  return out;
}

/** Heights nowhere steeper than `steepest`, halfway between the highest course below and the lowest one above. */
export function limitSlope(at: readonly number[], heights: readonly number[], steepest: number): number[] {
  const [up, down] = [[...heights], [...heights]];
  for (let i = 1; i < at.length; i++) {
    const rise = (at[i] - at[i - 1]) * steepest;
    up[i] = Math.max(up[i], up[i - 1] - rise);
    down[i] = Math.min(down[i], down[i - 1] + rise);
  }
  for (let i = at.length - 2; i >= 0; i--) {
    const rise = (at[i + 1] - at[i]) * steepest;
    up[i] = Math.max(up[i], up[i + 1] - rise);
    down[i] = Math.min(down[i], down[i + 1] + rise);
  }
  return up.map((h, i) => (h + down[i]) / 2);
}

/** Course of one road through measured heights; `fixed` gives heights it must meet, such as those of a crossing road, or hardly trusts. */
export function evenCourse(at: readonly number[], measured: readonly number[], fixed: Readonly<Pick<Fixed, 'get' | 'has'>>, wave: number, steepest: number): number[] {
  const target = measured.map((h, i) => fixed.get(i)?.height ?? h);
  // Beyond an end nothing says whether the ground goes on like that, so the heights there always count.
  const floor = (i: number) => (Math.min(i, at.length - 1 - i) < 8 ? 0.25 : 0);
  // The first course follows the median nearby, so that a group of outliers does not lead it astray.
  let course = target.map((h, i) => (fixed.has(i) ? h : median(target.slice(Math.max(0, i - 4), i + 5))));
  for (const doubt of DOUBT) course = smoothHeights(at, target, target.map((h, i) => fixed.get(i)?.weight ?? Math.max(floor(i), 1 / (1 + ((h - course[i]) / doubt) ** 2))), wave);
  const limited = limitSlope(at, course, steepest);
  if (limited.every((h, i) => Math.abs(h - course[i]) < 0.01)) return course;
  return smoothHeights(at, limited.map((h, i) => fixed.get(i)?.height ?? h), limited.map((_, i) => fixed.get(i)?.weight ?? 1), wave / 2);
}

function median(v: number[]): number {
  return v.sort((a, b) => a - b)[v.length >> 1];
}

interface Laid {
  points: Point[];
  at: number[];
  heights: number[];
  width: number;
  /** Where the road does not lie on the ground. */
  /** Rank of the street; 3 beyond a bridge. */
  rank: number;
  /** Whether an end, start and far end, meets another road already. */
  held?: [boolean, boolean];
  tunnel?: boolean[];
  raised?: boolean[];
}

/** The nearest place on another road. */
interface Contact {
  /** Metres between the middle lines. */
  off: number;
  height: number;
  width: number;
  rank: number;
  /** Whether the other road ends here, and whether that end meets a road. */
  end: boolean;
  held: boolean;
}

/** Finds roads already laid near a point. */
class Nearby {
  private readonly cells = new Map<string, Array<{ road: Laid; i: number }>>();
  private static readonly SIZE = 40;

  add(road: Laid): void {
    for (let i = 0; i < road.points.length - 1; i++) {
      const [[ax, az], [bx, bz]] = [road.points[i], road.points[i + 1]];
      const seen = new Set<string>();
      for (const [x, z] of [[ax, az], [(ax + bx) / 2, (az + bz) / 2], [bx, bz]]) {
        const key = `${Math.floor(x / Nearby.SIZE)}_${Math.floor(z / Nearby.SIZE)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        (this.cells.get(key) ?? this.cells.set(key, []).get(key)!).push({ road, i });
      }
    }
  }

  /** The nearest road, on the ground or else at about the given height: metres between the middle lines, its height there and its width. */
  find(x: number, z: number, height?: number, self?: Laid): Contact | undefined {
    let best: Contact | undefined;
    const [cx, cz] = [Math.floor(x / Nearby.SIZE), Math.floor(z / Nearby.SIZE)];
    for (let j = cx - 1; j <= cx + 1; j++) for (let k = cz - 1; k <= cz + 1; k++) {
      for (const { road, i } of this.cells.get(`${j}_${k}`) ?? []) {
        if (road === self || road.tunnel?.[i] || (height === undefined && road.raised?.[i])) continue;
        const [[ax, az], [bx, bz]] = [road.points[i], road.points[i + 1]];
        const [dx, dz] = [bx - ax, bz - az];
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const off = Math.hypot(ax + dx * t - x, az + dz * t - z);
        const h = road.heights[i] + (road.heights[i + 1] - road.heights[i]) * t;
        if (height !== undefined && Math.abs(h - height) > APART) continue;
        const along = road.at[i] + (road.at[i + 1] - road.at[i]) * t;
        const whole = road.at[road.at.length - 1];
        if (!best || off < best.off) best = { off, height: h, width: road.width, rank: road.rank, end: along < TIP || whole - along < TIP, held: along < TIP ? !!road.held?.[0] : !!road.held?.[1] };
      }
    }
    return best;
  }
}

/** Gives all roads of a route an even course and fits the ground to them. The route itself stays as it is. */
export function evenRoads<B extends Pick<Building, 'base' | 'rings'>>(route: RoadRoute<B>): EvenRoads<B> {
  const { width, height, cellSize, minX, minZ } = route.terrain;
  const heights = route.heights.slice();
  // On the edges of the chunks every second grid point lies midway between its neighbours, as in the mesh.
  const pairs = new Map<number, [number, number]>();
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
    const [dr, dc] = [r % route.chunkCells, c % route.chunkCells];
    const n = r * width + c;
    if ((dr === 0 || r === height - 1) && dc % 2 === 1 && c < width - 1) pairs.set(n, [n - 1, n + 1]);
    else if ((dc === 0 || c === width - 1) && dr % 2 === 1 && r < height - 1) pairs.set(n, [n - width, n + width]);
  }
  const level = () => pairs.forEach(([a, b], n) => (heights[n] = (heights[a] + heights[b]) / 2));
  level();
  /** The triangle under a point, as in the mesh (terrain.ts): three grid points and their shares. */
  const node = [0, 0, 0];
  const share = [0, 0, 0];
  const locate = (x: number, z: number) => {
    const fc = Math.min(width - 1.0001, Math.max(0, (x - minX) / cellSize));
    const fr = Math.min(height - 1.0001, Math.max(0, (z - minZ) / cellSize));
    const c = Math.floor(fc);
    const r = Math.floor(fr);
    const [tx, tz] = [fc - c, fr - r];
    node[1] = r * width + c + 1;
    node[2] = (r + 1) * width + c;
    if (tx + tz <= 1) {
      node[0] = r * width + c;
      [share[0], share[1], share[2]] = [1 - tx - tz, tx, tz];
    } else {
      node[0] = (r + 1) * width + c + 1;
      [share[0], share[1], share[2]] = [tx + tz - 1, 1 - tz, 1 - tx];
    }
  };
  const groundAt = (x: number, z: number) => {
    locate(x, z);
    return heights[node[0]] * share[0] + heights[node[1]] * share[1] + heights[node[2]] * share[2];
  };

  const evenGroundAt = (x: number, z: number) => {
    locate(x, z);
    const [b, c] = [node[1], node[2]];
    const [tx, tz] = [(x - minX) / cellSize - (b % width) + 1, (z - minZ) / cellSize - Math.floor(b / width)];
    return (heights[b - 1] * (1 - tx) + heights[b] * tx) * (1 - tz) + (heights[c] * (1 - tx) + heights[c + 1] * tx) * tz;
  };

  const near = new Nearby();
  const laid: Laid[] = [];
  const lay = (road: Laid) => {
    laid.push(road);
    near.add(road);
    return road;
  };

  /** On the asphalt of another road: the same height. Side by side, such as two carriageways: much the same. */
  const join = (fixed: Fixed, k: number, other: Contact | undefined, wide: number) => {
    const free = other ? other.off - (other.width + wide) / 2 : Infinity;
    if (free < 5) fixed.set(k, { height: other!.height, weight: free < 0.5 ? 1e4 : 100 });
  };

  // 1. Roads and tracks beyond the bridges: they start at the height of the deck.
  const crossings = route.crossings.map((c): Crossing => {
    const use = bridgeUse(c);
    if (use === 'none' || (!c.before && !c.after)) return c;
    const even = (lead: Crossing['before'], first: boolean) => {
      if (!lead?.length) return lead;
      // The last stretch of the deck leads the way.
      const deck = c.points.map(([x, z], i): [number, number, number] => [x, z, c.heights[i]]);
      const start = first ? deck.slice(0, 3).reverse() : deck.slice(-3);
      const all = [...start, ...lead];
      const points = all.map(([x, z]): Point => [x, z]);
      const at = alongOf(points);
      const ground = points.map(([x, z]) => groundAt(x, z));
      const fixed = new Map(start.map((p, i) => [i, { height: p[2], weight: 1e4 }]));
      const wide = leadWidth(c, use);
      const measured = all.map((p) => p[2]);
      points.forEach(([x, z], k) => k >= start.length && join(fixed, k, near.find(x, z, measured[k]), wide));
      // The far end meets the ground, or the street that goes on from there.
      const end = all.length - 1;
      if (!fixed.has(end)) fixed.set(end, { height: measured[end], weight: 30 });
      const course = evenCourse(at, measured, fixed, WAVE[1], STEEPEST[2]);
      const from = start.length - 1;
      lay({ points: points.slice(from), at: at.slice(from), heights: course.slice(from), width: wide, rank: 3, tunnel: all.slice(from).map((p, i) => p[2] < ground[i + from] - TUNNEL), raised: all.slice(from).map((p, i) => p[2] > ground[i + from] + RAISED) });
      return lead.map(([x, z], i): [number, number, number] => [x, z, Math.round(course[i + start.length] * 100) / 100]);
    };
    return { ...c, before: even(c.before, true), after: even(c.after, false) };
  });

  // 2. Streets, main roads and long ones first; the others join them at their height.
  const order = route.streets.map((s, i) => ({ s, i, points: resample(s.points) })).sort((a, b) => b.s.rank - a.s.rank || b.points.length - a.points.length);
  const paved = order.map(({ s, i, points }) => {
    const at = alongOf(points);
    const wide = streetWidth(s);
    const measured = points.map(([x, z]) => groundAt(x, z) + CLEAR);
    const fixed: Fixed = new Map();
    // Far above or below: the other road crosses on a bridge or in a cutting.
    const inside = (k: number) => Math.min(at[k], at[at.length - 1] - at[k]) >= TIP;
    // An end on the asphalt of the other road is a junction, however rough the ground is.
    const meets = (k: number, other: Contact | undefined): other is Contact => {
      const apart = other && !inside(k) && other.off < other.width / 2 ? 2 * APART : APART;
      return !!other && measured.slice(Math.max(0, k - 2), k + 3).some((h) => Math.abs(other.height - h) <= apart);
    };
    points.forEach(([x, z], k) => {
      // Over a dock or a stream the ground says nothing about the road.
      locate(x, z);
      if (node.some((n) => route.wet(n % width, Math.floor(n / width)))) fixed.set(k, { height: measured[k], weight: 1e-4 });
      const other = near.find(x, z);
      // Where the other road ends at this one, it is the other that has to follow.
      if (meets(k, other) && !(other.end && !other.held && inside(k))) join(fixed, k, other, wide);
    });
    const course = () => evenCourse(at, measured, fixed, WAVE[s.rank], STEEPEST[s.rank]);
    const held = (from: number, to: number) => [...fixed].some(([k, { weight }]) => weight >= 100 && at[k] >= from && at[k] <= to);
    const road = lay({ points, at, heights: course(), width: wide, rank: s.rank, held: [held(0, TIP), held(at[at.length - 1] - TIP, Infinity)] });
    return { s, i, road, points, fixed, wide, meets, inside, course };
  });
  // Streets that meet agree on a height: an end follows the road it joins, a street the one of higher rank, equals meet
  // halfway. Some rounds, because a street may meet several others.
  for (let round = 0; round < 5; round++) for (const { s, road, points, fixed, wide, meets, inside, course } of paved) {
    let met = false;
    points.forEach(([x, z], k) => {
      const other = near.find(x, z, undefined, road);
      if (!meets(k, other) || other.off > (other.width + wide) / 2 + 0.5) return;
      const end = !inside(k);
      const follow = end !== other.end ? (end ? 1 : other.held ? 0.5 : 0) : other.rank === s.rank ? 0.5 : other.rank > s.rank ? 1 : 0;
      if (follow === 0) fixed.delete(k);
      else fixed.set(k, { height: road.heights[k] + (other.height - road.heights[k]) * follow, weight: 1e4 });
      met = true;
    });
    if (met) road.heights = course();
  }
  const streets: Street[] = [];
  for (const { s, i, road } of paved) streets[i] = { ...s, heights: road.heights.map((v) => Math.round(v * 100) / 100) };

  // 3. Ground: every spot under a road pulls the corners of its triangle up or down by as little as possible.
  const spots: Array<{ x: number; z: number; low: number; high: number; house?: true; model?: true }> = [];
  for (const road of laid) {
    const { points, heights: h } = road;
    for (let i = 0; i < points.length; i++) {
      const [p, q] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const [nx, nz] = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
      const last = i === points.length - 1;
      const pieces = last ? 1 : Math.max(1, Math.round(Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]) / SPOT));
      const across = Math.max(2, Math.ceil(road.width / SPOT));
      for (let k = 0; k < pieces; k++) {
        const t = k / pieces;
        const [x, z, y] = last ? [...points[i], h[i]] : [points[i][0] + (points[i + 1][0] - points[i][0]) * t, points[i][1] + (points[i + 1][1] - points[i][1]) * t, h[i] + (h[i + 1] - h[i]) * t];
        // Up to a portal the road lies in a cutting; behind it the hill stays. A ramp gets an embankment only where it is low.
        const above = road.tunnel ? y - groundAt(x, z) : 0;
        if (above < -TUNNEL && (road.tunnel?.[i] || road.tunnel?.[i + 1])) continue;
        const free = above > RAISED && (road.raised?.[i] || road.raised?.[i + 1]);
        for (let j = 0; j <= across; j++) {
          const v = (j / across - 0.5) * (road.width + 0.6);
          spots.push({ x: x + nx * v, z: z + nz * v, low: free ? -Infinity : y - DEEPEST, high: y - CLEAR });
        }
      }
    }
  }
  // Walls end a little below the ground; it should not sink below them.
  const alongRing = (ring: Point[]) => [...ring, ...resample([...ring, ring[0]], undefined, 3)];
  const beside = route.buildings.map((b) => ({ b, wall: alongRing(pairsOf(b.rings[0])) })).filter(({ wall }) => wall.some(([x, z]) => near.find(x, z)));
  /** Ground along the walls of a building, on the mesh or evened out over the cell. */
  const alongWall = (wall: Point[]) => wall.map(([x, z]) => Math.min(groundAt(x, z), evenGroundAt(x, z)));
  const before = beside.map(({ wall }) => alongWall(wall));
  beside.forEach(({ b, wall }, i) => {
    for (const [x, z] of wall) {
      if (Math.min(...before[i]) > b.base) spots.push({ x, z, low: b.base + 0.1, high: Infinity });
      // An embankment ends at the houses: it must not bury them.
      spots.push({ x, z, low: -Infinity, high: groundAt(x, z) + AT_HOUSE, house: true });
    }
  });
  // Landmarks cannot reach deeper, so there the ground stays above their bottom, whatever the road needs.
  for (const { base, ring } of route.models) for (const [x, z] of alongRing(ring)) {
    const ground = groundAt(x, z);
    if (near.find(x, z) && ground > base - 1) spots.push({ x, z, low: Math.min(ground, base + 0.1), high: ground + AT_HOUSE, model: true, house: true });
  }
  fit(spots);
  level();
  const deeper = new Map<B, number>();
  beside.forEach(({ b, wall }, i) => {
    const low = Math.min(...alongWall(wall).filter((h, k) => h < b.base && h < before[i][k] - 0.02));
    if (low < Infinity) deeper.set(b, Math.floor((low - 0.2) * 10) / 10);
  });
  // The points on chunk edges where the ground hardly moved keep their measured height, which the mesh leaves out.
  pairs.forEach(([a, b], n) => {
    if (Math.abs(heights[a] - route.heights[a]) + Math.abs(heights[b] - route.heights[b]) < 0.25) heights[n] = route.heights[n];
  });
  return { heights, streets, crossings, deeper };

  function fit(all: typeof spots): void {
    // The river bed stays as it is.
    const reach = route.quay ? 1 : 0;
    const still = (n: number) => {
      const [c, r] = [n % width, Math.floor(n / width)];
      for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) if (route.wet(c + i, r + j)) return true;
      return false;
    };
    // Beside a river no embankment pushes the shore into the water.
    const shore = (n: number) => {
      const [c, r] = [n % width, Math.floor(n / width)];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (route.wet(c + i, r + j)) return true;
      return false;
    };
    // A point may move towards the roads near it, but hardly beyond them.
    const lowest = heights.slice();
    const highest = heights.slice();
    const parts = all.map(({ x, z, low, high, house, model }) => {
      locate(x, z);
      const own = new Map<number, number>();
      for (let k = 0; k < 3; k++) for (const n of pairs.get(node[k]) ?? [node[k]]) own.set(n, (own.get(n) ?? 0) + share[k] / (pairs.has(node[k]) ? 2 : 1));
      const list = [...own].map(([n, w]) => ({ n, w, free: !still(n) }));
      if (!house) for (const { n } of list) {
        if (high < Infinity) lowest[n] = Math.min(lowest[n], high - BEYOND);
        if (high < Infinity && low > -Infinity) highest[n] = shore(n) ? highest[n] : Math.max(highest[n], high + BEYOND);
      }
      return { low, high, model, list, sum: list.reduce((m, p) => m + (p.free ? p.w * p.w : 0), 0) };
    });
    // Where two roads need the same spot at different heights, the lower one comes last: nothing may cover a road.
    for (let round = 0; round < ROUNDS; round++) {
      let most = 0;
      for (const fill of round < ROUNDS - LAST_CUTS ? [true, false] : [false]) {
        for (const { low, high, model, list, sum } of parts) {
          if (sum < 0.05) continue;
          const y = list.reduce((m, p) => m + heights[p.n] * p.w, 0);
          const off = (fill || model) && y < low ? low - y : fill ? 0 : Math.min(0, high - y);
          if (off === 0) continue;
          most = Math.max(most, Math.abs(off));
          for (const { n, w, free } of list) if (free) heights[n] = Math.min(highest[n], Math.max(lowest[n], heights[n] + (off * w) / sum));
        }
      }
      if (most < 0.02) break;
    }
  }
}

/** Grid points of the terrain under the triangles of the water surface. */
export function waterCells({ width, height, cellSize, minX, minZ }: RouteMeta['terrain'], water: ArrayBuffer, vertices: number): (column: number, row: number) => boolean {
  const wet = new Uint8Array(width * height);
  const at = new Float32Array(water, 0, vertices * 3);
  const index = new Uint32Array(water, vertices * 12);
  for (let i = 0; i < index.length; i += 3) {
    const [ax, az, bx, bz, cx, cz] = [0, 1, 2].flatMap((k) => [(at[index[i + k] * 3] - minX) / cellSize, (at[index[i + k] * 3 + 2] - minZ) / cellSize]);
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    for (let r = Math.max(0, Math.ceil(Math.min(az, bz, cz))); r <= Math.min(height - 1, Math.max(az, bz, cz)); r++) {
      for (let c = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); c <= Math.min(width - 1, Math.max(ax, bx, cx)); c++) {
        const u = ((bx - ax) * (r - az) - (bz - az) * (c - ax)) / area;
        const v = ((c - ax) * (cz - az) - (r - az) * (cx - ax)) / area;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) wet[r * width + c] = 1;
      }
    }
  }
  return (c, r) => c >= 0 && r >= 0 && c < width && r < height && wet[r * width + c] === 1;
}
