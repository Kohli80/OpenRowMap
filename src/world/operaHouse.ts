import * as THREE from 'three';
import type { Mesher, Vec3 } from './mesher';
import { SURFACE } from './surfaces';

// Sydney Opera House (add-sydney-route). OpenStreetMap has its roofs only as flat outlines, so it gets a model of its
// own. As built, every shell is a pair of triangles cut from one and the same sphere: concrete ribs fan out from a foot
// on the podium to the ridge, covered with white tiles. Places are metres on the local plane of the route.

/** Radius of the sphere from which all shells are cut, and their thickness. */
const SPHERE = 75.2;
const THICK = 1;
/** Edges of the glass lie hidden this deep in the shells. */
const SUNK = 0.45;
const PODIUM = 12.5;

const TILES = new THREE.Color(0xf0ece0);
const SEAM = new THREE.Color(0xd3cbb8);
const INSIDE = new THREE.Color(0xb9b0a2);
const GRANITE = new THREE.Color(0xb89c88);
const PAVING = new THREE.Color(0xc4ab98);
/** The glass is tinted like topaz and looks dark bronze by day. */
const GLASS = new THREE.Color(0x4a3f33);

/** Outline of the podium. */
const OUTLINE: Array<[number, number]> = [
  [585.4, -453], [545.9, -462.4], [501.7, -472.9], [507.7, -498], [513.7, -523.1], [523, -562.3], [526.2, -575.8], [523.2, -591.6], [528, -610],
  [522.8, -611.2], [527.1, -629.8], [538, -632.5], [550.2, -634], [563.3, -633.1], [573.4, -630.7], [581.6, -627.8], [583.5, -617.2], [584.2, -608.7],
  [580.7, -608.2], [582.6, -594.1], [587.1, -592.9], [602, -612.6], [609.7, -612], [621, -608.6], [633.5, -601.4], [636.8, -597.6], [630.1, -568.9],
  [620.7, -555.6], [606.4, -496], [600.6, -473.4], [591.1, -475.6],
];
/** Where the broad steps lead up from the south, between its two ends. */
const STEPS: [[number, number], [number, number]] = [[501.7, -472.9], [585.4, -453]];

/** A pair of shells: along the axis of the hall and up, the tip and the back end of the ridge; the feet, `half` beside the axis. */
interface Shell {
  tip: [along: number, y: number];
  back: [along: number, y: number];
  foot: [along: number, half: number];
}

interface Hall {
  /** A point on the axis and its direction to the south. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** From north to south: those that look north, each reaching over the one before it, and last the one that looks south. */
  shells: Shell[];
  /** Whether the first shell has the great window over the water in front of it, and how far this reaches. */
  window: number;
}

function hall(x: number, z: number, dx: number, dz: number, window: number, shells: Shell[]): Hall {
  const l = Math.hypot(dx, dz);
  return { x, z, dx: dx / l, dz: dz / l, window, shells };
}

const HALLS: Hall[] = [
  // Concert Hall.
  hall(554, -606.7, -0.0353, 1, 11, [
    { tip: [-24.1, 46], back: [3.2, 25], foot: [-6, 24.2] },
    { tip: [0, 57], back: [23.7, 28], foot: [14.2, 26.6] },
    { tip: [17.9, 67], back: [63.5, 27], foot: [36.6, 24.9] },
    { tip: [100.5, 41], back: [65, 27], foot: [85.8, 15.2] },
  ]),
  // Joan Sutherland Theatre.
  hall(613.5, -589.6, -0.454, 1, 9, [
    { tip: [-18.9, 39.5], back: [4.5, 22.5], foot: [-2.4, 18.6] },
    { tip: [0, 48], back: [17.8, 25], foot: [11.8, 20.6] },
    { tip: [14.2, 56], back: [48.5, 24], foot: [29.8, 18.6] },
    { tip: [79.4, 34.5], back: [51, 24], foot: [66.5, 11.6] },
  ]),
  // Bennelong Restaurant.
  hall(526.8, -503.5, -0.24, 1, 0, [
    { tip: [-15.6, 25], back: [0, 17.5], foot: [-5.4, 10.6] },
    { tip: [27.2, 28.5], back: [0.6, 17.5], foot: [10.2, 13.8] },
  ]),
];

