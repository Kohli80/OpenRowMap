import * as THREE from 'three';
import type { Mesher, Ring, Vec3 } from './mesher';
import { along, band, grown, skin } from './towerShapes';

// The towers of Barangaroo: the three International Towers, and Crown Sydney with its lower wing and its podium. Their
// outlines come from OpenStreetMap, which has them as upright glass prisms (left out of the route by `drop`); storeys,
// joints, blades, taper and crest are after photographs.

const C = (hex: number) => new THREE.Color(hex);
const GLASS = C(0x5f7682);
const CORE = C(0x74868a);
const JOINT = C(0x2a3135);
const RIM = C(0xa3a9a8);
const BRONZE = C(0x66595a);
const ROOF = C(0x6f7676);
const DARK = C(0x1d252b);
const CROWN_GLASS = C(0x4f7ba3);
const PODIUM_GLASS = C(0x46525a);
const WHITE = C(0xdcdcd6);
const GOLD = C(0xd9a93c);

interface Tower {
  name: string;
  /** The slab with its two round ends, and the block of the lifts at its north side. */
  slab: Ring;
  core: Ring;
  height: number;
  /** Colour of the blades at the round ends. */
  blades: THREE.Color;
}

export const INTERNATIONAL_TOWERS: Tower[] = [
  {
    name: 'International Tower 1', height: 217, blades: C(0xae2438),
    slab: [[-646, 192.1], [-660.3, 185.8], [-661.8, 185.5], [-663.5, 185.3], [-665.1, 185.3], [-666.8, 185.4], [-668.2, 185.8], [-669.8, 186.3], [-671.1, 186.9], [-672.5, 187.7], [-673.6, 188.6], [-675, 189.8], [-676.1, 191.1], [-676.9, 192.4], [-677.7, 193.9], [-678.3, 195.2], [-678.9, 196.8], [-679.4, 198.2], [-679.8, 199.9], [-679.9, 201.3], [-679.9, 202.8], [-679.9, 204.4], [-679.6, 205.9], [-679.1, 207.2], [-678.4, 208.6], [-677.5, 210.1], [-676.4, 211.5], [-675.2, 212.7], [-674, 213.7], [-672.8, 214.4], [-671.4, 215.1], [-669.8, 215.9], [-618.1, 238.9], [-615.3, 240.1], [-612.5, 241], [-609.4, 241.2], [-606.8, 240.9], [-604.3, 240.1], [-602, 238.9], [-600.1, 237.4], [-598.6, 235.7], [-597.7, 234.2], [-596.8, 232.6], [-596, 230.7], [-595.2, 228.6], [-594.9, 226.9], [-594.7, 225.2], [-594.7, 223.5], [-594.9, 221.8], [-595.3, 220.1], [-595.8, 218.7], [-596.5, 217.2], [-597.4, 215.9], [-598.5, 214.6], [-599.6, 213.5], [-601, 212.6], [-602.6, 211.8], [-604.4, 211], [-616, 205.9]],
    core: [[-642.8, 173.5], [-648.2, 186.4], [-644.3, 188.1], [-647.5, 195.5], [-617.5, 208.7], [-614.1, 201.5], [-610, 203.2], [-604.4, 190.3]],
  },
  {
    name: 'International Tower 2', height: 178, blades: C(0xb4bab8),
    slab: [[-644.5, 268.6], [-658.2, 266.2], [-659.7, 266], [-661.4, 266], [-663.1, 266.2], [-664.5, 266.5], [-666, 267.1], [-667.3, 267.8], [-668.7, 268.6], [-669.9, 269.6], [-671.1, 270.8], [-671.9, 271.9], [-672.7, 273.3], [-673.4, 274.8], [-673.9, 276.3], [-674.2, 277.9], [-674.5, 279.5], [-674.8, 280.9], [-674.9, 282.3], [-674.9, 283.9], [-674.7, 285.4], [-674.4, 286.8], [-673.9, 288.3], [-673.4, 289.5], [-672.6, 290.9], [-671.8, 291.9], [-670.8, 293.1], [-669.6, 294.1], [-668.3, 295], [-666.9, 295.7], [-665.2, 296.3], [-663.4, 296.8], [-661.8, 297.1], [-603.7, 307.5], [-602.2, 307.6], [-600.7, 307.6], [-599.1, 307.5], [-597.6, 307.1], [-596.1, 306.7], [-594.8, 306], [-593.4, 305.2], [-592.3, 304.2], [-591.2, 303.1], [-590.2, 301.9], [-589.3, 300.6], [-588.6, 299.2], [-588.1, 297.8], [-587.7, 296.2], [-587.5, 294.7], [-587.3, 293.1], [-587.1, 291.5], [-587.1, 289.9], [-587.3, 288.3], [-587.6, 286.8], [-588.1, 285.5], [-588.7, 284.1], [-589.5, 282.8], [-590.4, 281.5], [-591.5, 280.4], [-592.7, 279.2], [-594.2, 278.4], [-595.6, 277.6], [-597.2, 277.2], [-611.6, 274.6]],
    core: [[-645.6, 253], [-647.8, 266.3], [-644.2, 266.8], [-645, 272.5], [-612.2, 278.2], [-611.3, 272.6], [-607.8, 273.2], [-605.9, 259.9]],
  },
  {
    name: 'International Tower 3', height: 169, blades: C(0xc29b35),
    slab: [[-641.5, 346.8], [-656.7, 348.2], [-658.2, 348.6], [-659.8, 349.2], [-661.2, 349.9], [-662.6, 350.8], [-663.6, 351.8], [-664.7, 352.9], [-665.6, 354.3], [-666.2, 355.8], [-666.7, 357.2], [-667.2, 358.9], [-667.4, 360.4], [-667.6, 362.1], [-667.5, 363.7], [-667.4, 365.6], [-666.9, 367.5], [-666.5, 369.2], [-665.9, 370.8], [-665, 372.3], [-664, 373.7], [-662.9, 374.9], [-661.4, 376.1], [-659.9, 377.1], [-658.1, 377.9], [-656.4, 378.4], [-654.7, 378.7], [-652.8, 378.8], [-650.7, 378.9], [-649, 378.8], [-592, 373.8], [-590, 373.4], [-588.2, 372.8], [-586.4, 371.9], [-584.7, 370.7], [-583.3, 369.6], [-582.1, 368.2], [-581.2, 366.8], [-580.3, 365.1], [-579.7, 363.3], [-579.4, 361.5], [-579.4, 359.7], [-579.4, 358.2], [-579.6, 356.6], [-579.8, 355], [-580, 353.4], [-580.4, 351.9], [-581, 350.5], [-581.7, 349.1], [-582.6, 347.8], [-583.6, 346.7], [-584.8, 345.5], [-586, 344.6], [-587.4, 343.7], [-588.9, 343], [-590.4, 342.6], [-591.9, 342.4], [-593.4, 342.2], [-595, 342.3], [-608.5, 343.5]],
    core: [[-645.7, 332.7], [-644.4, 344.7], [-641.7, 344.4], [-641.2, 350], [-608.2, 347], [-608.7, 341.3], [-605.8, 341], [-607, 328.7]],
  },
];

