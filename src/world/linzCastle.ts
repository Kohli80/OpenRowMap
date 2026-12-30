import * as THREE from 'three';
import type { Landmark } from '../route/routeFormat';
import { Frame, panel, opening } from './greatChurches';
import type { Mesher, Ring, Vec3 } from './mesher';
import { SURFACE } from './surfaces';

// The Linzer Schloss: a plain, mighty block of four wings around two courtyards under one hipped roof, without towers;
// the south wing of 2009, a box of metal mesh over a storey of glass on the old wall; and the wall of the terrace above
// the Danube. Outlines from OpenStreetMap (w14039464, w35900994, w558571528), heights from the laser scan (DSM and DTM of
// the BEV, 1 m), storeys, axes of windows and colours from photographs.
// Only what the river shows has windows and fine parts; the courtyards and the sides to park and hill are plain.

const C = (hex: number) => new THREE.Color(hex);
const PLASTER = C(0xe9e4d8);
const TRIM = C(0xcfc8b8);
const FRAME = C(0xa9a090);
const TILES = C(0x8e5a4a);
const PANE = C(0x2c343a);
const BAR = C(0xc9c6bd);
const DARK = C(0x24211e);
const RUBBLE = C(0x8d8a84);
const METAL = C(0x9ba1a3);
const SEAM = C(0x7d8486);
const GLASS = C(0x5f7480);
const PIPE = C(0x6d5a50);

type Hole = Parameters<typeof panel>[7][number];

/** Metres along the front to the river from its west corner, metres behind it; heights are metres above the sea. */
type Spot = readonly [along: number, inland: number];
/** Length of the front to the river, of the one to the town, and of the western wing. */
export const FRONT = { river: 115, town: 55.2, west: 87.4 } as const;
/** Width of the wings to the river and to the town, and of the western one. */
const WIDE = 19.7;
const WEST = 14.2;
/** The wing between the courtyards: from and to these metres along the front, and how far it reaches. */
const CROSS = { from: 35.1, to: 44.7, end: 43.2 } as const;

/** Height of the roof where it meets the walls, its rise per metre, and how far it reaches beyond them. */
export const ROOF = { wall: 304.2, slope: 0.9, over: 0.5 } as const;
const SOFFIT = ROOF.wall - ROOF.slope * ROOF.over;
/** Top of the sloping foot at the corner above the river. */
const FOOT = 279.3;
const BURIED = 262;
/** Middle and height of the rows of windows, from the top. */
const ROWS = [[300.4, 2.2], [294.5, 2.2], [288.7, 2.2], [284, 1.5]] as const;
const COURSES = [297.7, 291.8, 286.2];
/** Axes of the windows: to the river counted from the corner at the town, to the town from that corner too. */
const RIVER_AXES = Array.from({ length: 22 }, (_, i) => 5.2 + i * 4.98);
const TOWN_AXES = [5.6, 11.4, 17.2, 22.6, 28.1, 42.4, 46.9, 51.2];
/** Axis of the Rudolfstor, with double windows above it. */
const GATE = 35.3;
/** The ground hides the lowest windows beyond this distance from the corner. */
const LOWEST_ROW = 50;

/** South wing: its outline and heights. The glass link in the courtyard cannot be seen from the river and is left out. */
const SOUTH: Spot[] = [[115.3, 63.9], [49.6, 84.3], [42.3, 86.1], [13.6, 87], [13.6, 64], [38.3, 64.2], [46.9, 58.2], [50.8, 56.7], [95, 56.7], [95, 54.8], [115.3, 54.8]];
const WING = { terrace: 293.1, box: 296.7, top: 302.8 } as const;

/** Wall of the terrace with its round bastion. */
const TERRACE: Spot[] = [[11.5, -37.6], [60.5, -28.8], [63.8, -27.8], [67, -25.6], [69, -22.4], [69.8, -19.3], [70.2, 0.2], [68, 0.2], [67.6, -18.8], [66.9, -21.7], [65.4, -24.1], [62.8, -25.9], [60, -26.6], [10.9, -35.3]];
const TERRACE_TOP = 289.3;