const RIBS = 10;
const STAGES = 9;
/** Rows of triangles from edge to edge of a glass wall. */
const PANES = 3;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => add([0, 0, 0], a, 1 / (Math.hypot(...a) || 1));

/** In the frame of a hall: x beside the axis, y up, z along it. */
interface Half {
  centre: Vec3;
  /** The point `t` of the way up (0 to 1) on the rib that meets the ridge at `r`, from the tip (0) to the back end (1), `deep` metres below the tiles. */
  at(r: number, t: number, deep?: number): Vec3;
}

/** One of the two halves of a shell, on the side s of the axis. */
function halfOf(shell: Shell, s: number): Half {
  const tip: Vec3 = [0, shell.tip[1], shell.tip[0]];
  const back: Vec3 = [0, shell.back[1], shell.back[0]];
  const foot: Vec3 = [s * shell.foot[1], PODIUM, shell.foot[0]];
  // Centre of the sphere through the three corners: over the middle of their circle, on the inner side.
  const [u, v] = [sub(back, tip), sub(foot, tip)];
  const n = cross(u, v);
  const nn = dot(n, n);
  const toMiddle = add(add([0, 0, 0], cross(v, n), dot(u, u) / (2 * nn)), cross(n, u), dot(v, v) / (2 * nn));
  const depth = Math.sqrt(SPHERE ** 2 - dot(toMiddle, toMiddle));
  const out = unit(n);
  const inward = out[0] * s + out[1] * 0.5 > 0 ? -1 : 1;
  const centre = add(add(tip, toMiddle), out, inward * depth);
  // The ridge is where the sphere meets the upright plane of the axis.
  const radius = Math.sqrt(SPHERE ** 2 - centre[0] ** 2);
  const angle = (p: Vec3) => Math.atan2(p[1] - centre[1], p[2] - centre[2]);
  const [a0, a1] = [angle(tip), angle(back)];
  const f = unit(sub(foot, centre));
  return {
    centre,
    at(r, t, deep = 0) {
      const a = a0 + (a1 - a0) * r;
      const ridge = unit([-centre[0], radius * Math.sin(a), radius * Math.cos(a)]);
      const w = Math.acos(Math.min(1, dot(f, ridge)));
      const way = add(add([0, 0, 0], f, Math.sin((1 - t) * w) / Math.sin(w)), ridge, Math.sin(t * w) / Math.sin(w));
      const p = add(centre, way, SPHERE - deep);
      // Both halves end at the plane between them.
      return [s * Math.max(0, s * p[0]), p[1], p[2]];
    },
  };
}

/** The podium with its band of windows towards the water, and the steps. */
function podium(m: Mesher, glass: Mesher): void {
  OUTLINE.forEach((p, i) => {
    const q = OUTLINE[(i + 1) % OUTLINE.length];
    const [dx, dz] = [q[0] - p[0], q[1] - p[1]];
    const glazed = (p[1] + q[1]) / 2 < -485 && Math.hypot(dx, dz) > 7;
    // The outline runs with the building on its left hand, seen from above with north up.
    const facing: Vec3 = [dz, 0, -dx];
    const mid: [number, number] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (inOutline(mid[0] + dz * 0.01, mid[1] - dx * 0.01)) facing[0] = -dz, facing[2] = dx;
    m.surface = SURFACE.concrete;
    for (const [y0, y1, color] of [[0, 6.4, GRANITE], [6.4, 8.8, glazed ? GLASS : GRANITE], [8.8, PODIUM, GRANITE]] as const) {
      (color === GLASS ? glass : m).face([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], facing, color);
    }
  });
  m.surface = SURFACE.concrete;
  m.cap([OUTLINE], PODIUM, PAVING);
  const [[ax, az], [bx, bz]] = STEPS;
  const length = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
  const count = 14;
  const deep = 2.1;
  for (let i = 0; i < count; i++) {
    const out = (i + 0.5) * deep;
    m.box((ax + bx) / 2 - uz * out, (az + bz) / 2 + ux * out, ux, uz, length, deep, 0, PODIUM - 0.62 * (i + 1), PAVING);
  }
}