/** The tower at its widest, seen from above. */
const CROWN: Ring = [[-760.4, 0.6], [-758.3, -2.6], [-756.1, -4.2], [-752.8, -6.9], [-751.6, -8.3], [-751, -10.1], [-749.2, -12], [-746.2, -13.5], [-741.9, -14.5], [-737.6, -15.3], [-730.3, -14.9], [-727.3, -12.3], [-724.6, -10.1], [-723.1, -8.8], [-720.5, -5.5], [-718.6, -3], [-717, 1.3], [-715.9, 7.8], [-715.9, 12.2], [-716.8, 17.2], [-718.5, 22.2], [-721, 27.2], [-724, 29.9], [-729.3, 29.3], [-733.3, 27.1], [-736.8, 24.4], [-739.4, 19], [-740.4, 15.8], [-744.2, 9.5], [-748.2, 9.7], [-750.5, 9.6], [-753.3, 9], [-756.3, 7.8], [-759.8, 4.9], [-761.1, 2.9]];
/** The wing, reaching into the tower, and the point from which it widens. */
const WING: Ring = [[-743.4, 16.4], [-740.2, 23.6], [-737, 28], [-732.5, 31.5], [-730.1, 34.7], [-722.8, 41.2], [-717.2, 46], [-704.3, 52.6], [-703.6, 45.5], [-705.8, 27.5], [-709.3, 17], [-711.7, 10.7], [-722, 6], [-735, 13]];
const PODIUM: Ring = [[-765.8, -20.6], [-765.1, -15.1], [-764.3, -10.9], [-763.1, -7], [-760.4, 0.6], [-761.1, 2.9], [-759.8, 4.9], [-756.3, 7.8], [-753.3, 9], [-754.3, 16.7], [-760.3, 17], [-760.6, 24.7], [-760.4, 32.5], [-759.7, 40.9], [-757.9, 52], [-754.1, 50.3], [-752.4, 53.1], [-750.3, 56.6], [-756.6, 62.7], [-756.2, 79.5], [-754.7, 89.7], [-752.5, 99.4], [-749.9, 101.1], [-750.1, 103.7], [-743.3, 106.3], [-736.7, 108.4], [-728.9, 109.8], [-717.3, 110.1], [-711.7, 114.1], [-702.9, 119.1], [-702.9, 108.6], [-703.9, 100.1], [-702.8, 100], [-702.7, 94.7], [-703.9, 73.9], [-703.7, 67.4], [-704.3, 52.6], [-703.6, 45.5], [-705.8, 27.5], [-705.5, 13], [-706, 4.4], [-706.8, -1.1], [-708, -6.6], [-711.2, -7.3], [-716.3, -6.9], [-720.5, -5.5], [-723.1, -8.8], [-724.6, -10.1], [-727.3, -12.3], [-730.3, -14.9], [-737.5, -18.4], [-741.5, -19.6], [-748.6, -21.1], [-753.7, -23], [-760.7, -25.2], [-766.1, -26.3]];
const CROWN_MIDDLE: [number, number] = [-737, 6];
/** Width of the tower by height, as a share of the outline; it turns a little on the way up. */
const TAPER: Array<[y: number, share: number]> = [[0, 0.93], [40, 0.98], [80, 1], [115, 0.98], [160, 0.89], [200, 0.78], [240, 0.64], [275, 0.51]];
const TURN = -0.2;
const WING_TOP = 110;
const PODIUM_TOP = 34;