/** Appends the castle; fine parts near the viewer go to `detail`, `far` gets the same fronts without windows. */
export function appendLinzCastle(l: Landmark, opaque: Mesher, glass: Mesher, detail: Mesher, far?: Mesher): void {
  // Corners of the front to the river.
  const [west, north] = [l.rings[0][7], l.rings[0][11]];
  const n = Math.hypot(north[0] - west[0], north[1] - west[1]);
  const f = new Frame(west[0], west[1], (north[0] - west[0]) / n, (north[1] - west[1]) / n, 0);
  const L = FRONT.river;
  const flat = (pts: readonly Spot[]): Ring => pts.map(([u, v]) => {
    const [x, , z] = f.at(u, v, 0);
    return [x, z];
  });
  const as = (m: Mesher, surface: number, draw: () => void) => {
    const before = m.surface;
    m.surface = surface;
    draw();
    m.surface = before;
  };

  // The roof: every corner with its distance from the nearest wall, which gives its height.
  const o = ROOF.over;
  const [w, s, c] = [WIDE / 2, WEST / 2, (CROSS.to - CROSS.from) / 2];
  const at = (u: number, v: number, d: number): Vec3 => f.at(u, v, ROOF.wall + ROOF.slope * d);
  const eaves: Spot[] = [
    [-o, -o], [L + o, -o], [L + o, FRONT.town + o], [L - WIDE - o, FRONT.town + o], [L - WIDE - o, WIDE + o], [CROSS.to + o, WIDE + o], [CROSS.to + o, CROSS.end + o],
    [CROSS.from - o, CROSS.end + o], [CROSS.from - o, WIDE + o], [WEST + o, WIDE + o], [WEST + o, FRONT.west + o], [-o, FRONT.west + o],
  ];
  const [A, B, D, E, F, G, H, I, J, K, M, N] = eaves.map(([u, v]) => at(u, v, -o));
  const [p1, p2, p3] = [at(w, w, w), at(s, WIDE - s, s), at(s, FRONT.west - s, s)];
  const [p4, p5] = [at(L - w, w, w), at(L - w, FRONT.town - w, w)];
  const [p6, p7] = [at(CROSS.from + c, WIDE - c, c), at(CROSS.from + c, CROSS.end - c, c)];
  as(opaque, SURFACE.tiles, () => {
    for (const pts of [
      [A, B, p4, p1], [B, D, p5, p4], [D, E, p5], [E, F, p4, p5], [F, G, p6, p4], [p6, p1, p4], [J, K, p2, p1, p6],
      [G, H, p7, p6], [H, I, p7], [I, J, p6, p7], [K, M, p3, p2], [M, N, p3], [N, A, p2, p3], [A, p1, p2],
    ]) opaque.face(pts, [0, 1, 0], TILES);
  });
  opaque.cap([flat(eaves)], SOFFIT, TRIM, false);
  for (const from of [32, 78]) f.box(opaque, L - from, w, 1, 1.4, 311, 314.4, TRIM);

  // The fronts to the river and to the town, with windows near the viewer.
  const front = (centre: Spot, side: [number, number], length: number, cut: Hole[]) => {
    const outline: Array<[number, number]> = [[-length / 2, FOOT], [length / 2, FOOT], [length / 2, SOFFIT], [-length / 2, SOFFIT]];
    as(detail, SURFACE.plaster, () => panel(detail, f, ...centre, side, 0, outline, cut, PLASTER));
    if (far) as(far, SURFACE.plaster, () => panel(far, f, ...centre, side, 0, outline, [], PLASTER));
  };
  const river: Hole[] = [];
  for (const axis of RIVER_AXES) for (const [row, [y, h]] of ROWS.entries()) if (row < 3 || axis < LOWEST_ROW) river.push(pane(L / 2 - axis, y, 1.35, h));
  front([L / 2, 0], [0, -1], L, river);
  const town: Hole[] = [];
  for (const axis of TOWN_AXES) for (const [y, h] of ROWS) town.push(pane(axis - FRONT.town / 2, y, 1.35, h));
  for (const [y, h] of ROWS.slice(0, 2)) town.push(pane(GATE - FRONT.town / 2, y, 2.9, h));
  front([L, FRONT.town / 2], [1, 0], FRONT.town, town);
  // Hoods over the windows, string courses and the cornice.
  /** A block on one of the two fronts, `axis` metres from their common corner. */
  const onFront = (toRiver: boolean, axis: number, length: number, y0: number, y1: number, out: number, color: THREE.Color, m = detail) =>
    toRiver ? f.box(m, L - axis, -out / 2 + 0.1, length, out + 0.2, y0, y1, color) : f.box(m, L + out / 2 - 0.1, axis, out + 0.2, length, y0, y1, color);
  for (const [y, h] of ROWS) {
    const top = y + h / 2 + 0.3;
    for (const axis of RIVER_AXES) if (h > 2 || axis < LOWEST_ROW) onFront(true, axis, 2.2, top, top + 0.22, 0.28, FRAME);
    for (const axis of TOWN_AXES) onFront(false, axis, 2.2, top, top + 0.22, 0.28, FRAME);
  }
  for (const [y] of ROWS.slice(0, 2)) onFront(false, GATE, 3.8, y + 1.4, y + 1.62, 0.28, FRAME);
  for (const [y, h, out] of [...COURSES.map((v) => [v, 0.22, 0.1]), [SOFFIT - 0.55, 0.55, 0.3], [FOOT - 0.3, 0.45, 0.2]]) {
    // Around the corner in one piece each, which end where the other begins.
    f.box(detail, L / 2 + out / 2, -out / 2 + 0.1, L + out, out + 0.2, y, y + h, TRIM);
    f.box(detail, L + out / 2 - 0.1, FRONT.town / 2 + 0.1, out + 0.2, FRONT.town - 0.2, y, y + h, TRIM);
  }
  // Blocks of stone at the corner, long and short by turns.
  as(detail, SURFACE.stone, () => {
    for (let k = 0, y = FOOT + 0.25; y + 1.05 < SOFFIT - 0.5; k++, y += 1.12) {
      const [a, b] = k % 2 ? [2.2, 1.4] : [1.4, 2.2];
      f.box(detail, L + 0.07 - a / 2, b / 2 - 0.07, a, b, y, y + 1.04, TRIM);
    }
  });
  for (const axis of [27.6, 52.5, 72.4, 92.4]) onFront(true, axis, 0.16, FOOT, SOFFIT - 0.5, 0.16, PIPE);
  for (const axis of [14.3, 39]) onFront(false, axis, 0.16, FOOT, SOFFIT - 0.5, 0.16, PIPE);
  // Small dormers just above the eaves.
  as(detail, SURFACE.tiles, () => {
    const dormer = (u: number, v: number, along: Spot, up: Spot) => {
      const [d, half, high] = [1.3, 0.75, 0.75];
      const p = (a: number, b: number, y: number): Vec3 => at(u + along[0] * a + up[0] * b, v + along[1] * a + up[1] * b, y);
      const [left, right, back] = [p(-half, d, d), p(half, d, d), p(0, d + high / ROOF.slope, d + high / ROOF.slope)];
      const top = p(0, d, d + high / ROOF.slope);
      detail.face([left, right, top], f.dir(-up[0], -up[1]), DARK);
      detail.face([left, top, back], f.dir(-along[0], -along[1], 1), TILES);
      detail.face([right, top, back], f.dir(along[0], along[1], 1), TILES);
    };
    for (let i = 1; i < 21; i += 2) dormer(L - (RIVER_AXES[i] + 2.49), 0, [1, 0], [0, 1]);
  });

  // The foot of the corner, sloping outwards down to the ground.
  as(opaque, SURFACE.plaster, () => {
    const [end, side, out] = [60, 24, 1.1];
    const low: Spot[] = [[end, -out], [L + out, -out], [L + out, side], [end, side]];
    const high: Spot[] = [[end, 0], [L, 0], [L, side], [end, side]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const facing = f.dir([0, 1, 0, -1][i], [-1, 0, 1, 0][i]);
      opaque.face([f.at(...low[i], BURIED), f.at(...low[j], BURIED), f.at(...high[j], FOOT), f.at(...high[i], FOOT)], facing, PLASTER);
    }
    opaque.cap([flat(high)], FOOT, PLASTER);
    opaque.cap([flat(low)], BURIED, PLASTER, false);
  });
  for (const axis of [5.2, 10.2, 15.2]) {
    f.box(detail, L - axis, 0, 1.3, 1.3, 275.7, 277.2, FRAME);
    f.box(detail, L - axis, 0, 0.8, 1.4, 276, 276.9, DARK);
  }

  // The other walls, which face the courtyards and the park.
  const plan: Spot[] = [
    [0, 0], [L, 0], [L, FRONT.town], [L - WIDE, FRONT.town], [L - WIDE, WIDE], [CROSS.to, WIDE], [CROSS.to, CROSS.end], [CROSS.from, CROSS.end], [CROSS.from, WIDE],
    [WEST, WIDE], [WEST, FRONT.west], [0, FRONT.west],
  ];
  for (let i = 2; i < plan.length; i++) {
    const [a, b] = [plan[i], plan[(i + 1) % plan.length]];
    opaque.face([f.at(...a, FOOT), f.at(...b, FOOT), f.at(...b, SOFFIT), f.at(...a, SOFFIT)], f.dir(b[1] - a[1], a[0] - b[0]), PLASTER);
  }
  opaque.cap([flat(plan)], FOOT, PLASTER, false);

  // The Rudolfstor: an arch between pillars, a beam, and the coat of arms in the broken gable.
  as(detail, SURFACE.stone, () => {
    for (const q of [-2.4, 2.4]) {
      onFront(false, GATE + q, 1.3, 280, 286.3, 0.6, FRAME);
      detail.beam(f.at(L + 0.35, GATE + q * 1.4, 287.3), f.at(L + 0.35, GATE + q * 0.45, 288.7), 0.45, FRAME);
    }
    onFront(false, GATE, 6.6, 286.3, 287.3, 0.75, FRAME);
    onFront(false, GATE, 1.6, 287.3, 290, 0.45, FRAME);
    onFront(false, GATE, 0.7, 290, 290.8, 0.4, FRAME);
  });
  opening(detail, f, L, GATE, [1, 0], 0.05, 0, 1.7, 280, 285.7, 'round', DARK);

  // The south wing: old wall, a storey of glass set back on it, and the box of metal mesh that reaches beyond it.
  const south = flat(SOUTH);
  as(opaque, SURFACE.stone, () => opaque.prism([south], 272, WING.terrace, RUBBLE, TRIM, true));
  glass.walls([shrink(south, 2.2)], WING.terrace, WING.box, GLASS);
  as(opaque, SURFACE.sheet, () => opaque.prism([south], WING.box, WING.top, METAL, SEAM, true));
  for (const y of [298.2, 299.7, 301.2]) strips(detail, south, y, 0.1, 0.15, SEAM);
  strips(detail, shrink(south, 0.3), WING.terrace + 1.05, 0.1, 0.06, SEAM);
  // Towards the town the old plastered wall of the castle goes on below the glass, with two blind windows.
  f.box(detail, 115.35, 59.2, 0.7, 8.9, 272, WING.terrace - 0.05, PLASTER);
  for (const v of [57.3, 61.3]) for (const y of [285, 290.3]) f.box(detail, 115.7, v, 0.16, 1.7, y - 1.2, y + 1.2, FRAME);

  as(opaque, SURFACE.stone, () => opaque.prism([flat(TERRACE)], 266, TERRACE_TOP, RUBBLE, TRIM, true));
}

