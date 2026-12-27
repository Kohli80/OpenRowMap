import * as THREE from 'three';
import { Mesher, type Vec3 } from './mesher';

// Cars, vans, buses and lorries as seen from close by (add-detailed-vehicles). Fronts at +z, so the right-hand side is
// -x; wheels stand on y = 0; white parts take the colour of the single vehicle. Further away bridgeTraffic.ts draws
// its simple models instead.

const C = (hex: number) => new THREE.Color(hex);
const BODY = C(0xffffff);
const GLASS = C(0x1a2229);
const TYRE = C(0x18191a);
const RIM = C(0xa4a9ad);
const TRIM = C(0x1f2224);
const SEAM = C(0x4a4d50);
const LAMP = C(0xf5f3e6);
const REAR = C(0xa01515);
const AMBER = C(0xe08a1e);
const PLATE = C(0xe9e9e4);

type Point = [z: number, y: number];
/** Half the width of a body at a place along it and a height; linear between the lines `zs` and `ys`. */
interface Width {
  at(z: number, y: number): number;
  zs: number[];
  ys: number[];
}

/** How far painted parts stand off the body: less would flicker at 190 m, more shows from behind. */
const PAINT = 0.005;
/** Longer edges of painted parts are closed to the body, metres: at the top, and upright. */
const [RIM_TOP, RIM_SIDE] = [0.4, 0.8];

const ramp = (a: number, b: number, v: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));

/** Value at x of a line through points in order of x, level beyond both ends. */
function through(points: Point[], x: number): number {
  const i = points.findIndex((p) => p[0] > x);
  if (i <= 0) return points[i < 0 ? points.length - 1 : 0][1];
  const [[x0, v0], [x1, v1]] = [points[i - 1], points[i]];
  return v0 + ((v1 - v0) * (x - x0)) / (x1 - x0);
}

/** Width of a body `half` wide between its rounded ends, tucked in at the sill and leaning in above `crease`. */
function widthOf(half: number, front: number, back: number, round: number, corner: number, crease: number, lean: number): Width {
  const bend = [1, 0.6, 0];
  const line: Point[] = [...bend.map((t): Point => [-back + round * (1 - t), corner * t * t]), ...[...bend].reverse().map((t): Point => [front - round * (1 - t), corner * t * t])];
  return { at: (z, y) => half - through(line, z) - 0.12 * Math.max(0, 0.45 - y) - lean * Math.max(0, y - crease), zs: line.map((p) => p[0]), ys: [0.45, crease] };
}

/** The part of an outline where z (axis 0) or y (1) lies between two values. */
function between(outline: Point[], axis: 0 | 1, lo: number, hi: number): Point[] {
  let points = outline;
  for (const [limit, sign] of [[lo, 1], [hi, -1]]) {
    const out: Point[] = [];
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const [da, db] = [(a[axis] - limit) * sign, (b[axis] - limit) * sign];
      if (da >= -1e-9) out.push(a);
      if ((da > 1e-9 && db < -1e-9) || (da < -1e-9 && db > 1e-9)) out.push(crossing(a, b, axis, limit));
    });
    points = out;
  }
  return points;
}

/** Where a stretch meets a line; the same from both sides. */
function crossing(a: Point, b: Point, axis: 0 | 1, limit: number): Point {
  if (a[axis] > b[axis]) return crossing(b, a, axis, limit);
  const t = (limit - a[axis]) / (b[axis] - a[axis]);
  const other = a[1 - axis] + (b[1 - axis] - a[1 - axis]) * t;
  return axis === 0 ? [limit, other] : [other, limit];
}

/** The same line with points where it crosses the lines of a width, so the parts of a body meet without a gap. */
function crossed(line: Point[], { zs, ys }: Pick<Width, 'zs' | 'ys'>): Point[] {
  return line.flatMap((a, i) => {
    const b = line[i + 1];
    if (!b) return [a];
    const at = ([[0, zs], [1, ys]] as const).flatMap(([axis, limits]) => limits.filter((v) => (a[axis] - v) * (b[axis] - v) < -1e-9).map((v) => crossing(a, b, axis, v)));
    const from = (p: Point) => Math.hypot(p[0] - a[0], p[1] - a[1]);
    return [a, ...at.sort((p, q) => from(p) - from(q))];
  });
}

class Body {
  readonly m = new Mesher();
  /** `profile`: outline over the top from the back to the front. */
  constructor(public width: Width, readonly profile: Point[]) {}

  box(z: number, length: number, width: number, y0: number, y1: number, color: THREE.Color, x = 0): void {
    this.m.box(x, z, 0, 1, length, width, y0, y1, color);
  }

