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
/** Half the width of a body at a place along it and a height. */
type Width = (z: number, y: number) => number;

const ramp = (a: number, b: number, v: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));

/** Width of a body `half` wide between its rounded ends, tucked in at the sill and leaning in above `crease`. */
function widthOf(half: number, front: number, back: number, round: number, corner: number, crease: number, lean: number): Width {
  return (z, y) => half - corner * (ramp(front - round, front, z) ** 2 + ramp(-back + round, -back, z) ** 2) - 0.12 * Math.max(0, 0.45 - y) - lean * Math.max(0, y - crease);
}

/** Points no more than `step` apart along a closed outline. */
function dense(outline: Point[], step: number): Point[] {
  return outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step - 1e-6));
    return Array.from({ length: n }, (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
}

/** The part of an outline above (sign 1) or below (-1) a height. */
function cut(outline: Point[], y: number, sign: number): Point[] {
  const out: Point[] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const [da, db] = [(a[1] - y) * sign, (b[1] - y) * sign];
    if (da >= 0) out.push(a);
    if (da * db < 0) out.push([a[0] + ((b[0] - a[0]) * da) / (da - db), y]);
  });
  return out;
}

/** The same line with points where it crosses the given heights, so the parts of a body meet without a gap. */
function crossed(line: Point[], heights: number[]): Point[] {
  return line.flatMap((a, i) => {
    const b = line[i + 1];
    if (!b) return [a];
    const at = heights.filter((y) => (a[1] - y) * (b[1] - y) < 0).map((y): Point => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y]);
    return [a, ...at.sort((p, q) => Math.hypot(p[0] - a[0], p[1] - a[1]) - Math.hypot(q[0] - a[0], q[1] - a[1]))];
  });
}

class Body {
  readonly m = new Mesher();
  constructor(public width: Width) {}

  box(z: number, length: number, width: number, y0: number, y1: number, color: THREE.Color, x = 0): void {
    this.m.box(x, z, 0, 1, length, width, y0, y1, color);
  }

  /** Both sides within an outline, `out` metres proud of the body. */
  flank(outline: Point[], color: THREE.Color, out = 0, step = 0.6, sides = [-1, 1]): void {
    const { width } = this;
    const pts = dense(outline, step);
    const flat = pts.map(([z, y]) => new THREE.Vector2(z, y));
    const triangles = THREE.ShapeUtils.triangulateShape(flat, []);
    for (const s of sides) {
      const normals = pts.map(([z, y]): Vec3 => {
        const n = new THREE.Vector3(1, (width(z, y - 0.03) - width(z, y + 0.03)) / 0.06, (width(z - 0.05, y) - width(z + 0.05, y)) / 0.1).normalize();
        return [s * n.x, n.y, n.z];
      });
      for (const t of triangles) this.m.face(t.map((i): Vec3 => [s * (width(...pts[i]) + out), pts[i][1], pts[i][0]]), [s, 0, 0], color, t.map((i) => normals[i]));
    }
  }

