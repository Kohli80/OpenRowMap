import type { BuildingPart } from '../route/routeFormat';

// Building parts from the map overlap and stand on each other. What is hidden inside a neighbour is left out, so that
// two faces never lie in nearly the same plane; what hangs over open space gets an underside, and small gaps
// below what would hang free are closed.

/** Points this close to an outline count as on it, metres. */
const ON = 0.03;
/** A wall that runs into a neighbour is drawn this far into it, so that no slit is left at the corner, metres. */
const INTO = 0.1;
const CELL = 24;
/** Walls on the ground start 1.5 m below it; a part that starts higher above the lowest around it is raised. */
const RAISED = 1.6;
/** A larger part that nothing holds is reached by those below it over gaps up to this, metres. */
const REACH = 0.32;

export interface Hidden {
  /** How much higher the part has to be to carry the one above it. */
  lift: number;
  /** The same part is there twice, or it lies inside another one. */
  twice: boolean;
  /** The top lies in or right on another part. */
  top: boolean;
  /** Whether one can look at it from below. */
  underside: boolean;
  /** Per ring and edge: stretches of the wall by their share of its length, and up to which height they are inside other parts. */
  walls: Array<Array<Array<{ to: number; start: number }>>>;
}

interface Known {
  index: number;
  part: BuildingPart;
  /** Up to here the part is solid. */
  eave: number;
  box: [number, number, number, number];
}

const eaveOf = (p: BuildingPart): number => (p.roof === 'flat' ? p.top : Math.max(p.bottom, p.top - p.roofHeight));

/** Where a point lies to the outline of a part: 1 inside, 0 on it, -1 outside. */
function where(p: BuildingPart, x: number, z: number): number {
  let inside = false;
  for (const r of p.rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [ax, az, bx, bz] = [r[i], r[i + 1], r[j], r[j + 1]];
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.abs(x - ax - t * dx) < ON && Math.abs(z - az - t * dz) < ON) return 0;
      if (az > z !== bz > z && x < (dx * (z - az)) / dz + ax) inside = !inside;
    }
  }
  return inside ? 1 : -1;
}

