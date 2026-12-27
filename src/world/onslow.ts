import * as THREE from 'three';
import { Mesher, type Vec3 } from './mesher';
import { appendEnsign, appendLoft, appendTube } from './shipLoft';
import { Fitter } from './shipModels';
import { SURFACE } from './surfaces';

// HMAS Onslow, submarine of the Oberon class in Darling Harbour: round pressure hull, on it a narrow flat casing, the
// ball of the sonar on the bow, a tall fin amidships. After photographs from the side and from above.

const C = (hex: number) => new THREE.Color(hex);
const HULL = C(0x454d55);
const CASING = C(0x383f46);
const FIN = C(0x343b42);
const DARK = C(0x17191b);
const STEEL = C(0x9aa2a4);

type Table = Array<[number, number]>;
/** Value at z of a table of [z, value], from the bow to the stern. */
const read = (table: Table, z: number): number => {
  if (z >= table[0][0]) return table[0][1];
  for (let i = 0; i + 1 < table.length; i++) {
    const [[a, va], [b, vb]] = [table[i], table[i + 1]];
    if (z >= b) return va + ((vb - va) * (a - z)) / (a - b);
  }
  return table[table.length - 1][1];
};
// Half width and top of the pressure hull; half width and height of the casing.
const WIDE: Table = [[44.6, 0.35], [44, 0.75], [42, 1.35], [39, 2.05], [35, 2.8], [30, 3.4], [24, 3.85], [18, 4.05], [-14, 4.05], [-20, 3.8], [-27, 3.2], [-33, 2.4], [-38, 1.5], [-42, 0.7], [-45, 0.2]];
const TOP: Table = [[44.6, 2.6], [39, 2.1], [32, 1.7], [24, 1.5], [-14, 1.5], [-24, 1.35], [-32, 1], [-38, 0.55], [-42, 0.2], [-45, -0.15]];
const DECK_WIDE: Table = [[44.2, 0.4], [43.4, 0.85], [41, 1.15], [36, 1.4], [-20, 1.45], [-30, 1.1], [-38, 0.5], [-40, 0.3]];
const DECK: Table = [[44.2, 3.2], [30, 2.9], [-22, 2.8], [-32, 2.2], [-38, 1.2], [-40, 0.7]];