  /** Both sides within an outline, `out` metres proud of the body; split where the body bends. */
  flank(outline: Point[], color: THREE.Color, out = 0, sides = [-1, 1]): void {
    const { at: width, zs, ys } = this.width;
    const spans = (lines: number[]) => {
      const all = [-Infinity, ...[...new Set(lines)].sort((a, b) => a - b), Infinity];
      return all.slice(1).map((hi, i) => [all[i], hi]);
    };
    for (const [z0, z1] of spans(zs)) for (const [y0, y1] of spans(ys)) {
      const cell = between(between(outline, 0, z0, z1), 1, y0, y1);
      const pts = cell.filter((p, i) => Math.hypot(p[0] - cell[(i + 1) % cell.length][0], p[1] - cell[(i + 1) % cell.length][1]) > 1e-6);
      if (pts.length < 3) continue;
      const normals = pts.map(([z, y]) => new THREE.Vector3(1, (width(z, y - 0.03) - width(z, y + 0.03)) / 0.06, (width(z - 0.05, y) - width(z + 0.05, y)) / 0.1).normalize());
      for (const t of THREE.ShapeUtils.triangulateShape(pts.map(([z, y]) => new THREE.Vector2(z, y)), [])) {
        const area = (pts[t[1]][0] - pts[t[0]][0]) * (pts[t[2]][1] - pts[t[0]][1]) - (pts[t[2]][0] - pts[t[0]][0]) * (pts[t[1]][1] - pts[t[0]][1]);
        if (Math.abs(area) < 1e-7) continue;
        for (const s of sides) this.m.face(t.map((i): Vec3 => [s * (width(...pts[i]) + out), pts[i][1], pts[i][0]]), [s, 0, 0], color, t.map((i): Vec3 => [s * normals[i].x, normals[i].y, normals[i].z]));
      }
    }
  }