/** One of the International Towers: three stacks of storeys with open joints between them, blades up the walls. */
export function appendInternationalTower({ slab, core, height, blades }: Tower, glass: Mesher, plain: Mesher): void {
  const roof = height - 5;
  const joint = 4;
  const [low, high] = [Math.round(roof * 0.38), Math.round(roof * 0.7)];
  const stacks: Array<[number, number]> = [[0, low], [low + joint, high], [high + joint, roof]];
  const inside = grown(slab, -2.2);
  // Not along the last edge, which lies in the block of the lifts.
  const places = along(slab, 3, false);
  stacks.forEach(([y0, y1], k) => {
    skin(glass, [{ ring: slab, y: () => y0 }, { ring: slab, y: () => y1 }], GLASS);
    plain.cap([slab], y1, ROOF);
    if (k) {
      plain.cap([slab], y0, RIM, false);
      skin(glass, [{ ring: inside, y: () => y0 - joint }, { ring: inside, y: () => y0 }], JOINT);
      band(plain, slab, y0 + 0.12, y0 + 1, 0.35, RIM);
      // Columns in the open joint.
      for (const p of along(grown(slab, -0.9), 12)) plain.box(p.x, p.z, p.outX, p.outZ, 0.9, 0.9, y0 - joint, y0, RIM);
    }
    band(plain, slab, y1 - 1, y1 - 0.12, 0.35, RIM);
    // Coloured blades in short pieces around both ends, thin bronze ones in one piece along the sides.
    for (const { x, z, outX, outZ } of places) {
      const end = Math.abs(outX) > 0.62;
      if (!end) {
        plain.box(x + outX * 0.25, z + outZ * 0.25, outX, outZ, 0.9, 0.28, y0 + 1, y1 - 1, BRONZE);
        continue;
      }
      const pieces = Math.max(1, Math.round((y1 - y0 - 2) / 7.8));
      const step = (y1 - y0 - 2) / pieces;
      for (let i = 0; i < pieces; i++) plain.box(x + outX * 0.45, z + outZ * 0.45, outX, outZ, 1.5, 0.45, y0 + 1 + i * step, y0 + 1 + (i + 1) * step - 0.9, blades);
    }
    // Two dark shafts up the south side, elsewhere in each stack.
    const south = places.filter((p) => p.outZ > 0.9);
    for (const share of [0.62 - k * 0.14, 0.8 - k * 0.14]) {
      const p = south[Math.floor(share * south.length)];
      plain.box(p.x + p.outX * 0.1, p.z + p.outZ * 0.1, p.outX, p.outZ, 1.7, 3.4, y0 + 1.2, y1 - 1.2, DARK);
    }
  });
  const top = roof - 7;
  skin(glass, [{ ring: core, y: () => 0 }, { ring: core, y: () => top }], CORE);
  plain.cap([core], top, ROOF);
  for (const y of [low + 1, high + 1]) band(plain, core, y, y + 2, 0.15, JOINT);
  // Plant on the roof, behind the parapet.
  const plant = grown(slab, -5);
  plain.prism([plant], roof - 0.1, height, C(0x8a9394), ROOF);
}

