import * as THREE from 'three';
import type { Landmark } from '../route/routeFormat';
import { Frame, inset, panel, upright } from './greatChurches';
import { pane } from './linzCastle';
import type { Mesher, Ring, Vec3 } from './mesher';
import { SURFACE } from './surfaces';
import { wingRoof } from './wingRoof';

// Schloss Ottensheim on its rock above the Danube: the round tower with a lantern on its helm, the long wing behind it,
// the square tower with battlements and four turrets, a lower wing beside it, and the terrace with a garden house.
// Outlines from OpenStreetMap (w150385097, w1174016104), heights and places from the laser scan (DSM and DTM of the BEV, 1 m), windows,
// turrets and helms from photographs. The sides to the park in the north are plain.

const C = (hex: number) => new THREE.Color(hex);
const PLASTER = C(0xf0ede4);
const TRIM = C(0xd9d3c4);
const SLATE = C(0x54555a);
const HELM = C(0x4a4c52);
const COPPER = C(0x3f4a4a);
const DARK = C(0x363c42);
const RUBBLE = C(0xa8a294);
const BRICK = C(0x95604a);
const IRON = C(0x3a3d3f);

/** Metres above the sea. */
export const OTTENSHEIM = { eaves: 304.2, ridge: 308.8, westEaves: 305.3, westRidge: 311, square: 313.3, eavesRound: 310.8, helm: 318.6, tip: 324.4 } as const;
/** Middle and radius of the round tower. */
export const ROUND = { x: -9586, z: -951, radius: 4.8 } as const;
const BURIED = 276;

type Side = [number, number];