/** Looks up what is hidden of a part; `parts` are those drawn with their own outline. */
export function hiddenIn(parts: readonly BuildingPart[]): (p: BuildingPart) => Hidden {
  const cells = new Map<string, Known[]>();
  const known = new Map<BuildingPart, Known>();
  const eachCell = (box: Known['box'], visit: (key: string) => void) => {
    for (let i = Math.floor(box[0] / CELL); i <= Math.floor(box[2] / CELL); i++) for (let j = Math.floor(box[1] / CELL); j <= Math.floor(box[3] / CELL); j++) visit(`${i}_${j}`);
  };
  parts.forEach((part, index) => {
    const box: Known['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    const r = part.rings[0];
    for (let i = 0; i < r.length; i += 2) {
      box[0] = Math.min(box[0], r[i] - ON);
      box[1] = Math.min(box[1], r[i + 1] - ON);
      box[2] = Math.max(box[2], r[i] + ON);
      box[3] = Math.max(box[3], r[i + 1] + ON);
    }
    const k: Known = { index, part, eave: eaveOf(part), box };
    known.set(part, k);
    eachCell(box, (key) => (cells.get(key) ?? cells.set(key, []).get(key)!).push(k));
  });
  const nextTo = (me: Known): Known[] => {
    const around = new Set<Known>();
    eachCell(me.box, (key) => cells.get(key)!.forEach((k) => around.add(k)));
    around.delete(me);
    return [...around].filter((k) => k.box[0] < me.box[2] && k.box[2] > me.box[0] && k.box[1] < me.box[3] && k.box[3] > me.box[1]);
  };
  const corners = (p: BuildingPart) => p.rings.flatMap((r) => Array.from({ length: r.length / 2 }, (_, i): [number, number, number, number] => [r[i * 2], r[i * 2 + 1], r[(i * 2 + 2) % r.length], r[(i * 2 + 3) % r.length]]));
  const inside = new Map<Known, boolean>();
  /** Whether a part lies wholly inside another one; of two that fill the same space the first one stays. */
  const swallowed = (me: Known): boolean => {
    let is = inside.get(me);
    if (is === undefined) {
      const p = me.part;
      const edges = corners(p);
      is = nextTo(me).some((k) => {
        if (k.part.bottom > p.bottom + 0.01 || k.eave < p.top - 0.01) return false;
        if (k.index > me.index && k.part.bottom >= p.bottom - 0.01 && me.eave >= k.part.top - 0.01) return false;
        return edges.every(([ax, az, bx, bz]) => {
          if (where(k.part, ax, az) < 0) return false;
          const l = Math.hypot(bx - ax, bz - az) || 1;
          const [nx, nz] = [(-(bz - az) / l) * 0.1, ((bx - ax) / l) * 0.1];
          return [0.1, 0.5, 0.9].every((t) => {
            const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
            const s = where(p, x + nx, z + nz) > 0 ? 1 : -1;
            return where(k.part, x + s * nx, z + s * nz) >= 0;
          });
        });
      });
      inside.set(me, is);
    }
    return is;
  };
  const size = ({ box }: Known) => (box[2] - box[0]) * (box[3] - box[1]);
  const over = (a: Known, b: Known): boolean => {
    const r = a.part.rings[0];
    for (let i = 0; i < r.length; i += 2) if (where(b.part, r[i], r[i + 1]) >= 0) return true;
    return false;
  };
  /** Whether a part rests on another one. */
  const held = (k: Known): boolean => {
    let found = false;
    eachCell(k.box, (key) => cells.get(key)!.forEach((o) => {
      if (!found && o !== k && o.part.bottom < k.part.bottom - 0.01 && o.eave >= k.part.bottom - 0.05) found = over(o, k) || over(k, o);
    }));
    return found;
  };
  const lift = (me: Known, near: Known[]): number => {
    const above = near.find((k) => k.part.bottom > me.eave + 0.05 && k.part.bottom < me.eave + REACH && k.part.top - k.part.bottom > 0.3 && size(k) > size(me) && where(k.part, (me.box[0] + me.box[2]) / 2, (me.box[1] + me.box[3]) / 2) > 0 && !held(k));
    return above ? above.part.bottom - me.eave : 0;
  };
  return (p) => {
    const me = known.get(p)!;
    const around = new Set<Known>();
    eachCell(me.box, (key) => cells.get(key)!.forEach((k) => around.add(k)));
    around.delete(me);
    if (swallowed(me)) return { lift: 0, twice: true, top: true, underside: false, walls: [] };
    const near = [...around].filter((k) => !swallowed(k) && k.box[0] < me.box[2] && k.box[2] > me.box[0] && k.box[1] < me.box[3] && k.box[3] > me.box[1]);
    const same = (k: Known) => k.part.top === p.top && k.part.bottom === p.bottom && k.part.wallColor === p.wallColor && k.part.roof === p.roof && k.part.rings.length === p.rings.length && k.part.rings.every((r, i) => r.length === p.rings[i].length && r.every((v, n) => Math.abs(v - p.rings[i][n]) < 0.01));
    if (near.some((k) => k.index < me.index && same(k))) return { lift: 0, twice: true, top: true, underside: false, walls: [] };
    const edges = p.rings.map((r) => Array.from({ length: r.length / 2 }, (_, i): [number, number, number, number] => [r[i * 2], r[i * 2 + 1], r[(i * 2 + 2) % r.length], r[(i * 2 + 3) % r.length]]));
    /** Points 0.1 m left and right of an edge, at a share of its length. */
    const beside = ([ax, az, bx, bz]: [number, number, number, number], t = 0.5): Array<[number, number]> => {
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const [mx, mz, nx, nz] = [ax + (bx - ax) * t, az + (bz - az) * t, (-(bz - az) / l) * 0.1, ((bx - ax) / l) * 0.1];
      return [[mx + nx, mz + nz], [mx - nx, mz - nz]];
    };
    // Just inside the outline: on it, a yard of a neighbour would count as the neighbour.
    const inner = edges.flat().flatMap((e) => [0.1, 0.5, 0.9].map((t) => {
      const [a, b] = beside(e, t);
      return where(p, ...a) > 0 ? a : b;
    }));
    const within = (k: Known) => edges.flat().every(([x, z]) => where(k.part, x, z) >= 0) && inner.every((q) => where(k.part, ...q) >= 0);
    const holds = (k: Known) => Array.from({ length: k.part.rings[0].length / 2 }, (_, i) => where(p, k.part.rings[0][i * 2], k.part.rings[0][i * 2 + 1])).every((w) => w >= 0);
    // Of two equal tops the first one stays.
    const top = p.roof === 'flat' && near.some((k) => k.part.bottom <= me.eave + 0.01 && k.eave >= me.eave - 0.01 && within(k) && !(k.index > me.index && k.eave < me.eave + 0.01 && holds(k)));
    const raised = [...around].some((k) => k.part.bottom < p.bottom - RAISED);
    const below = near.filter((k) => k.part.bottom < p.bottom - 0.01 && k.eave >= p.bottom - 0.05);
    const underside = raised && inner.some((q) => !below.some((k) => where(k.part, ...q) >= 0));
    // Posts are drawn whole: there is hardly anything to save, and slits as wide as a hand would show.
    const post = me.box[2] - me.box[0] < 0.6 && me.box[3] - me.box[1] < 0.6;
    const deep = post ? [] : near.filter((k) => k.part.bottom <= p.bottom + 0.01 && k.eave > p.bottom + 0.05);
    /** Up to which height a stretch of wall is hidden, and at which of its ends it only just runs into the neighbour. */
    const startOf = (ax: number, az: number, bx: number, bz: number): { up: number; ends: [boolean, boolean] } => {
      let up = p.bottom;
      let ends: [boolean, boolean] = [false, false];
      for (const k of deep) {
        if (k.eave <= up) continue;
        const [first, second] = [where(k.part, ax, az), where(k.part, bx, bz)];
        if (first < 0 || second < 0) continue;
        const middle = where(k.part, (ax + bx) / 2, (az + bz) / 2);
        if (middle < 0) continue;
        // On a shared outline: hidden with the neighbour on the other side, else only one of the two stays.
        if (middle === 0) {
          const [left, right] = beside([ax, az, bx, bz]);
          const out = where(p, ...left) > 0 ? right : left;
          if (where(k.part, ...out) <= 0 && k.index > me.index) continue;
        }
        up = k.eave;
        ends = middle > 0 ? [first === 0, second === 0] : [false, false];
      }
      return { up, ends };
    };
    const walls = edges.map((ring) => ring.map(([ax, az, bx, bz]) => {
      const [dx, dz] = [bx - ax, bz - az];
      const l = Math.hypot(dx, dz);
      // Split where a neighbour's corner lies on the wall.
      const cuts = [0, 1];
      for (const k of l > 0.4 ? deep : []) for (const r of k.part.rings) for (let i = 0; i < r.length; i += 2) {
        const [x, z] = [r[i] - ax, r[i + 1] - az];
        const t = (x * dx + z * dz) / (l * l);
        if (Math.abs(x * dz - z * dx) < ON * l && t * l > 0.2 && (1 - t) * l > 0.2 && !cuts.some((c) => Math.abs(c - t) * l < 0.1)) cuts.push(t);
      }
      cuts.sort((a, b) => a - b);
      const pieces: Array<{ to: number; start: number }> = [];
      for (let i = 1; i < cuts.length; i++) {
        const { up: start, ends } = startOf(ax + dx * cuts[i - 1], az + dz * cuts[i - 1], ax + dx * cuts[i], az + dz * cuts[i]);
        const into = INTO / l;
        const add = (to: number, from: number) => {
          const last = pieces[pieces.length - 1];
          if (last && last.start === from) last.to = to;
          else pieces.push({ to, start: from });
        };
        // Nothing to save at narrow pieces.
        if ((ends[0] || ends[1]) && (cuts[i] - cuts[i - 1]) * l < 5 * INTO) {
          add(cuts[i], p.bottom);
          continue;
        }
        if (ends[0]) add(cuts[i - 1] + into, p.bottom);
        add(ends[1] ? cuts[i] - into : cuts[i], start);
        if (ends[1]) add(cuts[i], p.bottom);
      }
      return pieces;
    }));
    return { lift: p.roof === 'flat' ? lift(me, near) : 0, twice: false, top, underside, walls };
  };
}