  /** Skin across the body along a line from the back over the top to the front; bends up to 50° look round. */
  skin(outline: Point[], color: THREE.Color, inset = 0, out = 0): void {
    const line = crossed(outline, this.width);
    const normal = (i: number): Point => {
      const [a, b] = [line[i], line[i + 1]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    };
    const soft = (i: number, j: number): Vec3 => {
      const n = normal(i);
      if (j < 0 || j > line.length - 2) return [0, n[1], n[0]];
      const o = normal(j);
      return n[0] * o[0] + n[1] * o[1] < 0.64 ? [0, n[1], n[0]] : new THREE.Vector3(0, n[1] + o[1], n[0] + o[0]).normalize().toArray();
    };
    for (let i = 0; i + 1 < line.length; i++) {
      const [[z0, y0], [z1, y1]] = [line[i], line[i + 1]];
      const n = normal(i);
      const [w0, w1] = [this.width.at(z0, y0) - inset, this.width.at(z1, y1) - inset];
      const [dz, dy] = [n[0] * out, n[1] * out];
      const [na, nb] = [soft(i, i - 1), soft(i, i + 1)];
      this.m.face([[-w0, y0 + dy, z0 + dz], [w0, y0 + dy, z0 + dz], [w1, y1 + dy, z1 + dz], [-w1, y1 + dy, z1 + dz]], [0, n[1], n[0]], color, [na, na, nb, nb]);
    }
  }

  /** Sides, skin and the floor in front of the first and behind the last wheel; `y`: height of the sill. */
  shell(y: number, wheels: number[], r: number): void {
    const [back, front] = [this.profile[0], this.profile[this.profile.length - 1]];
    const sill = this.sill(back, front, y, wheels, r);
    this.flank([...sill, ...[...this.profile].reverse()], BODY);
    this.skin(this.profile, BODY);
    this.skin([sill[1], back], TRIM);
    this.skin([front, sill[sill.length - 2]], TRIM);
  }

  /** The profile on the front (dir 1) or back (-1), upwards. */
  half(dir: number): Point[] {
    const crown = this.profile.reduce((top, p, i) => (p[1] > this.profile[top][1] ? i : top), 0);
    return dir > 0 ? this.profile.slice(crown).reverse() : this.profile.slice(0, crown + 1);
  }

  /** Heights from y0 to y1 with those where the front or back bends. */
  bends(dir: number, y0: number, y1: number): number[] {
    const { ys } = this.width;
    return [y0, ...new Set([...this.half(dir).map((p) => p[1]), ...ys].filter((y) => y > y0 + 1e-3 && y < y1 - 1e-3).sort((a, b) => a - b)), y1];
  }

  /** Painted on the front (dir 1) or back (-1), following its bends; the sides stand at x0 and x1, which may change with the height. */
  end(dir: number, x0: number | ((y: number) => number), x1: number | ((y: number) => number), y0: number, y1: number, color: THREE.Color, out = PAINT): void {
    const line = this.half(dir);
    const x = (side: typeof x0, y: number) => (typeof side === 'number' ? side : side(y));
    const at = this.bends(dir, y0, y1);
    for (let i = 0; i + 1 < at.length; i++) {
      const [a, b] = [at[i], at[i + 1]];
      const [za, zb] = [along(line, a) + dir * out, along(line, b) + dir * out];
      this.m.face([[x(x0, a), a, za], [x(x1, a), a, za], [x(x1, b), b, zb], [x(x0, b), b, zb]], [0, 0, dir], color);
      if (y1 - y0 > RIM_SIDE && out <= PAINT) for (const [side, s] of [[x0, -1], [x1, 1]] as const) this.m.face([[x(side, a), a, za], [x(side, a), a, za - dir * out], [x(side, b), b, zb - dir * out], [x(side, b), b, zb]], [s * Math.sign(x(x1, a) - x(x0, a)), 0, 0], color);
    }
    const z = along(line, y1);
    if (Math.abs(x(x1, y1) - x(x0, y1)) > RIM_TOP) this.m.face([[x(x0, y1), y1, z], [x(x1, y1), y1, z], [x(x1, y1), y1, z + dir * out], [x(x0, y1), y1, z + dir * out]], [0, 1, 0], color);
  }

  /** Rectangle on both sides (or one). */
  patch(z0: number, z1: number, y0: number, y1: number, color: THREE.Color, out = PAINT, sides = [-1, 1]): void {
    this.flank([[z0, y0], [z1, y0], [z1, y1], [z0, y1]], color, out, sides);
    const edges: Array<[Point[], Vec3]> = [];
    if (z1 - z0 > RIM_TOP && y1 - y0 > 0.1) edges.push([[[z0, y1], [z1, y1]], [0, 1, 0]]);
    if (y1 - y0 > RIM_SIDE && out <= PAINT) edges.push([[[z0, y0], [z0, y1]], [0, 0, -1]], [[[z1, y0], [z1, y1]], [0, 0, 1]]);
    for (const [edge, facing] of edges) {
      const line = crossed(edge, this.width);
      for (let i = 0; i + 1 < line.length; i++) for (const s of sides) {
        const at = (p: Point, o: number): Vec3 => [s * (this.width.at(...p) + o), p[1], p[0]];
        this.m.face([at(line[i], 0), at(line[i + 1], 0), at(line[i + 1], out), at(line[i], out)], facing, color);
      }
    }
  }

  /** Upright rectangle facing forwards (dir 1) or backwards (-1). */
  plate(z: number, dir: number, x0: number, x1: number, y0: number, y1: number, color: THREE.Color): void {
    this.m.face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, dir], color);
  }

  /** Bottom edge of the sides from back to front, with an arch over every wheel, lined in black. */
  sill(back: Point, front: Point, y: number, wheels: number[], r: number): Point[] {
    const line: Point[] = [back];
    for (const z of [...wheels].sort((a, b) => a - b)) {
      const a0 = Math.asin(Math.min(0.9, (y - r) / (r * 1.16)));
      const arc = crossed(Array.from({ length: 9 }, (_, i): Point => {
        const a = Math.PI - a0 - ((Math.PI - 2 * a0) * i) / 8;
        return [z + r * 1.16 * Math.cos(a), r + r * 1.16 * Math.sin(a)];
      }), this.width);
      for (let i = 0; i + 1 < arc.length; i++) for (const s of [-1, 1]) {
        const [[z0, y0], [z1, y1]] = [arc[i], arc[i + 1]];
        const [x0, x1] = [this.width.at(z0, y0), this.width.at(z1, y1)];
        this.m.face([[s * x0, y0, z0], [s * x1, y1, z1], [s * (x1 - 0.3), y1, z1], [s * (x0 - 0.3), y0, z0]], [0, r - (y0 + y1) / 2, z - (z0 + z1) / 2], TRIM);
      }
      line.push(...arc);
    }
    line.push(front);
    return line;
  }

  /** Wheels on both sides: tyre with its tread, rim with `spokes`. */
  wheels(at: number[], x: number, r: number, spokes: number, wide = 0.2, rim = RIM): void {
    const n = 14;
    for (const z of at) for (const s of [-1, 1]) {
      const p = (a: number, q: number, dx: number): Vec3 => [s * (x + dx), r + q * Math.sin(a), z + q * Math.cos(a)];
      const step = (2 * Math.PI) / n;
      for (let i = 0; i < n; i++) {
        const [a, b] = [i * step, (i + 1) * step];
        this.m.face([p(a, r * 0.66, 0), p(b, r * 0.66, 0), p(b, r, -0.015), p(a, r, -0.015)], [s, 0, 0], TYRE);
        this.m.face([p(a, r, -0.015), p(b, r, -0.015), p(b, r, -wide), p(a, r, -wide)], [0, Math.sin(a + step / 2), Math.cos(a + step / 2)], TYRE);
      }
      this.m.face(Array.from({ length: n }, (_, i) => p(i * step, r * 0.66, 0)), [s, 0, 0], rim);
      this.m.face(Array.from({ length: n }, (_, i) => p(i * step, r, -wide)), [-s, 0, 0], TYRE);
      for (let k = 0; k < spokes; k++) {
        const [a, w] = [((k + 0.5) / spokes) * 2 * Math.PI, (Math.PI / spokes) * 0.62];
        this.m.face([p(a, r * 0.2, PAINT), p(a - w, r * 0.56, PAINT), p(a + w, r * 0.56, PAINT)], [s, 0, 0], TRIM);
      }
    }
  }

  /** Wing mirrors on short arms. */
  mirrors(z: number, y: number, x: number, w: number, h: number, color: THREE.Color): void {
    for (const s of [-1, 1]) {
      this.m.beam([s * (x - 0.08), y, z], [s * (x + 0.06), y + h * 0.3, z], 0.04, TRIM, false);
      this.box(z, 0.1, w, y, y + h, color, s * (x + w / 2));
      this.plate(z - 0.055, -1, s * (x + 0.02), s * (x + w - 0.02), y + 0.02, y + h - 0.02, C(0x8fa0ac));
    }
  }
}

interface CarShape {
  /** Outline over the top from the rear bumper to the front one, without the cabin. */
  profile: Point[];
  /** Cabin: from the foot of the rear window over the roof to the foot of the windscreen. */
  cabin: Point[];
  axles: [number, number];
  wheel: number;
  /** Pillars between the side windows. */
  pillars: number[];
  doors: number[];
  crease: number;
  lean: number;
}