function inOutline(x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
    const [[ax, az], [bx, bz]] = [OUTLINE[i], OUTLINE[j]];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

/** Appends the Opera House: roofs and podium to `plain`, its windows to `glass`. */
export function appendOperaHouse(plain: Mesher, glass: Mesher): void {
  podium(plain, glass);
  for (const h of HALLS) {
    const place = ([v, y, t]: Vec3): Vec3 => [h.x + h.dx * t - h.dz * v, y, h.z + h.dz * t + h.dx * v];
    const turn = ([v, y, t]: Vec3): Vec3 => [h.dx * t - h.dz * v, y, h.dz * t + h.dx * v];
    const face = (m: Mesher, pts: Vec3[], facing: Vec3, color: THREE.Color, normals?: Vec3[]) => m.face(pts.map(place), turn(facing), color, normals?.map(turn));
    /** A strip of faces between two lines with as many points. */
    const loft = (m: Mesher, a: Vec3[], b: Vec3[], facing: Vec3, color: THREE.Color) => {
      for (let i = 0; i + 1 < a.length; i++) {
        face(m, [a[i], a[i + 1], b[i + 1]], facing, color);
        face(m, [a[i], b[i + 1], b[i]], facing, color);
      }
    };
    /** Glass between two lines with as many points, shaded as one smooth surface that looks along `facing` on the whole; `across` counts the metres from bar to bar. */
    const glaze = (a: Vec3[], b: Vec3[], facing: Vec3, across: (p: Vec3) => number) => {
      const rows = Array.from({ length: PANES + 1 }, (_, k) => a.map((p, i) => add(p, sub(b[i], p), k / PANES)));
      const clampTo = (n: number, k: number) => Math.min(n, Math.max(0, k));
      // One side is out everywhere, also where the surface turns away from `facing`, as at the foot of a shell.
      let side = 0;
      for (let i = 0; i + 1 < a.length; i++) side += dot(cross(sub(a[i + 1], a[i]), sub(b[i], a[i])), facing) + dot(cross(sub(b[i + 1], b[i]), sub(b[i], a[i])), facing);
      const normalAt = (k: number, i: number): Vec3 | undefined => {
        const along = sub(rows[k][clampTo(a.length - 1, i + 1)], rows[k][clampTo(a.length - 1, i - 1)]);
        const n = cross(along, sub(b[i], a[i]));
        return Math.hypot(...n) < 1e-3 ? undefined : unit(add([0, 0, 0], n, side < 0 ? -1 : 1));
      };
      // Where both lines meet the surface has no direction of its own: take that of the nearest point.
      const normals = rows.map((row, k) => {
        const own = row.map((_, i) => normalAt(k, i));
        return own.map((n, i) => n ?? own.map((o, j) => ({ o, d: Math.abs(j - i) })).filter((c) => c.o).sort((c, d) => c.d - d.d)[0]?.o ?? unit(facing));
      });
      for (let k = 0; k < PANES; k++) {
        for (let i = 0; i + 1 < a.length; i++) {
          for (const corners of [[[k, i], [k, i + 1], [k + 1, i + 1]], [[k, i], [k + 1, i + 1], [k + 1, i]]]) {
            const pts = corners.map(([r, c]) => rows[r][c]);
            const own = corners.map(([r, c]) => normals[r][c]);
            glass.face(pts.map(place), turn(add(add(own[0], own[1]), own[2])), GLASS, own.map(turn), pts.map((p) => [across(p), p[1]]));
          }
        }
      }
    };
    const halves = h.shells.map((shell) => [-1, 1].map((s) => halfOf(shell, s)));
    halves.forEach((pair, k) => {
      const south = h.shells[k].tip[0] > h.shells[k].back[0];
      pair.forEach((half, side) => {
        const s = side ? 1 : -1;
        plain.surface = SURFACE.lacquer;
        for (let i = 0; i < RIBS; i++) {
          // Broad lids of tiles with a narrow seam between them.
          for (const [r0, r1, color] of [[i, i + 0.9, TILES], [i + 0.9, i + 1, SEAM]] as const) {
            for (let j = 0; j < STAGES; j++) {
              const [t0, t1] = [j / STAGES, (j + 1) / STAGES];
              const corners: Array<[number, number]> = j ? [[r0, t0], [r1, t0], [r1, t1], [r0, t1]] : [[r0, 0], [r1, t1], [r0, t1]];
              const pts = corners.map(([r, t]) => half.at(r / RIBS, t));
              const normals = pts.map((p) => unit(sub(p, half.centre)));
              face(plain, pts, normals[0], color, normals);
            }
          }
          for (let j = 0; j < STAGES; j++) {
            const [t0, t1] = [j / STAGES, (j + 1) / STAGES];
            const corners: Array<[number, number]> = j ? [[i, t0], [i + 1, t0], [i + 1, t1], [i, t1]] : [[i, 0], [i + 1, t1], [i, t1]];
            const pts = corners.map(([r, t]) => half.at(r / RIBS, t, THICK));
            face(plain, pts, sub(half.centre, pts[0]), INSIDE);
          }
        }
        // The rims at the mouth and at the back.
        for (const [r, dir] of [[0, south ? 1 : -1], [1, south ? -1 : 1]]) {
          const line = (deep: number) => Array.from({ length: STAGES + 1 }, (_, j) => half.at(r, j / STAGES, deep));
          loft(plain, line(0), line(THICK), [0, 0, dir], TILES);
        }
        // Behind the third shell its sides go on to the back of the one that looks south.
        if (k === halves.length - 1 && k > 0) {
          const edge = (q: Half) => Array.from({ length: STAGES + 1 }, (_, j) => q.at(1, j / STAGES));
          loft(plain, edge(half), edge(halves[k - 1][side]), [s, 0.6, 0], TILES);
          loft(plain, edge(half), edge(halves[k - 1][side]), [-s, -0.6, 0], INSIDE);
        }
        // Under a shell the glass runs down to the back of the lower one in front of it.
        if (k > 0 && !south) {
          const from = Array.from({ length: STAGES + 1 }, (_, j) => half.at(0.05, j / STAGES, SUNK));
          const to = Array.from({ length: STAGES + 1 }, (_, j) => halves[k - 1][side].at(0.97, j / STAGES, SUNK));
          // It runs inwards and north at once, so bars counted along both stand upright all over it.
          glaze(from, to, [0, 0.4, -1], (p) => s * p[0] + p[2]);
        }
      });
      plain.surface = -1;
      // The open mouths at both ends of the hall: glass that hangs from the shell, bulges out and stands on the podium.
      if (k > 0 && !south) return;
      const dir = south ? 1 : -1;
      const rim = [...Array.from({ length: STAGES + 1 }, (_, j) => pair[0].at(0.05, j / STAGES, SUNK)), ...Array.from({ length: STAGES }, (_, j) => pair[1].at(0.05, 1 - (j + 1) / STAGES, SUNK))];
      const reach = south ? 4 : h.window;
      const width = Math.max(...rim.map((p) => Math.abs(p[0])));
      const line = (out: number, y: number) => rim.map((p): Vec3 => {
        const round = 1 - (p[0] / width) ** 2;
        const front = h.shells[k].foot[0] + (h.shells[k].tip[0] - h.shells[k].foot[0]) * 0.62 * round;
        return [p[0], Math.min(p[1], y), p[1] <= y ? p[2] : front + dir * out * round];
      });
      const [kink, base] = [line(reach, PODIUM + 7), line(reach * 0.72, PODIUM)];
      glaze(rim, kink, [0, 0.5, dir], (p) => p[0]);
      glaze(kink, base, [0, 0, dir], (p) => p[0]);
    });
  }
}
