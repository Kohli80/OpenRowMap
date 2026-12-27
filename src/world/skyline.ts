import * as THREE from 'three';
import type { Mesher, Ring, Vec3 } from './mesher';
import { appendTube } from './shipLoft';
import { along, band, grown, skin } from './towerShapes';

// The towers that stand over the Botanic Garden when one looks from Farm Cove: Sydney Tower, Chifley Tower and Aurora
// Place. Places and outlines come from OpenStreetMap (its parts are left out of the route by `drop`), heights and shapes
// from photographs, most of them taken from the east like the view from the boat.

const C = (hex: number) => new THREE.Color(hex);
const GOLD = C(0xd3a243);
const WINDOW = C(0x2a2c2c);
const BOWL = C(0x3a332d);
const SHAFT = C(0x74503b);
const WHITE = C(0xe6e7e3);
const CABLE = C(0xc9cbc8);
const STONE = C(0xe8d6ca);
const STONE_ROOF = C(0xb7a89c);
const BLUE = C(0x55789a);
const DARK = C(0x2a3135);
const MILK = C(0xa9bfcb);
const TERRACOTTA = C(0xb4603f);

/** Sydney Tower: golden turret on a slim shaft, which a net of cables holds upright. */
export function appendSydneyTower(plain: Mesher): void {
  const [x, z] = [-5.2, 945.5];
  const round = (y0: number, profile: Array<[number, number]>, color: THREE.Color, smooth = true) => plain.lathe(x, z, y0, profile, 28, color, 0, smooth);
  round(30, [[0, 3.6], [206, 3.6]], SHAFT);
  for (const y of [150, 195]) round(y, [[0, 3.4], [0, y > 160 ? 5 : 7.2], [1.2, y > 160 ? 5 : 7.2], [1.2, 3.4]], CABLE, false);
  // The cables run crosswise from the roof below over two rings to the turret.
  const levels: Array<[y: number, r: number]> = [[44, 13], [150.6, 6.9], [195.6, 4.7], [236, 8]];
  const lines = 20;
  for (const s of [-1, 1]) for (let i = 0; i < lines; i++) for (let k = 0; k + 1 < levels.length; k++) {
    const at = (l: number): Vec3 => {
      const a = ((i + s * l * 1.5) / lines) * 2 * Math.PI;
      return [x + Math.cos(a) * levels[l][1], levels[l][0], z + Math.sin(a) * levels[l][1]];
    };
    plain.beam(at(k), at(k + 1), 0.22, CABLE, false);
  }
  // Turret: dark bowl, four storeys with windows, widening upwards, a gallery round their roof.
  const wide = (y: number) => 13 + ((y - 239) / 17) * 1.7;
  round(231, [[0, 3.3], [0.4, 6.5], [4, 11.2], [8, wide(239)]], BOWL);
  for (let i = 0; i < 4; i++) {
    const y = 239 + i * 4.25;
    round(y, [[0, wide(y)], [2.2, wide(y + 2.2)]], GOLD);
    round(y + 2.2, [[0, wide(y + 2.2)], [2.05, wide(y + 4.25)]], WINDOW);
  }
  round(256, [[0, 14.7], [0, 15.4], [1.5, 15.4], [1.5, 14.6], [1.4, 0]], GOLD, false);
  // Upper drum with its flaring rim, spire and aerials.
  round(257.3, [[0, 8.4], [7.2, 8.4], [7.2, 7.2], [9.2, 7.2]], GOLD, false);
  round(266.5, [[0, 7.2], [1, 8.5], [4.6, 8.5], [4.61, 0]], GOLD, false);
  round(271, [[0, 1.8], [6, 0.9], [22, 0.75], [22, 1.7], [23, 1.7], [23, 0.6], [27, 0.6], [27, 1.3], [27.6, 1.3], [27.6, 0.35], [38, 0.12], [38, 0]], WHITE, false);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 2 * Math.PI;
    plain.beam([x + Math.cos(a) * 7, 270.9, z + Math.sin(a) * 7], [x + Math.cos(a) * 7, 274 + (i % 3) * 1.6, z + Math.sin(a) * 7], 0.25, WHITE);
  }
}

/** North side of the stone tower of Chifley Tower, from west to east. */
const NORTH: Ring = [[243.1, 381.7], [245.3, 382.1], [248.8, 382.5], [250.9, 382.8], [259.4, 383.8], [261.5, 384.1], [264.1, 384.4], [266.3, 384.7]];