  /** Skin across the body along a line from the back over the top to the front; bends up to 50° look round. */
  skin(outline: Point[], color: THREE.Color, inset = 0, out = 0, step = 0.6): void {
    // Same points as the sides have; without the stretch that would close the line.
    const line = outline.flatMap((a, i) => (i + 1 < outline.length ? dense([a, outline[i + 1]], step).slice(0, Math.max(1, Math.ceil(Math.hypot(outline[i + 1][0] - a[0], outline[i + 1][1] - a[1]) / step - 1e-6))) : [a]));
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
      const [w0, w1] = [this.width(z0, y0) - inset, this.width(z1, y1) - inset];
      const [dz, dy] = [n[0] * out, n[1] * out];
      const [na, nb] = [soft(i, i - 1), soft(i, i + 1)];
      this.m.face([[-w0, y0 + dy, z0 + dz], [w0, y0 + dy, z0 + dz], [w1, y1 + dy, z1 + dz], [-w1, y1 + dy, z1 + dz]], [0, n[1], n[0]], color, [na, na, nb, nb]);
    }
  }

  /** Rectangle on both sides (or one). */
  patch(z0: number, z1: number, y0: number, y1: number, color: THREE.Color, out = 0.012, sides = [-1, 1]): void {
    this.flank([[z0, y0], [z1, y0], [z1, y1], [z0, y1]], color, out, 9, sides);
  }

  /** Rectangle on the front (dir 1) or back (-1). */
  end(z: number, dir: number, x0: number, x1: number, y0: number, y1: number, color: THREE.Color): void {
    this.m.face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, dir], color);
  }

  /** Bottom edge of the sides from back to front, with an arch over every wheel, lined in black. */
  sill(back: number, front: number, y: number, wheels: number[], r: number): Point[] {
    const line: Point[] = [[back, y]];
    for (const z of [...wheels].sort((a, b) => a - b)) {
      const a0 = Math.asin(Math.min(0.9, (y - r) / (r * 1.16)));
      const arc = Array.from({ length: 9 }, (_, i): Point => {
        const a = Math.PI - a0 - ((Math.PI - 2 * a0) * i) / 8;
        return [z + r * 1.16 * Math.cos(a), r + r * 1.16 * Math.sin(a)];
      });
      for (let i = 0; i < 8; i++) for (const s of [-1, 1]) {
        const [[z0, y0], [z1, y1]] = [arc[i], arc[i + 1]];
        const [x0, x1] = [this.width(z0, y0), this.width(z1, y1)];
        this.m.face([[s * x0, y0, z0], [s * x1, y1, z1], [s * (x1 - 0.3), y1, z1], [s * (x0 - 0.3), y0, z0]], [0, r - (y0 + y1) / 2, z - (z0 + z1) / 2], TRIM);
      }
      line.push(...arc);
    }
    line.push([front, y]);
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
      this.m.face(Array.from({ length: n }, (_, i) => p(i * step, r * 0.67, -0.012)), [s, 0, 0], rim);
      for (let k = 0; k < spokes; k++) {
        const [a, w] = [((k + 0.5) / spokes) * 2 * Math.PI, (Math.PI / spokes) * 0.62];
        this.m.face([p(a, r * 0.2, -0.004), p(a - w, r * 0.56, -0.004), p(a + w, r * 0.56, -0.004)], [s, 0, 0], TRIM);
      }
    }
  }

  /** Wing mirrors on short arms. */
  mirrors(z: number, y: number, x: number, w: number, h: number, color: THREE.Color): void {
    for (const s of [-1, 1]) {
      this.m.beam([s * (x - 0.08), y, z], [s * (x + 0.06), y + h * 0.3, z], 0.04, TRIM);
      this.box(z, 0.1, w, y, y + h, color, s * (x + w / 2));
      this.end(z - 0.055, -1, s * (x + 0.02), s * (x + w - 0.02), y + 0.02, y + h - 0.02, C(0x8fa0ac));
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
  const profile = crossed(shape.profile, [crease]);
  const back = Math.max(...profile.map((p) => -p[0]));
  const front = Math.max(...profile.map((p) => p[0]));
  const outer = widthOf(0.9, front, back, 0.55, 0.2, crease, shape.lean);
  const b = new Body(outer);
  const [rear, nose] = [profile[0], profile[profile.length - 1]];
  const sill = b.sill(rear[0], nose[0], 0.24, axles, wheel);
  const side: Point[] = [...sill, ...[...profile].reverse()];
  b.flank(cut(side, crease, -1), BODY);
  b.flank(cut(side, crease, 1), BODY);
  b.skin(profile, BODY);
  b.box(0, back + front - 0.6, 1.2, 0.18, crease - 0.1, TRIM);
  b.patch(axles[0] + wheel * 1.2, axles[1] - wheel * 1.2, 0.2, 0.29, TRIM);
  // Cabin: painted frame and roof, panes set into it. Behind the last pillar it draws in evenly.
  const last = Math.min(...shape.pillars);
  b.width = (z, y) => 0.9 - 0.2 * ramp(last, -back, z) - shape.lean * Math.max(0, y - crease);
  const [base, top] = [Math.max(cabin[0][1], cabin[cabin.length - 1][1]) + 0.035, Math.max(...cabin.map((p) => p[1]))];
  b.flank(cabin, BODY, -0.005);
  const crown = cabin.length - 3;
  b.skin(cabin.slice(1, crown + 2), BODY, 0.005);
  for (const part of [cabin.slice(0, 2), cabin.slice(crown + 1)]) {
    b.skin(part, BODY, 0.005);
    const inner = (t: number): Point => [part[0][0] + (part[1][0] - part[0][0]) * t, part[0][1] + (part[1][1] - part[0][1]) * t];
    b.skin([inner(0.07), inner(0.95)], GLASS, 0.075, 0.012);
  }
  const y1 = top - 0.1;
  const [rearLine, frontLine] = [cabin.slice(0, 3), cabin.slice(crown)];
  const edges = [null, ...[...shape.pillars].sort((p, q) => p - q), null];
  for (let i = 0; i + 1 < edges.length; i++) {
    const lo = (y: number) => edges[i] === null ? along(rearLine, y) + 0.12 : edges[i]! + 0.035;
    const hi = (y: number) => edges[i + 1] === null ? along(frontLine, y) - 0.1 : edges[i + 1]! - 0.035;
    if (hi(y1) - lo(y1) < 0.05) b.flank([[lo(base), base], [hi(base), base], [(lo(y1) + hi(y1)) / 2, y1]], GLASS, 0.01, 9);
    else b.flank([[lo(base), base], [hi(base), base], [hi(y1), y1], [lo(y1), y1]], GLASS, 0.01, 9);
  }
  b.width = outer;
  // Gaps around the doors, handles.
  for (const z of shape.doors) {
    const low = Math.abs(z - axles[0]) < wheel * 1.2 ? wheel * 2.25 : 0.3;
    b.flank([[z - 0.008, low], [z + 0.008, low], [z + 0.008, crease], [z - 0.008, crease]], SEAM, 0.006, 9);
    b.flank([[z - 0.008, crease], [z + 0.008, crease], [z + 0.008, base - 0.04], [z - 0.008, base - 0.04]], SEAM, 0.006, 9);
  }
  for (const z of shape.doors.slice(1)) b.patch(z + 0.07, z + 0.24, crease + 0.02, crease + 0.055, SEAM, 0.02);
  b.mirrors(0.72, base - 0.02, 0.86, 0.17, 0.13, BODY);
  // Lamps wrap around the corners; grille, bumpers and plates.
  const lampTop = along(profile.slice(-6), crease - 0.06);
  for (const [dir, line, color, y0, h] of [[1, profile.slice(-6), LAMP, crease - 0.17, 0.12], [-1, profile.slice(0, 4), REAR, crease - 0.06, 0.15]] as const) {
    const [z0, z1] = [along(line, y0), along(line, y0 + h)];
    for (const s of [-1, 1]) {
      const w = b.width(z0, y0);
      b.m.face([[s * (w - 0.3), y0, z0 + dir * 0.015], [s * w, y0, z0 + dir * 0.012], [s * w, y0 + h, z1 + dir * 0.012], [s * (w - 0.34), y0 + h, z1 + dir * 0.015]], [0, 0.2, dir], color);
    }
    b.flank([[z0, y0], [z1, y0 + h], [z1 - dir * 0.24, y0 + h], [z0 - dir * 0.14, y0]], color, 0.012, 9);
  }
  const pad = (dir: number, half: number, y0: number, y1: number, color: THREE.Color, out: number) => {
    const line = dir > 0 ? profile.slice(-7) : profile.slice(0, 5);
    const [za, zb] = [along(line, y0) + dir * out, along(line, y1) + dir * out];
    b.m.face([[-half, y0, za], [half, y0, za], [half, y1, zb], [-half, y1, zb]], [0, 0, dir], color);
  };
  const low = profile[profile.length - 2][1];
  pad(1, 0.42, low + 0.06, crease - 0.18, TRIM, 0.014);
  pad(1, 0.55, low - 0.1, low, TRIM, 0.014);
  pad(1, 0.26, low + 0.06, low + 0.17, PLATE, 0.026);
  pad(-1, 0.6, profile[1][1] - 0.14, profile[1][1] - 0.02, TRIM, 0.014);
  pad(-1, 0.26, profile[1][1] + 0.05, profile[1][1] + 0.16, city ? C(0xe8c92c) : PLATE, 0.016);
  b.m.beam([-0.3, crease - 0.03, lampTop + 0.01], [0.3, crease - 0.03, lampTop + 0.01], 0.02, RIM);
  if (cab) {
    b.box(0.32, 0.12, 0.5, top - 0.08, top + 0.1, C(0x1a1a1a));
    b.end(0.385, 1, -0.2, 0.2, top - 0.03, top + 0.07, C(0xffb52e));
  } else if (shape === CARS.suv) {
    for (const s of [-1, 1]) b.m.beam([s * 0.6, top + 0.03, -1.5], [s * 0.6, top + 0.03, 0.05], 0.035, TRIM);
  }
  b.wheels(axles, 0.885, wheel, 5);
  return b.m;
}

function van(city: boolean): Mesher {
  const h = 2.8;
  const b = new Body(widthOf(0.99, h, h, 0.5, 0.16, 1.2, 0.07));
  const profile = crossed([[-h + 0.03, 0.4], [-h, 0.6], [-h, 2.2], [-h + 0.08, 2.34], [-h + 0.4, 2.4], [1.1, 2.38], [1.4, 2.28], [2.12, 1.32], [2.5, 1.16], [2.7, 0.98], [h, 0.7], [h - 0.01, 0.45], [h - 0.1, 0.28]], [1.2]);
  const axles = [-1.7, 1.78];
  const side: Point[] = [...b.sill(-h + 0.03, h - 0.1, 0.32, axles, 0.36), ...[...profile].reverse()];
  b.flank(cut(side, 1.2, -1), BODY);
  b.flank(cut(side, 1.2, 1), BODY);
  b.skin(profile, BODY);
  b.box(0, 5, 1.3, 0.25, 0.95, TRIM);
  b.skin([[1.45, 2.21], [2.09, 1.36]], GLASS, 0.09, 0.012);
  // Window of the front door, with its small fixed pane.
  b.flank([[0.98, 1.36], [1.72, 1.36], [1.34, 2.04], [0.98, 2.04]], GLASS, 0.012);
  b.flank([[1.77, 1.36], [1.99, 1.36], [1.78, 1.64]], GLASS, 0.012);
  for (const [z, y0, y1] of [[0.86, 0.45, 2.2], [-0.5, 0.45, 2.2], [1.99, 0.84, 1.33]]) for (const [a, c] of [[y0, Math.min(1.2, y1)], [1.2, y1]]) b.patch(z - 0.009, z + 0.009, a, c, SEAM, 0.007);
  b.patch(-2.4, -0.5, 1.4, 1.425, SEAM, 0.008);
  b.patch(-1.26, 1.3, 0.62, 0.72, TRIM);
  b.patch(-1.26, 1.3, 0.27, 0.36, TRIM);
  for (const z of [0.93, 0.6]) b.patch(z, z + 0.15, 1.12, 1.16, TRIM, 0.022);
  b.mirrors(1.78, 1.36, 1, 0.2, 0.32, TRIM);
  // Nose: lamps, grille, bumper. Back: two doors with panes, tall lamps.
  for (const s of [-1, 1]) {
    b.m.face([[s * 0.5, 0.76, h + 0.005], [s * 0.84, 0.78, h - 0.01], [s * 0.86, 1, 2.71], [s * 0.56, 0.94, 2.745]], [0, 0.3, 1], LAMP);
    b.end(-h - 0.014, -1, s * 0.06, s * 0.68, 1.4, 1.95, GLASS);
    b.end(-h - 0.014, -1, s * 0.74, s * 0.84, 1, 1.55, REAR);
    b.end(-h - 0.016, -1, s * 0.74, s * 0.84, 1.55, 1.68, AMBER);
    b.patch(-h + 0.01, -h + 0.1, 1, 1.55, REAR, 0.012, [s]);
  }
  b.end(h + 0.012, 1, -0.5, 0.5, 0.62, 0.74, TRIM);
  b.end(h + 0.012, 1, -0.78, 0.78, 0.4, 0.55, TRIM);
  b.end(h + 0.02, 1, -0.26, 0.26, 0.44, 0.55, PLATE);
  b.end(-h - 0.014, -1, -0.009, 0.009, 0.55, 2.2, SEAM);
  b.box(-h, 0.12, 1.75, 0.4, 0.54, TRIM);
  b.end(-h - 0.066, -1, -0.26, 0.26, 0.42, 0.53, city ? C(0xe8c92c) : PLATE);
  b.wheels(axles, 0.97, 0.36, 6);
  return b.m;
}

/** City bus with two doors, or a London double-decker with its stairs and a door at the kerb on the left. */
function bus(double: boolean): Mesher {
  const [h, top] = double ? [5.5, 4.35] : [6, 3.05];
  const [r, axles] = [0.48, double ? [-2.9, 2.85] : [-3.4, 3.3]];
  const b = new Body(widthOf(1.25, h, h, 0.45, 0.17, 2.4, double ? 0.035 : 0.05));
  const profile = crossed([[-h + 0.04, 0.3], [-h, 0.6], [-h, top - 0.45], [-h + 0.06, top - 0.2], [-h + 0.25, top - 0.06], [-h + 0.6, top], [h - 0.6, top], [h - 0.28, top - 0.07], [h - 0.13, top - 0.22], [h - 0.04, top - 0.5], [h, 1.05], [h, 0.6], [h - 0.05, 0.28]], [1.1, top - 0.26, top - 0.12]);
  const line = b.sill(-h + 0.04, h - 0.05, 0.3, axles, r);
  // The roof is rounded along both edges.
  const plain = b.width;
  const round: Width = (z, y) => plain(z, y) - 0.3 * Math.max(0, (y - top + 0.26) / 0.26) ** 2;
  b.width = round;
  const side: Point[] = [...line, ...[...profile].reverse()];
  b.flank(cut(side, 1.1, -1), BODY, 0, 1.2);
  b.flank(cut(cut(side, 1.1, 1), top - 0.26, -1), BODY, 0, 1.2);
  b.flank(cut(cut(side, top - 0.26, 1), top - 0.12, -1), BODY, 0, 1.2);
  b.flank(cut(side, top - 0.12, 1), BODY, 0, 1.2);
  b.skin(profile, BODY, 0, 0, 1.2);
  b.box(0, 2 * h - 0.8, 1.7, 0.22, 1, TRIM);
  const kerb = double ? 1 : -1;
  const doors: Array<[number, number]> = double ? [[h - 1.75, h - 0.5], [-0.7, 0.6]] : [[h - 1.85, h - 0.5], [-0.75, 0.75]];
  /** A row of panes in a black band, broken by the doors on the kerb side. */
  const row = (z0: number, z1: number, count: number, y0: number, y1: number, open: boolean) => {
    const step = (z1 - z0) / count;
    for (const s of [-1, 1]) {
      const gaps = open && s === kerb ? doors : [];
      const pieces: Array<[number, number]> = [];
      let from = z0;
      for (const [a, c] of [...gaps].sort((p, q) => p[0] - q[0])) {
        if (a - from > 0.3) pieces.push([from, a - 0.06]);
        from = c + 0.06;
      }
      if (z1 - from > 0.3) pieces.push([from, z1]);
      for (const [a, c] of pieces) {
        b.patch(a, c, y0 - 0.05, y1 + 0.05, TRIM, 0.01, [s]);
        const n = Math.max(1, Math.round((c - a) / step));
        for (let i = 0; i < n; i++) {
          const [p, q] = [a + ((c - a) * i) / n + 0.045, a + ((c - a) * (i + 1)) / n - 0.045];
          b.patch(p, q, y0, y1, GLASS, 0.018, [s]);
          // The top part tilts open.
          if (i % 2 === 0) b.patch(p, q, y1 - 0.3, y1 - 0.27, SEAM, 0.022, [s]);
        }
      }
    }
  };
  if (double) {
    row(-h + 0.9, h - 0.35, 7, 1.3, 2.2, true);
    row(-h + 0.45, h - 0.35, 8, 2.85, 3.75, false);
    b.patch(-h + 0.3, h - 0.3, 2.42, 2.46, SEAM, 0.01);
    // The staircase is panelled on the driver's side.
    b.patch(1.4, 2.9, 1.24, 2.26, BODY, 0.024, [-kerb]);
    // White on blue: the ring of the city's transport.
    for (const s of [-1, 1]) b.patch(-1.9, -0.9, 2.52, 2.72, C(0xeeeeea), 0.014, [s]);
  } else row(-h + 0.7, h - 0.35, 7, 1.2, 2.5, true);
  for (const [a, c] of doors) {
    const [y0, y1] = [0.36, double ? 2.25 : 2.5];
    const mid = (a + c) / 2;
    for (const [lo, hi] of [[y0, 1.1], [1.1, y1]]) b.patch(a, c, lo, hi, TRIM, 0.014, [kerb]);
    for (const [p, q] of [[a + 0.06, mid - 0.03], [mid + 0.03, c - 0.06]]) for (const [lo, hi] of [[y0 + 0.12, 1.1], [1.1, y1 - 0.08]]) b.patch(p, q, lo, hi, C(0x2a353e), 0.022, [kerb]);
    for (const dz of [-0.07, 0.07]) b.patch(mid + dz - 0.012, mid + dz + 0.012, 1.15, 1.75, C(0xd9b63a), 0.045, [kerb]);
  }
  // Front: one large pane, the lit destination above it, wipers, lamps, bumper. The pane follows the leaning front.
  const lean = (y: number) => h + (y > 1.05 ? (-0.04 * (y - 1.05)) / (top - 1.55) : 0);
  const pane = (x0: number, x1: number, y0: number, y1: number, color: THREE.Color, out: number) =>
    b.m.face([[x0, y0, lean(y0) + out], [x1, y0, lean(y0) + out], [x1, y1, lean(y1) + out], [x0, y1, lean(y1) + out]], [0, 0, 1], color);
  const shield = double ? 2.2 : 2.35;
  pane(-1.06, 1.06, 1.02, shield + 0.38, TRIM, 0.012);
  pane(-1.02, 1.02, 1.08, shield, GLASS, 0.018);
  pane(-0.72, 0.72, shield + 0.07, shield + 0.32, C(0x0b0b0a), 0.02);
  // Letters of light: a number and a name.
  [0.3, 0.14, -0.08, -0.17, -0.27, -0.36, -0.46].forEach((x, i) => pane(x, x + (i < 2 ? 0.11 : 0.065), shield + 0.12, shield + 0.27, C(0xffa21f), 0.026));
  for (const s of [-1, 1]) b.m.beam([s * 0.12, 1.07, h + 0.035], [s * 0.62, 1.5, h + 0.03], 0.022, TRIM);
  if (double) {
    pane(-1.06, 1.06, 2.8, 3.82, TRIM, 0.012);
    for (const s of [-1, 1]) pane(s * 0.03, s * 1.01, 2.86, 3.76, GLASS, 0.018);
  }
  for (const s of [-1, 1]) {
    b.end(h + 0.014, 1, s * 0.66, s * 1.02, 0.62, 0.8, LAMP);
    b.end(h + 0.014, 1, s * 0.9, s * 1.04, 0.84, 0.92, AMBER);
    b.end(-h - 0.014, -1, s * 0.86, s * 1.02, 0.75, 1.25, REAR);
    b.end(-h - 0.014, -1, s * 0.86, s * 1.02, 1.28, 1.42, AMBER);
    // Mirrors hang from the corners on curved arms.
    b.m.beam([s * 1.02, shield + 0.2, h - 0.05], [s * 1.3, shield + 0.12, h + 0.2], 0.04, TRIM);
    b.box(h + 0.2, 0.1, 0.2, shield - 0.38, shield + 0.12, TRIM, s * 1.32);
    b.patch(-h + 0.3, h - 0.3, 0.98, 1.005, SEAM, 0.008, [s]);
    for (const z of [-h + 1.1, -1.8, 1.6]) if (!axles.some((a) => Math.abs(a - z) < 0.7)) b.patch(z - 0.008, z + 0.008, 0.36, 0.98, SEAM, 0.008, [s]);
    for (const z of [-h + 0.6, 0, h - 0.7]) b.patch(z, z + 0.09, 0.86, 0.91, AMBER, 0.014, [s]);
  }
  b.end(h + 0.012, 1, -0.95, 0.95, 0.36, 0.5, TRIM);
  b.end(h + 0.02, 1, -0.26, 0.26, 0.52, 0.63, PLATE);
  // Back: window, engine flap with its louvres.
  b.end(-h - 0.012, -1, -0.85, 0.85, double ? 2.9 : 1.75, double ? 3.7 : 2.45, GLASS);
  b.end(-h - 0.012, -1, -0.78, 0.78, 0.62, 1.55, SEAM);
  b.end(-h - 0.016, -1, -0.76, 0.76, 0.64, 1.53, BODY);
  for (let i = 0; i < 5; i++) b.end(-h - 0.02, -1, -0.6, 0.6, 0.98 + i * 0.1, 1.03 + i * 0.1, TRIM);
  b.end(-h - 0.02, -1, -0.26, 0.26, 0.7, 0.81, double ? C(0xe8c92c) : PLATE);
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
  const b = new Body((z, y) => wide(z - z0, y));
  const profile = crossed([[cabBack, 0.9], [cabBack, 3.5], [cabBack + 0.3, 3.62], [h - 0.75, 3.45], [h - 0.35, 3.1], [h - 0.18, 2.85], [h - 0.02, 1.75], [h, 1.6], [h, 0.6], [h - 0.06, 0.35]], [1.7]);
  const front = h - 1.3;
  const side: Point[] = [[cabBack, 0.95], ...b.sill(cabBack + 0.4, h - 0.06, 0.45, [front], 0.5).slice(1), ...[...profile].reverse().slice(0, -1)];
  b.flank(cut(side, 1.7, -1), BODY);
  b.flank(cut(side, 1.7, 1), BODY);
  b.skin(profile, BODY);
  // Windscreen, sun visor, grille with bars, steps, side window.
  const screen = (y: number) => along([[h - 0.02, 1.75], [h - 0.18, 2.85]], y);
  b.m.face([[-1, 1.8, screen(1.8) + 0.02], [1, 1.8, screen(1.8) + 0.02], [1, 2.72, screen(2.72) + 0.02], [-1, 2.72, screen(2.72) + 0.02]], [0, 0.1, 1], GLASS);
  b.m.face([[-1.1, 2.85, h + 0.1], [1.1, 2.85, h + 0.1], [1.1, 2.97, h - 0.2], [-1.1, 2.97, h - 0.2]], [0, 1, 0.3], TRIM);
  b.m.face([[-1.1, 2.78, h + 0.1], [1.1, 2.78, h + 0.1], [1.1, 2.85, h + 0.1], [-1.1, 2.85, h + 0.1]], [0, 0, 1], TRIM);
  b.end(h + 0.012, 1, -0.85, 0.85, 0.85, 1.55, TRIM);
  for (let i = 0; i < 4; i++) b.end(h + 0.02, 1, -0.8, 0.8, 0.93 + i * 0.16, 0.97 + i * 0.16, RIM);
  b.end(h + 0.014, 1, -0.98, 0.98, 0.42, 0.56, TRIM);
  b.end(h + 0.02, 1, -0.26, 0.26, 0.6, 0.71, PLATE);
  b.flank([[h - 1.45, 1.85], [h - 0.3, 1.85], [h - 0.42, 2.65], [h - 1.45, 2.65]], GLASS, 0.014);
  b.patch(h - 1.55, h - 1.535, 1.15, 1.7, SEAM, 0.008);
  b.patch(h - 1.55, h - 1.535, 1.7, 2.75, SEAM, 0.008);
  b.patch(h - 1.45, h - 1.25, 1.6, 1.64, TRIM, 0.022);
  for (const s of [-1, 1]) {
    b.end(h + 0.014, 1, s * 0.72, s * 1.06, 0.62, 0.8, LAMP);
    b.m.beam([s * 1.18, 2.6, h - 0.25], [s * 1.4, 2.6, h - 0.1], 0.04, TRIM);
    b.box(h - 0.12, 0.12, 0.22, 1.85, 2.6, TRIM, s * 1.4);
    // Fuel tank and side skirts between the axles, mudguards over the driven wheels.
    b.box(h - 3.05, 0.9, 0.5, 0.5, 1, RIM, s * 0.95);
    b.box(h - 3.95, 1.1, 0.5, 1.03, 1.07, TRIM, s * 0.95);
    for (const y of [0.6, 0.85]) b.m.beam([s * 1.2, y, -2.6], [s * 1.2, y, h - 5.4], 0.09, C(0xb8bbbc));
    for (const z of [-2, 0, 1.8]) b.m.beam([s * 1.18, 0.55, z], [s * 1.1, 1.1, z], 0.06, TRIM);
    // Side marker lamps and the frame of the box.
    for (let i = 0; i < 5; i++) b.box(-7 + i * 2.8, 0.1, 0.02, 1.13, 1.18, AMBER, s * 1.262);
    for (const y of [1.12, 3.92]) b.box(-1.4, 12.62, 0.03, y - 0.04, y + 0.06, RIM, s * 1.262);
    for (let i = 0; i <= 9; i++) b.box(-7.65 + i * 1.389, 0.05, 0.014, 1.15, 3.9, C(0xc6c7c4), s * 1.255);
    b.end(-h - 0.016, -1, s * 0.75, s * 1.15, 0.72, 0.9, REAR);
    b.end(-h - 0.03, -1, s * 0.03, s * 1.18, 1.25, 3.8, C(0xe6e7e4));
    for (const x of [0.25, 0.5]) b.m.beam([s * x, 1.2, -h - 0.05], [s * x, 3.85, -h - 0.05], 0.03, RIM);
  }
  // Air deflector on the roof, frame, trailer.
  b.box(-1.45, 12.6, 2.5, 1.1, 3.98, C(0xdedfdc));
  b.box(-1, 13.2, 0.9, 0.75, 1.1, TRIM);
  b.box(-h + 0.06, 0.1, 2.4, 0.5, 0.92, TRIM);
  b.end(-h - 0.02, -1, -0.26, 0.26, 0.56, 0.67, city ? C(0xe8c92c) : PLATE);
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