/**
 * A window for `panel`, `shift` metres from the middle of the wall: a frame of stone, the reveal, and panes with bars.
 */
export function pane(shift: number, y: number, width: number, height: number): Hole {
  const edge = 0.24;
  const deep = 0.22;
  const box = (e: number): Array<[number, number]> => [[shift - width / 2 - e, y - height / 2 - e], [shift + width / 2 + e, y - height / 2 - e], [shift + width / 2 + e, y + height / 2 + e], [shift - width / 2 - e, y + height / 2 + e]];
  const [outer, inner] = [box(edge), box(0)];
  return {
    outline: outer,
    fill(m, at, facing) {
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        m.face([at(...outer[i]), at(...outer[j]), at(...inner[j]), at(...inner[i])], facing, FRAME);
        const [a, b] = [at(...inner[i]), at(...inner[j])];
        const [c, d] = [at(...inner[j], -deep), at(...inner[i], -deep)];
        // Into the opening: from the edge towards the middle of the window.
        const middle = at(shift, y);
        m.face([a, b, c, d], [middle[0] - (a[0] + b[0]) / 2, middle[1] - (a[1] + b[1]) / 2, middle[2] - (a[2] + b[2]) / 2], FRAME);
      }
      const bars = width > 2 ? [-width / 2, -0.2, 0.2, width / 2] : [-width / 2, width / 2];
      const quad = (x0: number, x1: number, y0: number, y1: number, color: THREE.Color) =>
        m.face([at(shift + x0, y0, -deep), at(shift + x1, y0, -deep), at(shift + x1, y1, -deep), at(shift + x0, y1, -deep)], facing, color);
      const [y0, y1, cross] = [y - height / 2, y + height / 2, y + height * 0.18];
      if (bars.length > 2) quad(-0.2, 0.2, y0, y1, FRAME);
      for (let k = 0; k < bars.length; k += 2) {
        const [x0, x1] = [bars[k], bars[k + 1]];
        const mid = (x0 + x1) / 2;
        quad(mid - 0.05, mid + 0.05, y0, y1, BAR);
        for (const [p, q] of [[x0, mid - 0.05], [mid + 0.05, x1]]) {
          quad(p, q, y0, cross - 0.05, PANE);
          quad(p, q, cross - 0.05, cross + 0.05, BAR);
          quad(p, q, cross + 0.05, y1, PANE);
        }
      }
    },
  };
}

/** An outline moved inwards by `by` metres, or outwards by a negative figure. */
export function shrink(ring: Ring, by: number): Ring {
  const turn = Math.sign(ring.reduce((sum, [x, z], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * z, 0));
  const inward = ring.map(([x, z], i): [number, number] => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - x, bz - z);
    return [(-(bz - z) / len) * turn, ((bx - x) / len) * turn];
  });
  return ring.map(([x, z], i) => {
    const [a, b] = [inward[(i + ring.length - 1) % ring.length], inward[i]];
    const k = by / Math.max(0.4, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * k, z + (a[1] + b[1]) * k];
  });
}

/** Bars along the first and the last edge of an outline: the end of the south wing and its side to the town. */
function strips(m: Mesher, ring: Ring, y: number, high: number, out: number, color: THREE.Color): void {
  for (const i of [0, ring.length - 1]) {
    const [[x, z], [bx, bz]] = [ring[i], ring[(i + 1) % ring.length]];
    const len = Math.hypot(bx - x, bz - z);
    m.box((x + bx) / 2, (z + bz) / 2, (bx - x) / len, (bz - z) / len, len, out * 2, y, y + high, color);
  }
}