/** Chifley Tower: pale stone with a crown of steps and a spire, before it a curved wall of blue glass above a colonnade. */
export function appendChifleyTower(glass: Mesher, windows: Mesher, plain: Mesher): void {
  const block = (ring: Ring, y0: number, y1: number) => {
    skin(windows, [{ ring, y: () => y0 }, { ring, y: () => y1 }], STONE);
    plain.cap([ring], y1, STONE_ROOF);
    band(plain, ring, y1 - 2.2, y1 - 0.8, 0.5, STONE);
  };
  // Foot, lower part at the west with its round corner, main tower, its higher north end.
  block([[266.3, 384.7], ...NORTH.slice(0, -1).reverse(), [243.2, 384.7], [242.7, 389.4], [238.5, 388.9], [233.4, 425.2], [232.8, 430.2], [258.3, 433.7], [256.1, 452.1], [268.6, 453.6], [271.1, 435.3], [272, 426.9], [273.8, 412.5], [274.7, 405.5], [276.1, 394.3], [273, 393.9], [273.6, 388.3], [268.7, 387.6], [266, 387.1]], 0, 78);
  block([[243.2, 384.7], [237.9, 384.2], [223.9, 411.4], [226.7, 412.7], [225.3, 413.2], [224.1, 414.1], [223.2, 415.6], [223, 417.5], [223.5, 419.1], [224.8, 420.3], [226.3, 421.2], [228.1, 421.3], [229.6, 420.8], [228.5, 423.2], [233.4, 425.2], [245, 424], [247, 388]], 0, 137);
  const east: Ring = [[266, 387.1], [268.7, 387.6], [270, 403]];
  block([...NORTH, ...east, [264, 404.5], [260.9, 429.6], [238.1, 426.8], [242.7, 389.4], [243.2, 384.7]], 78, 190);
  block([...NORTH, ...east, [241.5, 400], [242.7, 389.4], [243.2, 384.7]], 190, 202);
  // Tall window bay up the east side.
  glass.box(269, 394.5, 0, 1, 7, 2, 79, 184, BLUE);
  // The curved glass front and the columns below it.
  const front: Ring = [[262, 402], [271.4, 402.4], [274, 407], [275.3, 412.5], [275.4, 418.5], [274.4, 424.5], [272.4, 430.5], [269.8, 435.2], [258.3, 433.7], [232.8, 430.2], [233.4, 425.2], [246, 420]];
  const back = grown(front, -2.6);
  skin(glass, [{ ring: back, y: () => 78 }, { ring: back, y: () => 85 }], DARK);
  for (const p of along(front, 5)) if (p.outX > 0.2 || p.outZ > 0.5) plain.box(p.x - p.outX * 1.1, p.z - p.outZ * 1.1, p.outX, p.outZ, 1.3, 1.3, 77.9, 85.2, STONE);
  skin(glass, [{ ring: front, y: () => 85 }, { ring: front, y: () => 183 }], BLUE);
  plain.cap([front], 183, STONE_ROOF);
  plain.cap([front], 85, STONE_ROOF, false);
  for (let y = 85.1; y < 180; y += 8.1) band(plain, front, y, y + 0.8, 0.35, WHITE);
  // Crown: steps of glass with pale edges south of a stone pylon that carries the mast.
  [[8.6, 5.6, 202, 206.4], [7.6, 4.8, 206.4, 210], [6.6, 4, 210, 213.4]].forEach(([w, d, y0, y1]) => {
    const ring: Ring = [[255 - w, 394 - d], [255 + w, 394 - d], [255 + w, 394 + d], [255 - w, 394 + d]];
    skin(glass, [{ ring, y: () => y0 }, { ring, y: () => y1 }], C(0x7fa0a6));
    plain.cap([ring], y1, WHITE);
    band(plain, ring, y1 - 1.5, y1 - 0.7, 0.6, WHITE);
  });
  for (const [w, y0, y1] of [[4.4, 201.9, 214], [3.4, 214, 220], [2.4, 220, 225.5], [1.3, 225.5, 229]]) plain.box(255, 389.6, 1, 0, w * 2, w * 1.8, y0, y1, STONE);
  appendTube(plain, [255, 228.9, 389.6], [255, 244, 389.6], 0.75, 0.2, WHITE);
}