export function appendOttensheimCastle(l: Landmark, opaque: Mesher, detail: Mesher, far?: Mesher): void {
  const ring = l.rings[0];
  const H = OTTENSHEIM;
  const as = (surface: number, draw: () => void) => {
    opaque.surface = detail.surface = surface;
    if (far) far.surface = surface;
    draw();
    opaque.surface = detail.surface = -1;
    if (far) far.surface = -1;
  };
  /** Frame of the northern front, from its west corner; positive across is towards the river. */
  const long = Math.hypot(ring[2][0] - ring[0][0], ring[2][1] - ring[0][1]);
  const f = new Frame(ring[0][0], ring[0][1], (ring[2][0] - ring[0][0]) / long, (ring[2][1] - ring[0][1]) / long, 0);
  const spot = (u: number, v: number): [number, number] => {
    const [x, , z] = f.at(u, v, 0);
    return [x, z];
  };

  // Two bodies that meet inside the square tower.
  const [cutNorth, cutSouth] = [spot(20.5, 1.2), spot(20.5, 13.2)];
  const west: Ring = [ring[0], ring[1], cutNorth, cutSouth, ring[21], ring[22]];
  const corner: [number, number] = [-9583.2, -948.4];
  const east: Ring = [cutNorth, ring[2], ring[3], corner, ring[15], ring[16], ring[17], ring[18], ring[19], cutSouth];
  /** A wall from a to b with rows of windows: [height of the middle, width, height, number]. */
  const wall = (body: Ring, i: number, top: number, rows: ReadonlyArray<readonly [number, number, number, number]>) => {
    const [a, b] = [body[i], body[(i + 1) % body.length]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const turn = Math.sign(body.reduce((s, [x, z], k) => s + x * body[(k + 1) % body.length][1] - body[(k + 1) % body.length][0] * z, 0));
    const g = new Frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / length, (b[1] - a[1]) / length, 0);
    const side: Side = [0, -turn];
    const holes = rows.flatMap(([y, w, h, n]) => Array.from({ length: n }, (_, k) => pane((k - (n - 1) / 2) * (length / n), y, w, h)));
    as(SURFACE.plaster, () => {
      panel(holes.length ? detail : opaque, g, 0, 0, side, 0, upright(length / 2, BURIED, top), holes, PLASTER);
      if (far && holes.length) panel(far, g, 0, 0, side, 0, upright(length / 2, BURIED, top), [], PLASTER);
    });
    return { g, side, length };
  };
  const { eaves, westEaves } = H;
  // West body: the park side is plain; its end looks upstream, its front to the river.
  for (const i of [0, 1]) wall(west, i, westEaves, []);
  wall(west, 4, westEaves, [[302.2, 1.1, 1.5, 3], [298, 1.1, 1.4, 3]]);
  wall(west, 5, westEaves, [[302.2, 1.1, 1.5, 3], [298, 1.1, 1.4, 3]]);
  wall(west, 3, westEaves, []);
  // East body: the long front looks downstream, the end and the inner side to the river.
  wall(east, 0, eaves, []);
  wall(east, 1, eaves, [[301.4, 1.1, 1.6, 7], [297, 1, 1.3, 7]]);
  wall(east, 2, eaves, [[301.4, 1.1, 1.6, 6], [297, 1, 1.3, 6], [292.4, 0.9, 1.2, 4]]);
  wall(east, 3, eaves, [[301.4, 1.3, 2, 2], [297, 1, 1.3, 2], [292.2, 0.9, 1.2, 2]]);
  wall(east, 4, eaves, [[301.4, 1.1, 1.6, 6], [297, 1, 1.3, 6]]);
  wall(east, 5, eaves, []);
  wall(east, 6, eaves, []);
  wall(east, 7, eaves, [[301.6, 1.1, 1.5, 4], [297.6, 1, 1.4, 4]]);
  wall(east, 8, eaves, [[301.6, 1.1, 1.5, 4], [297.6, 1, 1.4, 4]]);
  as(SURFACE.tiles, () => {
    wingRoof(opaque, [west], westEaves, H.westRidge - westEaves, SLATE);
    wingRoof(opaque, [east], eaves, H.ridge - eaves, SLATE);
  });
  as(SURFACE.plaster, () => {
    for (const [body, y] of [[west, westEaves], [east, eaves]] as const) {
      opaque.cap([body], BURIED, PLASTER, false);
      body.forEach((a, i) => {
        const b = body[(i + 1) % body.length];
        const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
        detail.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / n, (b[1] - a[1]) / n, n, 0.5, y - 0.35, y + 0.12, TRIM);
      });
    }
  });

  // The square tower with its battlements, lancets towards the river and a round turret on every corner.
  const [cu, cv, half] = [20.6, 8.2, 6];
  const lancets = [-1.9, 1.9].map((s) => inset(s, 0.75, 300.2, 305.8, 'pointed', DARK, 6));
  as(SURFACE.plaster, () => {
    for (const side of [[0, 1], [0, -1], [1, 0], [-1, 0]] as Side[]) {
      const holes = side[1] === 1 ? [...lancets, inset(3.4, 0.4, 296.4, 298, 'round', DARK)] : side[0] ? [inset(0, 0.4, 308.4, 309.8, 'round', DARK)] : [];
      panel(detail, f, cu, cv, side, half, upright(half, BURIED, H.square), holes, PLASTER);
      if (far) panel(far, f, cu, cv, side, half, upright(half, BURIED, H.square), [], PLASTER);
    }
    opaque.cap([[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => spot(cu + a * half, cv + b * half))], H.square, PLASTER);
    const n = 9;
    const w = (2 * half) / n;
    for (let i = 1; i < n - 1; i++) {
      if (i % 2) continue;
      const s = (i - (n - 1) / 2) * w;
      for (const e of [-1, 1]) {
        f.box(opaque, cu + s, cv + e * (half - 0.25), w, 0.5, H.square - 0.05, H.square + 0.95, PLASTER);
        f.box(opaque, cu + e * (half - 0.25), cv + s, 0.5, w, H.square - 0.05, H.square + 0.95, PLASTER);
      }
    }
  });
  const turret = (x: number, z: number, y: number, r: number, high: number) => {
    as(SURFACE.plaster, () => opaque.lathe(x, z, y, [[0, 0], [1.3, r], [high, r], [high, r * 1.12], [high + 0.25, r * 1.12], [high + 0.25, 0]], 12, PLASTER, 0, false));
  };
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const [x, z] = spot(cu + a * half, cv + b * half);
    turret(x, z, 309, 0.95, 5.6);
    // An onion of copper with a ball and a needle.
    opaque.lathe(x, z, 314.8, [[0, 1], [0.35, 0.8], [0.8, 1.05], [1.3, 0.95], [1.8, 0.45], [2.2, 0.16], [2.6, 0.22], [2.8, 0.08], [4.1, 0]], 10, COPPER, 0, true);
  }

  // The round tower: a foot that widens, a frieze of arches, small windows under the eaves, helm, lantern and needle.
  const { x, z, radius: R } = ROUND;
  const circle = (r: number, n: number): Ring => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 2 * Math.PI) * r, z + Math.sin((i / n) * 2 * Math.PI) * r]);
  as(SURFACE.plaster, () => {
    opaque.lathe(x, z, BURIED, [[0, R + 1.6], [9, R + 0.7], [15, R], [H.eavesRound - BURIED, R]], 28, PLASTER, 0, true);
    opaque.cap([circle(R + 1.6, 28)], BURIED, PLASTER, false);
  });
  const around = (y0: number, y1: number, w: number, n: number, turn: number, out: number, color: THREE.Color) => {
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * 2 * Math.PI;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      detail.box(x + c * (R - 0.2), z + s * (R - 0.2), c, s, 0.4 + 2 * out, w, y0, y1, color);
    }
  };
  around(308.7, 309.7, 0.6, 10, 0.2, 0.05, DARK);
  around(306.6, 307, 1.9, 14, 0, 0.12, TRIM);
  around(305.9, 306.7, 0.3, 14, Math.PI / 14, 0.12, TRIM);
  for (const [y, turn] of [[301.5, 0.35], [296.4, 0.9], [290.6, 0.6]]) {
    around(y - 1, y + 1, 1.5, 5, turn, 0.05, TRIM);
    around(y - 0.75, y + 0.75, 1, 5, turn, 0.1, DARK);
  }
  as(SURFACE.tiles, () => {
    const turn = Math.PI / 16;
    opaque.lathe(x, z, H.eavesRound, [[0, R + 0.75], [1.3, R - 0.35], [H.helm - H.eavesRound, 1.25]], 16, HELM, turn, true);
    opaque.cap([circle(R + 0.72, 16).map(([px, pz]) => [x + (px - x) * Math.cos(turn) - (pz - z) * Math.sin(turn), z + (px - x) * Math.sin(turn) + (pz - z) * Math.cos(turn)])], H.eavesRound, TRIM, false);
    opaque.lathe(x, z, H.helm + 1.8, [[0, 0], [0.01, 1.6], [0.5, 1.2], [H.tip - H.helm - 1.8, 0]], 8, HELM, 0, false);
  });
  // The open lantern.
  opaque.lathe(x, z, H.helm - 0.1, [[0, 1.3], [0.35, 1.3], [0.35, 0]], 8, HELM);
  opaque.lathe(x, z, H.helm, [[0, 0.55], [1.85, 0.55]], 8, DARK);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * 2 * Math.PI;
    detail.box(x + Math.cos(a) * 1.05, z + Math.sin(a) * 1.05, Math.cos(a), Math.sin(a), 0.2, 0.2, H.helm + 0.2, H.helm + 1.85, HELM);
  }
  detail.beam([x, H.tip - 0.3, z], [x, H.tip + 2.6, z], 0.1, IRON);
  // Small dormers around the helm.
  for (let i = 0; i < 4; i++) {
    const a = 0.6 + (i * Math.PI) / 2;
    detail.box(x + Math.cos(a) * 3.6, z + Math.sin(a) * 3.6, Math.cos(a), Math.sin(a), 1.4, 0.8, 312.6, 313.6, HELM);
  }

  // The slim round turret on the corner towards the river, with a pointed cap, and a balcony beside it.
  const [tx, tz] = ring[15];
  turret(tx, tz, 295.6, 1.15, 9.3);
  as(SURFACE.tiles, () => opaque.lathe(tx, tz, 305.1, [[0, 0], [0.01, 1.5], [3.4, 0]], 12, HELM, 0, false));
  detail.beam([tx, 308.3, tz], [tx, 310.4, tz], 0.08, IRON);
  const end = new Frame((corner[0] + tx) / 2, (corner[1] + tz) / 2, (corner[0] - tx) / Math.hypot(corner[0] - tx, corner[1] - tz), (corner[1] - tz) / Math.hypot(corner[0] - tx, corner[1] - tz), 0);
  end.box(detail, -2.4, 0.5, 3, 1.6, 299.7, 299.95, TRIM);
  end.box(detail, -2.4, 1.25, 3, 0.08, 299.95, 300.9, IRON);

  // Loggia of arches in the corner of the court, before the long wing.
  const porch = new Frame(-9607.6, -974.6, 0.48, 0.877, 0);
  as(SURFACE.plaster, () => {
    for (const side of [[0, 1], [1, 0], [-1, 0]] as Side[]) {
      const [reach, out] = side[1] ? [5.5, 1.8] : [1.8, 5.5];
      const holes = side[1] ? [300, 295.6].flatMap((y) => [-3.6, -1.2, 1.2, 3.6].map((s) => inset(s, 0.85, y - 0.6, y + 2.2, 'round', DARK))) : [];
      panel(detail, porch, 0, 0, side, out, upright(reach, BURIED, 303), holes, PLASTER);
      if (far) panel(far, porch, 0, 0, side, out, upright(reach, BURIED, 303), [], PLASTER);
    }
  });
  as(SURFACE.tiles, () => {
    const p = (u: number, v: number, y: number): Vec3 => porch.at(u, v, y);
    opaque.face([p(-5.7, 2, 303), p(5.7, 2, 303), p(5.7, -2.2, 304.4), p(-5.7, -2.2, 304.4)], [0, 1, 0], SLATE);
    opaque.face([p(-5.7, 2, 303), p(5.7, 2, 303), p(5.7, -2.2, 303), p(-5.7, -2.2, 303)], [0, -1, 0], TRIM);
    for (const s of [-5.7, 5.7]) opaque.face([p(s, 2, 303), p(s, -2.2, 303), p(s, -2.2, 304.4)], porch.dir(Math.sign(s), 0), TRIM);
  });

  // The garden house on its high foot, and the wall of the terrace with battlements beside it.
  const house: Ring = [[-9637.86, -964.43], [-9619.84, -970.29], [-9616.57, -964.83], [-9616.46, -960.77], [-9618.46, -959.96], [-9622.28, -950.09], [-9634.68, -954.81]];
  const top = 294.9;
  for (let i = 0; i < house.length; i++) wall(house, i, top, [0, 2, 3].includes(i) ? [] : [[292.4, 1.1, 2.4, i === 5 ? 3 : 2]]);
  as(SURFACE.plaster, () => {
    opaque.cap([house], top, TRIM);
    opaque.cap([house], BURIED, PLASTER, false);
  });
  const line: Ring = [spot(20.5, 35), spot(31, 40.5), spot(43, 42.5), spot(48.5, 45.5)];
  as(SURFACE.stone, () => {
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [dx, dz] = [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
      opaque.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, dx, dz, n + 0.5, 0.8, BURIED, 290.2, RUBBLE);
      for (let s = 0.6; s < n; s += 1.9) detail.box(a[0] + dx * s, a[1] + dz * s, dx, dz, 1, 0.7, 290.15, 290.9, RUBBLE);
    }
  });

  // Chimneys.
  for (const [px, pz, y] of [[-9601, -984.5, 310.4], [-9594.5, -965, 310.3], [-9591.5, -957.5, 310.3], [-9641, -983, 312]]) {
    f.box(opaque, (px - f.x) * f.ux + (pz - f.z) * f.uz, (pz - f.z) * f.ux - (px - f.x) * f.uz, 0.9, 1.3, y - 6, y, BRICK);
  }
}