const CARS: Record<'saloon' | 'hatchback' | 'suv' | 'cab', CarShape> = {
  saloon: {
    profile: [[-2.1, 0.22], [-2.2, 0.42], [-2.19, 0.7], [-2.13, 0.9], [-2, 0.97], [-1.5, 1], [0.95, 0.96], [1.5, 0.89], [1.92, 0.79], [2.11, 0.69], [2.19, 0.54], [2.18, 0.36], [2.08, 0.2]],
    cabin: [[-1.75, 0.98], [-1.02, 1.38], [-0.7, 1.445], [-0.2, 1.46], [0.15, 1.43], [0.34, 1.38], [1.1, 0.94]],
    axles: [-1.36, 1.36], wheel: 0.32, pillars: [-0.36], doors: [0.86, -0.36, -1.22], crease: 0.74, lean: 0.36,
  },
  hatchback: {
    profile: [[-1.95, 0.24], [-2.04, 0.44], [-2.03, 0.75], [-1.96, 0.98], [-1.8, 1], [0.95, 0.98], [1.45, 0.92], [1.82, 0.81], [1.98, 0.7], [2.05, 0.54], [2.04, 0.36], [1.94, 0.2]],
    cabin: [[-1.94, 0.99], [-1.62, 1.4], [-1.3, 1.48], [-0.4, 1.52], [0.1, 1.49], [0.3, 1.43], [1.08, 0.96]],
    axles: [-1.28, 1.28], wheel: 0.32, pillars: [-0.38, -1.18], doors: [0.84, -0.38, -1.18], crease: 0.76, lean: 0.34,
  },
  suv: {
    profile: [[-2.1, 0.32], [-2.2, 0.5], [-2.19, 0.86], [-2.12, 1.1], [-1.95, 1.12], [0.95, 1.1], [1.5, 1.06], [1.95, 0.97], [2.13, 0.84], [2.2, 0.62], [2.18, 0.42], [2.08, 0.28]],
    cabin: [[-2.1, 1.11], [-1.86, 1.52], [-1.6, 1.62], [-0.5, 1.67], [0.1, 1.64], [0.3, 1.58], [1.05, 1.08]],
    axles: [-1.34, 1.36], wheel: 0.37, pillars: [-0.36, -1.24], doors: [0.86, -0.36, -1.24], crease: 0.86, lean: 0.3,
  },
  // The black cab of London: tall, with an upright cabin and a lit sign.
  cab: {
    profile: [[-2.12, 0.26], [-2.22, 0.45], [-2.2, 0.8], [-2.1, 1.02], [-1.95, 1.05], [0.9, 1.05], [1.5, 1.02], [1.95, 0.94], [2.13, 0.8], [2.2, 0.6], [2.19, 0.4], [2.1, 0.24]],
    cabin: [[-2.02, 1.04], [-1.78, 1.55], [-1.5, 1.7], [-0.4, 1.76], [0.2, 1.73], [0.42, 1.66], [0.98, 1.04]],
    axles: [-1.4, 1.42], wheel: 0.34, pillars: [-0.2, -1.32], doors: [0.86, -0.2, -1.32], crease: 0.82, lean: 0.24,
  },
};

/** z of a line that rises or falls steadily, at a height. */
function along(line: Point[], y: number): number {
  for (let i = 0; i + 1 < line.length; i++) {
    const [[z0, y0], [z1, y1]] = [line[i], line[i + 1]];
    if (y >= Math.min(y0, y1) && y <= Math.max(y0, y1) && y0 !== y1) return z0 + ((z1 - z0) * (y - y0)) / (y1 - y0);
  }
  return line[y > line[0][1] ? line.length - 1 : 0][0];
}

