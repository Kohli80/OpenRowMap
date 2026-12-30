import * as THREE from 'three';
import type { Landmark } from '../route/routeFormat';
import { LENTOS_GRID } from './lentos';
import type { Mesher, Ring, Vec3 } from './mesher';
import { SURFACE } from './surfaces';

// The Brucknerhaus in Linz: a foyer of glass, two storeys high, that follows a third of a circle towards the Danube, and
// behind it the closed hall with ribs of bronze. The front of the outline in OpenStreetMap (w13978207) lies within 0.3 m
// on a circle; heights and the hall are read off the laser scan (DSM and DTM of the BEV, 1 m), posts, storeys and terraces
// off photographs. The sides to park and street are plain walls. What shows behind the glass comes from its material
// (arsElectronica.ts).

const C = (hex: number) => new THREE.Color(hex);
const PANE = C(0x3c4446);
const BRONZE = C(0x7d6653);
const FASCIA = C(0x8d7561);
const POST = C(0xa98f6e);
const HALL = C(0x6f5f52);
const RIB = C(0x8a7767);
const ROOF = C(0x8b8b86);
const DARK = C(0x262524);
const CONCRETE = C(0xaaa79f);

/** Middle and radius of the front, and its ends as angles (from east over south, radians), from downstream to upstream. */
export const CIRCLE = { x: -750.28, z: 1200.89, radius: 62.35, from: -1.488, to: -3.58 } as const;
/** Metres above the sea: ground, floor of the foyer, bar between its rows of panes, roof edge from and to, top of the hall. */
export const HEIGHTS = { ground: 257.5, floor: 260.2, bar: 263.5, edge: 270.1, roof: 271.9, hall: 276.9 } as const;
const BURIED = 254;
/** Panes along the front; every other post stands in front of a column inside. */
const PANES = 40;
/** The hall: a part of a smaller circle, closed by three straight walls. */
const HALL_ARC = { radius: 51.2, from: -1.853, to: -3.245 } as const;
const HALL_BACK: Ring = [[-764, 1205], [-752.6, 1189.2]];
/** Terraces with stairs down to the park, from and to these angles. */
const TERRACES = [[-1.6, -1.83], [-2.72, -3.02]] as const;

/** In the grid of the glass, rows of the foyer begin here; both directions count in metres. */
export const FOYER_GRID = 200;