/** The boat with the waterline at y = 0 and the bow at +z. */
export function onslowModel(): Mesher {
  const m = new Mesher();
  const f = new Fitter(m);
  // Painted steel throughout: without this the darkest parts would shine like glass.
  m.surface = SURFACE.steel;
  const stations = [44.6, 44, 43, 42, 40.5, 39, 37, 35, 32.5, 30, 27, 24, 21, 18, 10, 2, -6, -14, -17, -20, -23.5, -27, -30, -33, -35.5, -38, -40, -42, -45];
  const deep = -1.3;
  appendLoft(m, stations.map((z): Vec3[] => {
    const [rx, ry] = [read(WIDE, z), read(TOP, z) - deep];
    const from = Math.asin(0.5 / ry);
    return Array.from({ length: 17 }, (_, i): Vec3 => {
      const a = from + ((Math.PI - 2 * from) * i) / 16;
      return [rx * Math.cos(a), deep + ry * Math.sin(a), z];
    });
  }), HULL, true, true);
  const deckStations = [44.2, 43.4, 41, 36, 30, 20, 8, -6, -20, -25, -30, -34, -38, -40];
  appendLoft(m, deckStations.map((z): Vec3[] => {
    const [w, y] = [read(DECK_WIDE, z), read(DECK, z)];
    const foot = Math.min(0.7, y - 0.4);
    return [[w + 0.22, foot, z], [w, y - 0.12, z], [w - 0.12, y, z], [0.12 - w, y, z], [-w, y - 0.12, z], [-w - 0.22, foot, z]];
  }), CASING, false);
  // Slots along the foot of the casing, where the water runs out.
  for (let i = 0; i < 40; i++) {
    const z = 34 - i * 1.55;
    if (Math.abs(z) < 0.1) continue;
    const y = Math.max(1.75, read(TOP, z) + 0.2);
    const k = (y - 0.7) / (read(DECK, z) - 0.12 - 0.7);
    for (const s of [-1, 1]) f.box(z, 0.75, 0.12, y, y + 0.24, DARK, s * (read(DECK_WIDE, z) + 0.22 * (1 - k) - 0.03));
  }
  // The ball of the sonar on the bow.
  const ball: Table = [[45.4, 0.12], [45.25, 0.5], [44.8, 0.9], [44, 1.2], [43, 1.32], [41.8, 1.28], [40.5, 1.02], [39.4, 0.62], [38.6, 0.15]];
  appendLoft(m, ball.map(([z, r]): Vec3[] => Array.from({ length: 16 }, (_, i) => [r * 1.05 * Math.cos((i / 16) * 2 * Math.PI), 3.45 + r * 0.92 * Math.sin((i / 16) * 2 * Math.PI), z])), CASING);

  // The fin: rounded in front, thin behind, its top falling a little towards the stern.
  const section = (y: number): Vec3[] => {
    const k = (y - 2.5) / 6;
    const [front, back, w] = [6.2 - 0.35 * k, -4.6 + 0.9 * k, 1.12 - 0.14 * k];
    const half = Array.from({ length: 11 }, (_, i): [number, number] => {
      const u = i / 10;
      return [w * Math.min(1, 1.9 * Math.sqrt(u) * (1 - 0.25 * u)) * (u > 0.45 ? 1 - ((u - 0.45) / 0.55) ** 1.8 * 0.88 : 1), u];
    });
    const at = (x: number, u: number): Vec3 => [x, y - (y > 8 ? 0.45 * u : 0), front + (back - front) * u];
    return [...half.map(([x, u]) => at(x, u)), ...half.slice(1).reverse().map(([x, u]) => at(-x, u))];
  };
  appendLoft(m, [section(2.5), section(4), section(6), section(8.1)], FIN);
  appendLoft(m, [section(8.1), section(8.3)], CASING);
  // Windows of the bridge, steps, navigation lights.
  for (const s of [-1, 1]) {
    for (const [z, x] of [[5, 0.6], [4.3, 0.77]]) f.box(z, 0.42, 0.34, 7, 7.45, DARK, s * x);
    for (let i = 0; i < 7; i++) f.box(0.6, 0.4, 0.12, 3.2 + i * 0.6, 3.28 + i * 0.6, STEEL, s * 1.1);
  }
  f.box(5.7, 0.4, 0.5, 7, 7.45, DARK);
  // Raised masts: two periscopes, snorkel, radar, aerial.
  const mast = (z: number, top: number, r: number, color = STEEL) => appendTube(m, [0, 7.4, z], [0, top, z], r, r * 0.85, color);
  mast(3, 12.2, 0.13);
  mast(2, 11.2, 0.17);
  mast(0.2, 9.9, 0.3, FIN);
  f.box(0, 1.1, 0.75, 9.7, 10.3, FIN);
  mast(-1.3, 10.4, 0.14);
  m.beam([-0.9, 10.45, -1.3], [0.9, 10.45, -1.3], 0.28, FIN);
  appendTube(m, [0, 7.4, -2.4], [0, 14, -2.6], 0.06, 0.03, STEEL, 6);

  // On the casing: hatches, bollards, the housing of the second sonar, railings where visitors walk.
  for (const [z, r] of [[27, 0.45], [12, 0.5], [-13, 0.5], [-24, 0.42]]) m.lathe(0, z, 2.6, [[0, r], [0.5, r], [0.62, r * 0.8], [0.63, 0]], 14, FIN, 0, true);
  appendLoft(m, ([[33.6, 0.25], [33, 0.5], [31.5, 0.55], [30.6, 0.3]] as Table).map(([z, r]): Vec3[] => Array.from({ length: 12 }, (_, i) => [r * Math.cos((i / 12) * 2 * Math.PI), 3.2 + r * Math.sin((i / 12) * 2 * Math.PI), z])), FIN);
  for (const z of [37, 22, -17, -28]) for (const s of [-1, 1]) for (const d of [-0.25, 0.25]) f.pole(s * (read(DECK_WIDE, z) - 0.35), z + d, read(DECK, z) - 0.15, read(DECK, z) + 0.35, 0.11, DARK);
  for (const s of [-1, 1]) for (const [a, b] of [[25, 7.5], [-6, -22]]) f.rail([[s * 1.25, 2.75, a], [s * 1.25, 2.75, b]], 1.05, 1.8);
  // Planes at the stern, awash.
  f.box(-41.2, 1.8, 6.6, -0.35, 0.1, HULL);
  appendTube(m, [0, 1, -36.48], [0, 4.6, -37.2], 0.05, 0.04, STEEL, 6);
  m.surface = SURFACE.cloth;
  appendEnsign(m, 3.5, -37.1, 1.7, C(0xf0f0ec), C(0x22366e), C(0xc02830));
  m.surface = -1;
  const shirts = [0xe8e4da, 0xb23a35, 0x3f6d8c, 0xd9b54a];
  [[0.4, 18], [-0.3, 16.6], [0.5, -9], [-0.2, -18]].forEach(([x, z], i) => f.person(x, 2.8, z, i * 1.9, false, shirts[i], 0x2c3444, 0x4a3626));
  return m;
}