function car(shape: CarShape, city: boolean, cab: boolean): Mesher {
  const { cabin, axles, wheel, crease } = shape;
  const back = Math.max(...shape.profile.map((p) => -p[0]));
  const front = Math.max(...shape.profile.map((p) => p[0]));
  const outer = widthOf(0.9, front, back, 0.55, 0.2, crease, shape.lean);
  const profile = crossed(shape.profile, outer);
  const b = new Body(outer, profile);
  b.shell(0.24, axles, wheel);
  b.box(0, back + front - 0.6, 1.2, 0.18, crease - 0.1, TRIM);
  b.patch(axles[0] + wheel * 1.2, axles[1] - wheel * 1.2, 0.24, 0.29, TRIM, PAINT / 2);
  // Cabin: painted frame and roof, panes on them. Behind the last pillar it draws in evenly.
  const last = Math.min(...shape.pillars);
  b.width = { at: (z, y) => 0.9 - 0.2 * ramp(last, -back, z) - shape.lean * Math.max(0, y - crease), zs: [last], ys: [crease] };
  const [base, top] = [Math.max(cabin[0][1], cabin[cabin.length - 1][1]) + 0.035, Math.max(...cabin.map((p) => p[1]))];
  // A little further in than the body, whose sides go on in the same plane.
  const INSET = 0.002;
  b.flank(cabin, BODY, -INSET);
  b.skin(cabin, BODY, INSET);
  const crown = cabin.length - 3;
  for (const part of [cabin.slice(0, 2), cabin.slice(crown + 1)]) {
    const inner = (t: number): Point => [part[0][0] + (part[1][0] - part[0][0]) * t, part[0][1] + (part[1][1] - part[0][1]) * t];
    b.skin([inner(0.07), inner(0.95)], GLASS, 0.075, 0.3 * PAINT);
  }
  const y1 = top - 0.1;
  const [rearLine, frontLine] = [cabin.slice(0, 3), cabin.slice(crown)];
  const edges = [null, ...[...shape.pillars].sort((p, q) => p - q), null];
  for (let i = 0; i + 1 < edges.length; i++) {
    const lo = (y: number) => edges[i] === null ? along(rearLine, y) + 0.12 : edges[i]! + 0.035;
    const hi = (y: number) => edges[i + 1] === null ? along(frontLine, y) - 0.1 : edges[i + 1]! - 0.035;
    if (hi(y1) - lo(y1) < 0.05) b.flank([[lo(base), base], [hi(base), base], [(lo(y1) + hi(y1)) / 2, y1]], GLASS, 0.6 * PAINT - INSET);
    else b.flank([[lo(base), base], [hi(base), base], [hi(y1), y1], [lo(y1), y1]], GLASS, 0.6 * PAINT - INSET);
  }
  b.width = outer;
  // Gaps around the doors, handles.
  for (const z of shape.doors) b.patch(z - 0.008, z + 0.008, Math.abs(z - axles[0]) < wheel * 1.2 ? wheel * 2.25 : 0.3, base - 0.04, SEAM, PAINT / 2);
  for (const z of shape.doors.slice(1)) b.patch(z + 0.07, z + 0.24, crease + 0.02, crease + 0.055, SEAM, PAINT / 2);
  b.mirrors(0.72, base - 0.02, 0.86, 0.17, 0.13, BODY);
  // Lamps wrap around the corners; grille, bumpers and plates.
  for (const [dir, color, y0, h, deep] of [[1, LAMP, crease - 0.17, 0.12, 0.3], [-1, REAR, crease - 0.06, 0.15, 0.3]] as const) {
    const line = b.half(dir);
    const edge = b.bends(dir, y0, y0 + h).map((y): Point => [along(line, y) + dir * PAINT, y]);
    const outside = (y: number) => outer.at(along(line, y), y) + PAINT;
    const inside = (y: number) => outside(y) - deep - (0.04 * (y - y0)) / h;
    for (const s of [-1, 1]) b.end(dir, (y) => s * inside(y), (y) => s * outside(y), y0, y0 + h, color);
    b.flank([...edge, [edge[edge.length - 1][0] - dir * 0.24, y0 + h], [edge[0][0] - dir * 0.14, y0]], color, PAINT);
  }
  const low = shape.profile[shape.profile.length - 2][1];
  const heel = shape.profile[1][1];
  b.end(1, -0.42, 0.42, low + 0.06, crease - 0.18, TRIM);
  b.end(1, -0.55, 0.55, low - 0.1, low, TRIM);
  b.end(1, -0.26, 0.26, low + 0.06, low + 0.17, PLATE, 2 * PAINT);
  b.end(-1, -0.6, 0.6, heel - 0.14, heel - 0.02, TRIM);
  b.end(-1, -0.26, 0.26, heel + 0.05, heel + 0.16, city ? C(0xe8c92c) : PLATE);
  b.end(1, -0.3, 0.3, crease - 0.04, crease - 0.02, RIM);
  if (cab) {
    b.box(0.32, 0.12, 0.5, top - 0.08, top + 0.1, C(0x1a1a1a));
    b.plate(0.385, 1, -0.2, 0.2, top - 0.03, top + 0.07, C(0xffb52e));
  } else if (shape === CARS.suv) {
    for (const s of [-1, 1]) b.m.beam([s * 0.6, top + 0.01, -1.5], [s * 0.6, top + 0.01, 0.05], 0.035, TRIM);
  }
  b.wheels(axles, 0.885, wheel, 5);
  return b.m;
}

function van(city: boolean): Mesher {
  const h = 2.8;
  const width = widthOf(0.99, h, h, 0.5, 0.16, 1.2, 0.07);
  const profile = crossed([[-h + 0.03, 0.4], [-h, 0.6], [-h, 2.2], [-h + 0.08, 2.34], [-h + 0.4, 2.4], [1.1, 2.38], [1.4, 2.28], [2.12, 1.32], [2.5, 1.16], [2.7, 0.98], [h, 0.7], [h - 0.01, 0.45], [h - 0.1, 0.28]], width);
  const b = new Body(width, profile);
  const axles = [-1.7, 1.78];
  b.shell(0.32, axles, 0.36);
  b.box(0, 5, 1.3, 0.25, 0.95, TRIM);
  b.skin([[1.45, 2.21], [2.09, 1.36]], GLASS, 0.09, PAINT);
  // Window of the front door, with its small fixed pane.
  b.flank([[0.98, 1.36], [1.72, 1.36], [1.34, 2.04], [0.98, 2.04]], GLASS, PAINT);
  b.flank([[1.77, 1.36], [1.99, 1.36], [1.78, 1.64]], GLASS, PAINT);
  for (const [z, y0, y1] of [[0.86, 0.45, 2.2], [-0.5, 0.45, 2.2], [1.99, 0.84, 1.33]]) b.patch(z - 0.009, z + 0.009, y0, y1, SEAM, PAINT / 2);
  b.patch(-2.4, -0.5, 1.4, 1.425, SEAM, PAINT / 2);
  b.patch(-1.26, 1.3, 0.62, 0.72, TRIM);
  b.patch(-1.26, 1.3, 0.32, 0.36, TRIM, PAINT / 2);
  for (const z of [0.93, 0.6]) b.patch(z, z + 0.15, 1.12, 1.16, TRIM);
  b.mirrors(1.78, 1.36, 1, 0.2, 0.32, TRIM);
  // Nose: lamps, grille, bumper. Back: two doors with panes, tall lamps.
  for (const s of [-1, 1]) {
    b.end(1, (y) => s * (0.5 + 0.3 * (y - 0.76)), s * 0.8, 0.77, 0.97, LAMP);
    b.end(-1, s * 0.06, s * 0.68, 1.4, 1.95, GLASS);
    b.end(-1, s * 0.69, s * 0.78, 1, 1.55, REAR);
    b.end(-1, s * 0.69, s * 0.78, 1.55, 1.68, AMBER, PAINT / 2);
    b.patch(-h + 0.01, -h + 0.1, 1, 1.55, REAR, PAINT, [s]);
  }
  b.end(1, -0.5, 0.5, 0.62, 0.74, TRIM);
  b.end(1, -0.78, 0.78, 0.4, 0.55, TRIM);
  b.end(1, -0.26, 0.26, 0.44, 0.54, PLATE, 2 * PAINT);
  b.end(-1, -0.009, 0.009, 0.55, 2.2, SEAM, PAINT / 2);
  b.box(-h, 0.12, 1.75, 0.4, 0.54, TRIM);
  b.plate(-h - 0.066, -1, -0.26, 0.26, 0.42, 0.53, city ? C(0xe8c92c) : PLATE);
  b.wheels(axles, 0.97, 0.36, 6);
  return b.m;
}