export function appendBrucknerhaus(l: Landmark, opaque: Mesher, glow: Mesher, detail: Mesher): void {
  const { x: cx, z: cz, radius: R, from, to } = CIRCLE;
  const { ground, floor, bar, edge, roof, hall } = HEIGHTS;
  const on = (a: number, r: number, y: number): Vec3 => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  const flat = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  const arc = (r: number, a0: number, a1: number, n: number): Ring => Array.from({ length: n + 1 }, (_, i) => flat(a0 + ((a1 - a0) * i) / n, r));
  const as = (surface: number, draw: () => void) => {
    opaque.surface = detail.surface = surface;
    draw();
    opaque.surface = detail.surface = -1;
  };
  /** A smooth wall along a circle, seen from outside from left to right. */
  const bend = (m: Mesher, r: number, a0: number, a1: number, n: number, y0: number, y1: number, color: THREE.Color, grid = false) => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [i, i + 1].map((k) => a0 + ((a1 - a0) * k) / n);
      const [na, nb]: Vec3[] = [[Math.cos(a), 0, Math.sin(a)], [Math.cos(b), 0, Math.sin(b)]];
      const [s0, s1] = [a, b].map((k) => LENTOS_GRID + Math.abs(k - a0) * r);
      const [t0, t1] = [y0, y1].map((y) => FOYER_GRID + y - floor);
      m.face([on(a, r, y0), on(b, r, y0), on(b, r, y1), on(a, r, y1)], [na[0] + nb[0], 0, na[2] + nb[2]], color, [na, nb, nb, na], grid ? [[s0, t0], [s1, t0], [s1, t1], [s0, t1]] : undefined);
    }
  };
  /** The straight walls behind the front: the corners of the map that do not lie on the circle. */
  const back: Ring = l.rings[0].slice(4, 6);
  const outline = (r: number, n: number): Ring => [...arc(r, from, to, n), flat(to, R), ...[...back].reverse(), flat(from, R)];
  const behind = (y0: number, y1: number, color: THREE.Color) => {
    const pts = [flat(to, R), ...[...back].reverse(), flat(from, R)];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [[ax, az], [bx, bz]] = [pts[i], pts[i + 1]];
      opaque.face([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [az - bz, 0, bx - ax], color);
    }
  };

  // The foyer: its glass, posts and the bar between the two rows of panes, over a dark storey set back in its shade.
  bend(glow, R, from, to, PANES, floor, edge, PANE, true);
  bend(opaque, R - 0.6, from, to, PANES, BURIED, floor - 0.5, DARK);
  as(SURFACE.concrete, () => opaque.prism([outline(R + 0.5, PANES)], floor - 0.5, floor, CONCRETE, CONCRETE, true));
  for (let i = 0; i <= PANES; i++) {
    const a = from + ((to - from) * i) / PANES;
    const [x, z] = flat(a, R + 0.08);
    detail.box(x, z, Math.cos(a), Math.sin(a), 0.3, i % 2 ? 0.14 : 0.24, floor, edge, POST);
  }
  bend(detail, R + 0.12, from, to, PANES, bar - 0.12, bar + 0.12, POST);
  bend(detail, R + 0.12, from, to, PANES, floor, floor + 0.35, POST);
  // The edge of the roof reaches beyond the glass.
  as(SURFACE.sheet, () => {
    opaque.cap([outline(R + 0.9, PANES)], edge, FASCIA, false);
    bend(opaque, R + 0.9, from, to, PANES, edge, roof, FASCIA);
    behind(floor, roof, BRONZE);
  });
  // Short returns where the straight walls begin: of the roof edge, and of the storey set back below.
  for (const [r0, r1, y0, y1, color, out] of [[R, R + 0.9, edge, roof, FASCIA, 1], [R - 0.6, R, BURIED, floor - 0.5, DARK, -1]] as const) {
    for (const [a, turn] of [[from, out], [to, -out]]) opaque.face([on(a, r0, y0), on(a, r1, y0), on(a, r1, y1), on(a, r0, y1)], [-Math.sin(a) * turn, 0, Math.cos(a) * turn], color);
  }
  behind(BURIED, floor - 0.5, DARK);
  opaque.cap([outline(R + 0.9, PANES)], roof, ROOF);

  // The hall with its ribs.
  const body: Ring = [...arc(HALL_ARC.radius, HALL_ARC.from, HALL_ARC.to, 30), ...HALL_BACK];
  as(SURFACE.sheet, () => {
    bend(opaque, HALL_ARC.radius, HALL_ARC.from, HALL_ARC.to, 30, roof, hall, HALL);
    const pts = body.slice(30);
    pts.push(body[0]);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [[ax, az], [bx, bz]] = [pts[i], pts[i + 1]];
      opaque.face([[ax, roof, az], [bx, roof, bz], [bx, hall, bz], [ax, hall, az]], [az - bz, 0, bx - ax], HALL);
    }
  });
  opaque.cap([body], hall, ROOF);
  const ribs = 72;
  for (let i = 0; i <= ribs; i++) {
    const a = HALL_ARC.from + ((HALL_ARC.to - HALL_ARC.from) * i) / ribs;
    const [x, z] = flat(a, HALL_ARC.radius);
    detail.box(x, z, Math.cos(a), Math.sin(a), 0.44, 0.3, roof, hall - 0.25, RIB);
  }
  detail.prism([[...arc(HALL_ARC.radius + 0.25, HALL_ARC.from, HALL_ARC.to, 30), ...arc(HALL_ARC.radius - 0.2, HALL_ARC.to, HALL_ARC.from, 30)]], hall - 0.3, hall + 0.05, FASCIA, FASCIA, true);

  // Terraces at the floor of the foyer, with wide stairs down.
  as(SURFACE.concrete, () => {
    for (const [a0, a1] of TERRACES) {
      const step = (r0: number, r1: number, y: number) => opaque.prism([[...arc(r0, a0, a1, 6), ...arc(r1, a1, a0, 6)]], BURIED, y, CONCRETE, CONCRETE);
      step(R - 0.3, 66.5, floor - 0.02);
      for (let k = 1; k < 6; k++) step(66.5 + (k - 1) * 1.1, 66.5 + k * 1.1, floor - 0.02 - (k * (floor - ground)) / 6);
    }
  });
}