/** Aurora Place: two milky glass skins like sails, the western one rising above the roof to a point at the north; a mast before it. */
export function appendAuroraPlace(glass: Mesher, plain: Mesher): void {
  const outline: Ring = [[278.4, 347.9], [282.2, 334.5], [285, 320.8], [287.2, 314], [288.1, 308.3], [287.9, 300.9], [287.5, 293.5], [286.6, 286.6], [285.8, 283.7], [275.3, 287.2], [273.1, 287.5], [270.9, 286.6], [266, 283.5], [263.1, 282], [259, 286.6], [256.8, 292.6], [255.1, 299.6], [253.8, 307.5], [253.2, 314.4], [252, 322], [252, 326.8], [253.2, 331.4], [255.6, 336.9], [259, 340.9], [262.2, 343.9], [265, 341], [268.3, 340.5], [271, 342.6], [274.5, 345.6]];
  // The south end leans out on its way up, the east side a little.
  const roof = 160;
  const lean = (y: number): Ring => outline.map(([x, z]) => {
    const k = (y / roof) ** 1.3;
    return [x + (x > 276 ? 1.6 * k : 0), z + 7 * k * Math.max(0, (z - 312) / 36)];
  });
  skin(glass, Array.from({ length: 9 }, (_, i) => ({ ring: lean(i * 20), y: () => i * 20 })), MILK);
  const top = lean(roof);
  plain.cap([top], roof, WHITE);
  band(plain, top, roof - 1.4, roof - 0.15, 0.7, WHITE);

  // The western sail: a skin of its own before the wall, taller towards the north.
  const west = outline.slice(13, 25);
  const height = (z: number) => 188 - 29 * (Math.max(0, z - 282) / 62) ** 0.85;
  const at = (i: number, out: number): [number, number] => {
    const [a, b] = [west[Math.max(0, i - 1)], west[Math.min(west.length - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Out to the west: to the right of the way from north to south.
    return [west[i][0] - ((b[1] - a[1]) / l) * out, west[i][1] + ((b[0] - a[0]) / l) * out];
  };
  const [outer, inner] = [west.map((_, i) => at(i, 1.7)), west.map((_, i) => at(i, 0.6))];
  const shell: Ring = [...outer, ...inner.slice().reverse()];
  const n = west.length;
  const rise = (i: number) => height(west[i < n ? i : 2 * n - 1 - i][1]);
  skin(glass, [{ ring: shell, y: () => 0 }, { ring: shell, y: () => 150 }, { ring: shell, y: rise }], MILK);
  for (let i = 0; i + 1 < n; i++) {
    plain.face([[outer[i][0], rise(i), outer[i][1]], [outer[i + 1][0], rise(i + 1), outer[i + 1][1]], [inner[i + 1][0], rise(i + 1), inner[i + 1][1]], [inner[i][0], rise(i), inner[i][1]]], [0, 1, 0], WHITE);
    // Struts between the sail and the roof.
    if (i < 8) plain.beam([inner[i][0], rise(i) - 2, inner[i][1]], [inner[i][0] + 7, roof - 0.1, inner[i][1] + 1], 0.4, WHITE);
  }

  // The white vaulted roof between the skins, highest at the north-west.
  const [rows, steps] = [6, 6];
  const vault = (r: number, k: number): Vec3 => {
    const [t, u] = [r / rows, k / steps];
    const z = 292 + t * 46;
    const [xe, xw] = [286.5 - 6.5 * t ** 2, 257.5 - 2 * Math.sin(t * Math.PI)];
    return [xe + (xw - xe) * u, roof - 0.05 + (12.5 - 7.5 * t) * Math.sin((u * Math.PI) / 2), z];
  };
  const foot = (p: Vec3): Vec3 => [p[0], roof - 0.05, p[2]];
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < steps; k++) {
      const [a, b, c, d] = [vault(r, k), vault(r, k + 1), vault(r + 1, k + 1), vault(r + 1, k)];
      plain.face([a, b, c], [0.3, 1, 0], WHITE);
      plain.face([a, c, d], [0.3, 1, 0], WHITE);
    }
    const [a, b] = [vault(r, steps), vault(r + 1, steps)];
    plain.face([foot(a), foot(b), b, a], [-1, 0, 0], WHITE);
  }
  for (const [r, d] of [[0, -1], [rows, 1]]) for (let k = 0; k < steps; k++) {
    const [a, b] = [vault(r, k), vault(r, k + 1)];
    plain.face(k ? [foot(a), foot(b), b, a] : [a, foot(b), b], [0, 0, d], DARK);
  }

  // At the north end a strip of terracotta, blades across the recess, and the mast.
  plain.box(287.4, 289, 0, 1, 2.6, 2.6, 0, roof - 1.6, TERRACOTTA);
  for (let y = 12; y < roof - 4; y += 4) plain.beam([286.2, y, 283.2], [275.2, y, 286.6], 0.5, C(0x8d9698));
  appendTube(plain, [290.2, 118, 291.5], [290.2, 218, 291.5], 0.6, 0.16, WHITE);
  for (const y of [122, 140, 157]) plain.beam([290.2, y, 291.5], [287.6, y, 291.5], 0.45, WHITE);
}

/** All three towers. */
export function appendSkyline(glass: Mesher, windows: Mesher, plain: Mesher): void {
  appendSydneyTower(plain);
  appendChifleyTower(glass, windows, plain);
  appendAuroraPlace(glass, plain);
}