/** City bus with two doors, or a London double-decker with its stairs and a door at the kerb on the left. */
function bus(double: boolean): Mesher {
  const [h, top] = double ? [5.5, 4.35] : [6, 3.05];
  const [r, axles] = [0.48, double ? [-2.9, 2.85] : [-3.4, 3.3]];
  // The roof is rounded along both edges.
  const plain = widthOf(1.25, h, h, 0.45, 0.17, double ? 2.4 : 2.55, double ? 0.035 : 0.05);
  const edge: Point[] = [0, 0.14, 0.26].map((y) => [top - 0.26 + y, 0.3 * (y / 0.26) ** 2]);
  const width: Width = { at: (z, y) => plain.at(z, y) - through(edge, y), zs: plain.zs, ys: [...plain.ys, ...edge.map((p) => p[0])] };
  const profile = crossed([[-h + 0.04, 0.3], [-h, 0.6], [-h, top - 0.45], [-h + 0.06, top - 0.2], [-h + 0.25, top - 0.06], [-h + 0.6, top], [h - 0.6, top], [h - 0.28, top - 0.07], [h - 0.13, top - 0.22], [h - 0.04, top - 0.5], [h, 1.05], [h, 0.6], [h - 0.05, 0.28]], width);
  const b = new Body(width, profile);
  b.shell(0.3, axles, r);
  b.box(0, 2 * h - 0.8, 1.9, 0.22, 1, TRIM);
  const kerb = double ? 1 : -1;
  const doors: Array<[number, number]> = double ? [[h - 1.75, h - 0.5], [-0.7, 0.6]] : [[h - 1.85, h - 0.5], [-0.75, 0.75]];
  // The staircase is panelled on the driver's side.
  const stairs: Array<[number, number]> = double ? [[1.4, 2.9]] : [];
  /** A row of panes in a black band, broken by the doors on the kerb side. */
  const row = (z0: number, z1: number, count: number, y0: number, y1: number, open: boolean) => {
    const step = (z1 - z0) / count;
    for (const s of [-1, 1]) {
      const gaps = !open ? [] : s === kerb ? doors : stairs;
      const pieces: Array<[number, number]> = [];
      let from = z0;
      for (const [a, c] of [...gaps].sort((p, q) => p[0] - q[0])) {
        if (a - from > 0.3) pieces.push([from, a - 0.06]);
        from = c + 0.06;
      }
      if (z1 - from > 0.3) pieces.push([from, z1]);
      for (const [a, c] of pieces) {
        b.patch(a, c, y0 - 0.05, y1 + 0.05, TRIM, PAINT, [s]);
        const n = Math.max(1, Math.round((c - a) / step));
        for (let i = 0; i < n; i++) {
          const [p, q] = [a + ((c - a) * i) / n + 0.045, a + ((c - a) * (i + 1)) / n - 0.045];
          b.patch(p, q, y0, y1, GLASS, 2 * PAINT, [s]);
          // The top part tilts open.
          if (i % 2 === 0) b.patch(p, q, y1 - 0.3, y1 - 0.27, SEAM, 2.5 * PAINT, [s]);
        }
      }
    }
  };
  if (double) {
    row(-h + 0.9, h - 0.35, 7, 1.3, 2.2, true);
    row(-h + 0.45, h - 0.35, 8, 2.85, 3.75, false);
    b.patch(-h + 0.3, h - 0.3, 2.42, 2.46, SEAM, PAINT / 2);
    // White on blue: the ring of the city's transport.
    for (const s of [-1, 1]) b.patch(-1.9, -0.9, 2.52, 2.72, C(0xeeeeea), PAINT, [s]);
  } else row(-h + 0.7, h - 0.35, 7, 1.2, 2.5, true);
  for (const [a, c] of doors) {
    const [y0, y1] = [0.36, double ? 2.25 : 2.5];
    const mid = (a + c) / 2;
    b.patch(a, c, y0, y1, TRIM, PAINT, [kerb]);
    for (const [p, q] of [[a + 0.06, mid - 0.03], [mid + 0.03, c - 0.06]]) b.patch(p, q, y0 + 0.12, y1 - 0.08, C(0x2a353e), 2 * PAINT, [kerb]);
    for (const dz of [-0.07, 0.07]) b.patch(mid + dz - 0.012, mid + dz + 0.012, 1.15, 1.75, C(0xd9b63a), 3 * PAINT, [kerb]);
  }
  // Front: one large pane, the lit destination above it, wipers, lamps, bumper.
  const pane = (x0: number, x1: number, y0: number, y1: number, color: THREE.Color, layer: number) => b.end(1, x0, x1, y0, y1, color, layer * PAINT);
  const shield = double ? 2.2 : 2.35;
  pane(-1.06, 1.06, 1.02, shield + 0.38, TRIM, 1);
  pane(-1.02, 1.02, 1.08, shield, GLASS, 2);
  pane(-0.72, 0.72, shield + 0.07, shield + 0.32, C(0x0b0b0a), 2);
  // Letters of light: a number and a name.
  [0.3, 0.14, -0.08, -0.17, -0.27, -0.36, -0.46].forEach((x, i) => pane(x, x + (i < 2 ? 0.11 : 0.065), shield + 0.12, shield + 0.27, C(0xffa21f), 3));
  for (const s of [-1, 1]) b.m.beam([s * 0.12, 1.07, h + 0.035], [s * 0.62, 1.5, h + 0.03], 0.022, TRIM);
  if (double) {
    pane(-1.06, 1.06, 2.8, 3.82, TRIM, 1);
    for (const s of [-1, 1]) pane(s * 0.03, s * 1.01, 2.86, 3.76, GLASS, 2);
  }
  for (const s of [-1, 1]) {
    b.end(1, s * 0.66, s * 1.02, 0.62, 0.8, LAMP);
    b.end(1, s * 0.9, s * 1.04, 0.84, 0.92, AMBER);
    b.end(-1, s * 0.86, s * 1.02, 0.75, 1.25, REAR);
    b.end(-1, s * 0.86, s * 1.02, 1.28, 1.42, AMBER);
    // Mirrors hang from the corners on curved arms.
    b.m.beam([s * 1.02, shield + 0.2, h - 0.05], [s * 1.3, shield + 0.12, h + 0.2], 0.04, TRIM);
    b.box(h + 0.2, 0.1, 0.2, shield - 0.38, shield + 0.12, TRIM, s * 1.32);
    b.patch(-h + 0.3, h - 0.3, 0.98, 1.005, SEAM, PAINT / 2, [s]);
    for (const z of [-h + 1.1, -1.8, 1.6]) if (!axles.some((a) => Math.abs(a - z) < 0.7)) b.patch(z - 0.008, z + 0.008, 0.36, 0.98, SEAM, PAINT / 2, [s]);
    for (const z of [-h + 0.6, 0, h - 0.7]) if (s !== kerb || !doors.some(([a, c]) => z > a - 0.1 && z < c)) b.patch(z, z + 0.09, 0.86, 0.91, AMBER, PAINT, [s]);
  }
  b.end(1, -0.95, 0.95, 0.36, 0.5, TRIM);
  b.end(1, -0.26, 0.26, 0.52, 0.63, PLATE);
  // Back: window, engine flap with its louvres.
  b.end(-1, -0.85, 0.85, double ? 2.9 : 1.75, double ? 3.7 : 2.45, GLASS);
  b.end(-1, -0.78, 0.78, 0.62, 1.55, SEAM, PAINT / 2);
  b.end(-1, -0.76, 0.76, 0.64, 1.53, BODY, 2 * PAINT);
  for (let i = 0; i < 5; i++) b.end(-1, -0.6, 0.6, 0.98 + i * 0.1, 1.03 + i * 0.1, TRIM, 3 * PAINT);
  b.end(-1, -0.26, 0.26, 0.7, 0.81, double ? C(0xe8c92c) : PLATE, 3 * PAINT);
  // Air conditioning and hatches on the roof of the single-decker.
  if (!double) {
    b.box(-1.6, 2.6, 1.7, top - 0.02, top + 0.2, C(0xd5d6d2));
    for (let i = 0; i < 3; i++) b.box(-2.4 + i * 0.8, 0.5, 1.1, top + 0.2, top + 0.22, SEAM);
    b.box(2.4, 0.8, 0.8, top - 0.02, top + 0.06, C(0xc8c9c5));
  }
  b.wheels(axles, 1.22, r, 8, 0.28, C(0xb4b7b8));
  return b.m;
}