const share = (y: number): number => {
  const i = Math.min(TAPER.length - 2, Math.max(0, TAPER.findIndex((t) => t[0] > y) - 1));
  const [[a, va], [b, vb]] = [TAPER[i], TAPER[i + 1]];
  const [p, q] = [TAPER[Math.max(0, i - 1)], TAPER[Math.min(TAPER.length - 1, i + 2)]];
  // Smooth through the points of the table.
  const [ma, mb] = [((vb - p[1]) / (b - p[0])) * (b - a), ((q[1] - va) / (q[0] - a)) * (b - a)];
  const t = (y - a) / (b - a);
  return va * (2 * t ** 3 - 3 * t ** 2 + 1) + ma * (t ** 3 - 2 * t ** 2 + t) + vb * (3 * t ** 2 - 2 * t ** 3) + mb * (t ** 3 - t ** 2);
};
function crownRing(y: number): Ring {
  const [cx, cz] = CROWN_MIDDLE;
  const [k, a] = [share(y), TURN * (y / 271) ** 1.5];
  const [c, s] = [Math.cos(a) * k, Math.sin(a) * k];
  return CROWN.map(([x, z]) => [cx + (x - cx) * c - (z - cz) * s, cz + (x - cx) * s + (z - cz) * c]);
}

/** Crown Sydney: the tapering tower whose crest rises towards the harbour, the wing and the podium behind its white tracery. */
export function appendCrownSydney(glass: Mesher, plain: Mesher): void {
  const [cx, cz] = CROWN_MIDDLE;
  // Highest at the harbour side, south-west.
  const crest = CROWN.map(([x, z]) => 259 + 15.8 * Math.max(0, ((x - cx) * -0.88 + (z - cz) * 0.47) / 24) ** 1.4);
  const rows = Array.from({ length: 52 }, (_, i) => i * 5);
  const topRing = crownRing(262);
  skin(glass, [...rows.map((y) => ({ ring: crownRing(y), y: () => y })), { ring: topRing, y: (i) => crest[i] }], CROWN_GLASS);
  // The roof sinks from the crest towards its middle.
  topRing.forEach(([x, z], i) => {
    const j = (i + 1) % topRing.length;
    plain.face([[x, crest[i], z], [topRing[j][0], crest[j], topRing[j][1]], [cx, 254, cz]], [0, 1, 0], ROOF);
  });
  // Loggias in two rows up the side towards the park.
  const between = (y: number, i: number, t: number) => {
    const r = crownRing(y);
    const [a, b] = [r[i], r[(i + 1) % r.length]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let [nx, nz] = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    if (nx * (x - cx) + nz * (z - cz) < 0) [nx, nz] = [-nx, -nz];
    return { x, z, nx, nz };
  };
  for (const target of [[-727.3, -12.3], [-717, 1.3]]) {
    const i = CROWN.findIndex(([x, z]) => x === target[0] && z === target[1]);
    for (let y = 60; y < 244; y += 4.2) {
      const { x, z, nx, nz } = between(y, i, 0.5);
      plain.box(x - nx * 0.4, z - nz * 0.4, nx, nz, 1.5, 2.2 * share(y), y - 1.2, y + 1.2, DARK);
    }
  }
  // The golden crown under the crest.
  const west = CROWN.reduce((best, [x], i) => (x < CROWN[best][0] ? i : best), 0);
  const { x, z, nx, nz } = between(253, west, 0.5);
  const spot = (u: number, v: number): Vec3 => [x + nx * 0.5 - nz * u, 251 + v, z + nz * 0.5 + nx * u];
  plain.beam(spot(-2, 0), spot(2, 0), 0.6, GOLD);
  for (const u of [-2, -1, 0, 1, 2]) plain.beam(spot(u * 0.9, 0), spot(u * 1.35, 3.4 - Math.abs(u) * 0.5), 0.5, GOLD);

  const wing = (y: number): Ring => {
    const k = 0.94 + 0.06 * Math.sin((Math.min(1, y / 80) * Math.PI) / 2);
    return WING.map(([px, pz]) => [-726 + (px + 726) * k, 14 + (pz - 14) * k]);
  };
  skin(glass, Array.from({ length: 12 }, (_, i) => ({ ring: wing(i * 10), y: () => i * 10 })), CROWN_GLASS);
  plain.cap([wing(WING_TOP)], WING_TOP, ROOF);
  band(plain, wing(WING_TOP), WING_TOP - 6, WING_TOP - 5, 0.25, DARK);

  skin(glass, [{ ring: PODIUM, y: () => 0 }, { ring: PODIUM, y: () => PODIUM_TOP }], PODIUM_GLASS);
  plain.cap([PODIUM], PODIUM_TOP, C(0x8b8f86));
  for (const y of [8, 16.6, 25.2]) band(plain, PODIUM, y, y + 0.7, 0.6, C(0x8f9594));
  band(plain, PODIUM, PODIUM_TOP - 1.2, PODIUM_TOP - 0.1, 2, WHITE);
  // Ribs that fork on their way up.
  for (const p of along(PODIUM, 5.2)) {
    const at = (u: number, y: number, o: number): Vec3 => [p.x + p.outX * o - p.outZ * u, y, p.z + p.outZ * o + p.outX * u];
    plain.beam(at(0, 7.6, 0.9), at(0.2, 15, 1.1), 0.7, WHITE);
    for (const u of [-1.7, 1.5]) plain.beam(at(0.2, 14.8, 1.1), at(u, PODIUM_TOP - 0.7, 1.5), 0.5, WHITE);
  }
}

/** All four towers. */
export function appendBarangaroo(glass: Mesher, plain: Mesher): void {
  for (const tower of INTERNATIONAL_TOWERS) appendInternationalTower(tower, glass, plain);
  appendCrownSydney(glass, plain);
}