/** Articulated lorry: tractor with sleeper cab, box trailer on three axles. */
function lorry(city: boolean): Mesher {
  const h = 7.75;
  const cabBack = h - 2.3;
  // Seen from its own middle, so its corners are rounded like those of a car.
  const z0 = h - 1.15;
  const wide = widthOf(1.24, 1.15, 1.15, 0.35, 0.12, 1.7, 0.04);
  const width: Width = { ...wide, at: (z, y) => wide.at(z - z0, y), zs: wide.zs.map((z) => z + z0) };
  const profile = crossed([[cabBack, 0.45], [cabBack, 3.5], [cabBack + 0.3, 3.62], [h - 0.75, 3.45], [h - 0.35, 3.1], [h - 0.18, 2.85], [h - 0.02, 1.75], [h, 1.6], [h, 0.6], [h - 0.06, 0.35]], width);
  const b = new Body(width, profile);
  const front = h - 1.3;
  b.shell(0.45, [front], 0.5);
  // Windscreen, sun visor, grille with bars, steps, side window.
  b.end(1, -1, 1, 1.8, 2.72, GLASS);
  // The visor is a wedge that runs into the cab.
  const visor = (x: number): Vec3[] => [[x, 2.78, h + 0.1], [x, 2.85, h + 0.1], [x, 2.97, h - 0.3], [x, 2.78, h - 0.3]];
  const [left, right] = [visor(-1.05), visor(1.05)];
  for (const [i, facing] of [[0, [0, 0, 1]], [1, [0, 1, 0.3]], [3, [0, -1, 0]]] as Array<[number, Vec3]>) b.m.face([left[i], right[i], right[(i + 1) % 4], left[(i + 1) % 4]], facing, TRIM);
  b.m.face(left, [-1, 0, 0], TRIM);
  b.m.face(right, [1, 0, 0], TRIM);
  b.end(1, -0.85, 0.85, 0.85, 1.55, TRIM);
  for (let i = 0; i < 4; i++) b.end(1, -0.8, 0.8, 0.93 + i * 0.16, 0.97 + i * 0.16, RIM, 2 * PAINT);
  b.end(1, -0.98, 0.98, 0.42, 0.56, TRIM);
  b.end(1, -0.26, 0.26, 0.6, 0.71, PLATE);
  b.flank([[h - 1.45, 1.85], [h - 0.3, 1.85], [h - 0.42, 2.65], [h - 1.45, 2.65]], GLASS, PAINT);
  b.patch(h - 1.55, h - 1.535, 1.15, 2.75, SEAM, PAINT / 2);
  b.patch(h - 1.45, h - 1.25, 1.6, 1.64, TRIM);
  for (const s of [-1, 1]) {
    b.end(1, s * 0.72, s * 1.06, 0.62, 0.8, LAMP);
    b.m.beam([s * 1.18, 2.6, h - 0.25], [s * 1.4, 2.6, h - 0.1], 0.04, TRIM);
    b.box(h - 0.12, 0.12, 0.22, 1.85, 2.6, TRIM, s * 1.4);
    // Fuel tank and side skirts between the axles, mudguards over the driven wheels.
    b.box(h - 3.05, 0.9, 0.5, 0.5, 1, RIM, s * 0.95);
    b.box(h - 3.95, 1.1, 0.5, 1.03, 1.07, TRIM, s * 0.95);
    for (const y of [0.6, 0.85]) b.m.beam([s * 1.2, y, -2.6], [s * 1.2, y, h - 5.4], 0.09, C(0xb8bbbc));
    for (const z of [-2, 0, 1.8]) b.m.beam([s * 1.18, 0.55, z], [s * 1.1, 1.1, z], 0.06, TRIM);
    // Side marker lamps and the frame of the box.
    for (let i = 0; i < 5; i++) b.box(-7 + i * 2.8, 0.1, 0.02, 1.12, 1.17, AMBER, s * 1.275);
    for (const y of [1.12, 3.92]) b.box(-1.4, 12.62, 0.03, y - 0.04, y + 0.05, RIM, s * 1.262);
    for (let i = 0; i <= 9; i++) b.box(-7.65 + i * 1.389, 0.05, 0.014, 1.15, 3.9, C(0xc6c7c4), s * 1.255);
    b.plate(-h + 0.005, -1, s * 0.75, s * 1.15, 0.72, 0.9, REAR);
    b.plate(-h - PAINT / 2, -1, s * 0.03, s * 1.18, 1.25, 3.8, C(0xe6e7e4));
    for (const x of [0.25, 0.5]) b.m.beam([s * x, 1.2, -h - 0.02], [s * x, 3.85, -h - 0.02], 0.03, RIM);
  }
  // Trailer, frame, underside of the cab.
  b.box(-1.45, 12.6, 2.5, 1.1, 3.98, C(0xdedfdc));
  b.box(z0, 2.1, 1.7, 0.4, 1, TRIM);
  b.box(-1, 13.2, 0.9, 0.75, 1.1, TRIM);
  b.box(-h + 0.06, 0.1, 2.4, 0.5, 0.92, TRIM);
  b.plate(-h + 0.005, -1, -0.26, 0.26, 0.56, 0.67, city ? C(0xe8c92c) : PLATE);
  b.m.beam([0.4, 1.1, cabBack - 0.1], [0.4, 3.2, cabBack - 0.1], 0.14, RIM);
  b.wheels([-h + 1.5, -h + 2.8, -h + 4.1, h - 3.95 - 0.35, front], 1.21, 0.5, 8, 0.34, C(0xb4b7b8));
  return b.m;
}

export type Detailed = 'car' | 'van' | 'bus' | 'doubleDecker' | 'lorry';

/** Close-up models of a kind; there are several cars, the last one being the black cab, in London only. */
export function detailedModels(kind: Detailed, city: boolean): Mesher[] {
  switch (kind) {
    case 'car': return [car(CARS.saloon, city, false), car(CARS.hatchback, city, false), car(CARS.suv, city, false), ...(city ? [car(CARS.cab, city, true)] : [])];
    case 'van': return [van(city)];
    case 'lorry': return [lorry(city)];
    default: return [bus(kind === 'doubleDecker')];
  }
}
