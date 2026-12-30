import * as THREE from 'three';
import type { Landmark } from '../route/routeFormat';
import { GLASS_SKY_GLSL, glassSkyUniforms, type LightMood } from './atmosphere';
import type { Mesher, Ring, Vec3 } from './mesher';
import { clipStrip } from './parts';

// The Ars Electronica Center in Linz: the cube that leans towards the bridge, its forecourt at the height of the bridge
// with two ramps down to the river, and the hall whose roof is a square with stairs. Places and heights are read off the
// laser scan, the panes after photographs. Behind every pane of the double facade stand light strips of their own colour.

const C = (hex: number) => new THREE.Color(hex);
const PANE = C(0x8fa9a4);
const RAIL = C(0x9db5b0);
const RIM = C(0xc3cbc8);
const ROOF = C(0x8a908f);
const PAVING = C(0xb4b0a6);
const CONCRETE = C(0xaaa79e);
const DARK = C(0x20272a);
const HUT = C(0x5d7674);
const WHITE = C(0xe4e4e0);
const RED = C(0xc0202c);
const BLUE = C(0x1f3f94);

// All places are [metres along the river front from its corner at the bridge, metres away from the river, metres above
// the foot]. The upper edge of the cube has moved some 3 m towards the bridge.
type Place = readonly [along: number, inland: number, up: number];
const CUBE_FOOT: Place[] = [[0, 0.2, 0], [34.6, 0.2, 0], [34.3, 34.7, 0], [-0.3, 34, 0]];
const CUBE_TOP: Place[] = [[-3.4, -1.8, 31.2], [32, -0.4, 29.5], [32, 34.3, 29.5], [-3.5, 33.8, 31.2]];
/** Panes on each side of the cube. */
const COLUMNS = 10;
const ROWS = 26;
/** Height of the panes of the hall, metres, and their usual length. */
const HALL_PANE = 1.25;
const HALL_LENGTH = 3.4;

const FORECOURT = { from: [-8, -15], to: [23.5, 1.5], top: 7.9 } as const;
/** Middle line of the two ramps; the last piece of the lower one is a wedge of concrete. */
const UPPER_RAMP: Place[] = [[23, -16.4, 7.9], [-2, -17.2, 6.6]];
const LOWER_RAMP: Place[] = [[-2, -20.2, 6.5], [16, -19, 4.6], [43, -14, 1.7]];
const RAMP_END: Place[] = [[43, -14, 1.7], [58, -11.2, 0.4]];
const RAMP_WIDTH = 2.8;

/** Upper outline of the hall and its foot: the end away from the cube leans out. */
const HALL_TOP: Ring = [[30, 0.9], [33.8, 0.9], [73.6, 17], [84.4, 21.3], [92.7, 26.9], [114.4, 35.4], [107.2, 50.2], [92.4, 47.1], [73, 42.9], [36.1, 34], [30, 33]];
const HALL_FOOT: Ring = HALL_TOP.map(([u, v], i) => (i === 5 || i === 6 ? [u - 4, v - 1.6] : [u, v]));
/** The stairs climb along this direction, from and to these distances, between these heights. */
const CLIMB = { along: 0.92, inland: 0.392, from: 50, to: 65, low: 3.7, high: 11.7 };

function hallRoof([u, v]: readonly [number, number]): number {
  const s = (u - 34) * CLIMB.along + v * CLIMB.inland;
  return CLIMB.low + (CLIMB.high - CLIMB.low) * Math.min(1, Math.max(0, (s - CLIMB.from) / (CLIMB.to - CLIMB.from)));
}

const mix = (a: Place, b: Place, t: number): Place => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * Appends the building. `glow` takes the panes with lights behind them (`arsFacadeMaterial`); their grid counts panes:
 * 0 to 40 around the cube, beginning at the bridge along the river, and from 50 on around the hall.
 */
export function appendArsElectronica(l: Landmark, opaque: Mesher, glass: Mesher, glow: Mesher): void {
  // `main` has the corners of the cube: north-west, north-east, and the two at the river.
  const [east, west] = [l.main![2], l.main![3]];
  const length = Math.hypot(east[0] - west[0], east[1] - west[1]);
  const [ux, uz] = [(east[0] - west[0]) / length, (east[1] - west[1]) / length];
  const at = ([u, v, y]: Place): Vec3 => [west[0] + ux * u + uz * v, l.base + y, west[1] + uz * u - ux * v];
  const dir = (u: number, v: number, y = 0): Vec3 => [ux * u + uz * v, y, uz * u - ux * v];

  /** A block with six flat sides between a lower and an upper quadrilateral with the same order of corners. */
  const block = (m: Mesher, low: Place[], high: Place[], color: THREE.Color) => {
    const all = [...low, ...high];
    const centre = [0, 1, 2].map((k) => all.reduce((s, p) => s + p[k] / 8, 0));
    const side = (pts: Place[]) => {
      const c = [0, 1, 2].map((k) => pts.reduce((s, p) => s + p[k] / pts.length, 0) - centre[k]);
      m.face(pts.map(at), dir(c[0], c[1], c[2]), color);
    };
    side(low);
    side(high);
    for (let i = 0; i < 4; i++) side([low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]]);
  };
  /** A block along a line from a to b, reaching from `v0` to `v1` beside it and from `y0` to `y1` above it. */
  const strip = (m: Mesher, a: Place, b: Place, [v0, v1]: readonly [number, number], [y0, y1]: readonly [number, number], color: THREE.Color) => {
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nu, nv] = [-(b[1] - a[1]) / n, (b[0] - a[0]) / n];
    const ring = (y: number): Place[] => ([[a, v0], [b, v0], [b, v1], [a, v1]] as const).map(([p, s]) => [p[0] + nu * s, p[1] + nv * s, p[2] + y]);
    block(m, ring(y0), ring(y1), color);
  };
  const upright = (m: Mesher, u: number, v: number, size: number, y0: number, y1: number, color: THREE.Color, deep = size) => {
    const [x, , z] = at([u, v, 0]);
    m.box(x, z, ux, uz, size, deep, l.base + y0, l.base + y1, color);
  };

  // The cube.
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    const facing = dir([0, 1, 0, -1][k], [-1, 0, 1, 0][k]);
    const point = (c: number, r: number): Place => mix(mix(CUBE_FOOT[k], CUBE_FOOT[j], c / COLUMNS), mix(CUBE_TOP[k], CUBE_TOP[j], c / COLUMNS), r / ROWS);
    for (let c = 0; c < COLUMNS; c += 2) {
      const cells: Array<[number, number]> = [[c, 0], [c + 2, 0], [c + 2, ROWS], [c, ROWS]];
      glow.face(cells.map(([a, b]) => at(point(a, b))), facing, PANE, undefined, cells.map(([a, b]) => [k * COLUMNS + a, b]));
    }
    opaque.beam(at(CUBE_TOP[k]), at(CUBE_TOP[j]), 0.35, RIM);
  }
  opaque.face(CUBE_TOP.map(at), [0, 1, 0], ROOF);
  // The doors.
  upright(opaque, 17.6, -0.7, 6.4, 7.8, 11.1, RIM, 1.6);
  upright(opaque, 17.6, -0.8, 5.8, 7.8, 10.8, DARK, 1.8);

  // The forecourt on its columns, with a rail of glass at the river and at its end.
  const { from: [u0, v0], to: [u1, v1], top } = FORECOURT;
  const corners = (y: number): Place[] => [[u0, v0, y], [u1, v0, y], [u1, v1, y], [u0, v1, y]];
  block(opaque, corners(top - 1.3), corners(top), PAVING);
  strip(glass, [u0, v0, top], [u1, v0, top], [-0.25, 0], [-1.6, 1], RAIL);
  strip(glass, [u1, v0, top], [u1, v1, top], [-0.25, 0], [-1.6, 1], RAIL);
  for (const u of [4, 13, 22]) for (const v of [-13, -5]) upright(opaque, u, v, 0.7, -1, top - 1, CONCRETE);

  // The ramps, the landing where they turn, and the wedge at the end.
  const half = RAMP_WIDTH / 2;
  for (const line of [UPPER_RAMP, LOWER_RAMP, RAMP_END]) {
    const end = line === RAMP_END;
    for (let i = 0; i + 1 < line.length; i++) {
      strip(opaque, line[i], line[i + 1], [-half, half], [end ? -4 : -0.5, 0], end ? CONCRETE : PAVING);
      for (const s of [-1, 1]) strip(end ? opaque : glass, line[i], line[i + 1], s < 0 ? [-half - 0.15, -half] : [half, half + 0.15], [end ? -4 : -0.7, 1], end ? CONCRETE : RAIL);
    }
  }
  const turn = (y: number): Place[] => [[-5, -21.7, y], [-1.8, -21.7, y], [-1.8, -15.7, y], [-5, -15.7, y]];
  block(opaque, turn(6), turn(6.55), PAVING);
  strip(glass, [-5, -21.7, 6.55], [-5, -15.7, 6.55], [0, 0.15], [-0.7, 1], RAIL);
  strip(glass, [-5, -21.7, 6.55], [-1.8, -21.7, 6.55], [-0.15, 0], [-0.7, 1], RAIL);
  for (const [u, v, y] of [[-3.4, -18.7, 6.3], [7, -19.6, 5.2], [16, -19, 4.3], [25, -17.3, 3.3], [34, -15.7, 2.3], [11, -16.8, 6.9]]) upright(opaque, u, v, 0.55, -2.5, y, CONCRETE);

  // Masts with the flags of Europe and Austria.
  for (const [k, u] of [4, 11].entries()) {
    upright(opaque, u, -23.4, 0.2, -2.5, 12, WHITE);
    const cloth = (y0: number, y1: number, color: THREE.Color) => upright(opaque, u + 0.7, -23.4, 1.2, y0, y1, color, 0.06);
    if (k === 0) cloth(8, 11.7, BLUE);
    else [RED, WHITE, RED].forEach((color, i) => cloth(8 + i * 1.233, 8 + (i + 1) * 1.233, color));
  }

  // The hall: walls of panes up to the sloping roof, which is a square, stairs and a terrace.
  const inside: Ring = HALL_TOP;
  let column = 50;
  for (let i = 0; i < inside.length; i++) {
    const j = (i + 1) % inside.length;
    const [a, b, fa, fb] = [inside[i], inside[j], HALL_FOOT[i], HALL_FOOT[j]];
    const [du, dv] = [b[0] - a[0], b[1] - a[1]];
    const wide = Math.hypot(du, dv);
    const panes = Math.max(1, Math.round(wide / HALL_LENGTH));
    // Split where the roof begins and ends to climb.
    const s = ([u, v]: readonly [number, number]) => (u - 34) * CLIMB.along + v * CLIMB.inland;
    const cuts = [CLIMB.from, CLIMB.to].map((d) => (d - s(a)) / (s(b) - s(a))).filter((t) => t > 0 && t < 1).sort((p, q) => p - q);
    const stops = [0, ...cuts, 1];
    const point = (p: readonly [number, number], q: readonly [number, number], t: number): [number, number] => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    for (let k = 0; k + 1 < stops.length; k++) {
      const [p, q] = [point(a, b, stops[k]), point(a, b, stops[k + 1])];
      const [fp, fq] = [point(fa, fb, stops[k]), point(fa, fb, stops[k + 1])];
      const pts: Place[] = [[...fp, -1], [...fq, -1], [...q, hallRoof(q)], [...p, hallRoof(p)]];
      // The side at the cube lies inside it.
      if (i !== inside.length - 1) {
        glow.face(pts.map(at), dir(dv, -du), PANE, undefined, pts.map((v, c) => [column + panes * (c === 0 || c === 3 ? stops[k] : stops[k + 1]), v[2] / HALL_PANE]));
        // A rail all around, but not in front of the cube.
        if (i > 0 && i < 9) strip(glass, [...p, hallRoof(p)], [...q, hallRoof(q)], [0, 0.2], [0, 1], RAIL);
      }
    }
    column += panes;
  }
  const limits = [-1e6, CLIMB.from, CLIMB.to, 1e6].map((d) => d + 34 * CLIMB.along);
  for (let k = 1; k < limits.length; k++) {
    const piece = clipStrip(inside, CLIMB.along, CLIMB.inland, limits[k - 1], limits[k]);
    for (const t of THREE.ShapeUtils.triangulateShape(piece.map(([u, v]) => new THREE.Vector2(u, v)), [])) {
      opaque.face(t.map((n) => at([...piece[n], hallRoof(piece[n])])), [0, 1, 0], k === 2 ? CONCRETE : PAVING);
    }
  }
  // The lift at the head of the stairs.
  upright(glass, 98.6, 44.6, 4, CLIMB.high - 0.1, CLIMB.high + 4.6, HUT, 3.4);
}

/** Seconds, and how far the lights outshine the daylight, for the facade's shader. */
const lights = { arsTime: { value: 0 }, arsStrength: { value: 0.6 }, lentosLight: { value: 0 } };

/** 1 in the light mood "Abend", otherwise 0: lights of houses and bridges that shine only then. */
export const eveningLight = lights.lentosLight;

export function setArsTime(seconds: number): void {
  lights.arsTime.value = seconds;
}

/** The lights stand out more when the sun is low or hidden. */
export function setArsLight(mood: LightMood, overcast: number): void {
  lights.arsStrength.value = Math.min(0.95, { noon: 0.56, morning: 0.72, evening: 0.88 }[mood] + 0.12 * overcast);
  // The Lentos opposite shines in the evening only, in one still colour.
  lights.lentosLight.value = mood === 'evening' ? 1 : 0;
}

/** Emblem and name on the second and third row of panes at the bridge; white on black, as a mask. */
function nameTexture(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.Texture();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1024, 192];
  const c = canvas.getContext('2d')!;
  c.fillRect(0, 0, 1024, 192);
  c.fillStyle = '#fff';
  // The emblem: nested angles above, bars below.
  for (const [x, y, w, h] of [[14, 14, 16, 78], [14, 76, 58, 16], [46, 14, 16, 44], [78, 14, 16, 78], [78, 14, 52, 16], [110, 14, 16, 60], [142, 14, 16, 78], [110, 76, 48, 16], [14, 108, 64, 16], [94, 108, 64, 16], [14, 136, 64, 16], [94, 136, 64, 16], [14, 164, 64, 16], [94, 164, 64, 16]]) c.fillRect(x, y, w, h);
  c.font = '600 82px "Barlow Semi Condensed", "Arial Narrow", Arial, sans-serif';
  c.textBaseline = 'alphabetic';
  c.fillText('ARS ELECTRONICA CENTER', 250, 176, 764);
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 8;
  return t;
}

/** The name that is printed on all panes of the Lentos, line under line; white on black, as a mask. */
function printTexture(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.Texture();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1024, 128];
  const c = canvas.getContext('2d')!;
  c.fillRect(0, 0, 1024, 128);
  c.fillStyle = '#fff';
  c.font = '600 112px "Barlow Semi Condensed", "Arial Narrow", Arial, sans-serif';
  c.textBaseline = 'alphabetic';
  c.fillText('kunstmuseum lentos', 20, 100, 960);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const LIGHT_GLSL = /* glsl */ `
uniform float arsTime;
uniform float arsStrength;
uniform float lentosLight;
uniform sampler2D arsName;
uniform sampler2D lentosPrint;
varying vec2 vPane;
varying vec3 vPanePos;
varying vec3 vPaneNormal;
float arsHash(vec2 p) {
  return fract(sin(dot(mod(p, 289.0), vec2(12.9898, 78.233))) * 43758.5453);
}
float arsBand(float x, float a, float b, float aa) {
  return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x));
}
vec3 arsHue(float h) {
  return clamp(abs(fract(h + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
}
// The colours the panes are given in the mosaic: mostly violet and blue, some green, red and white.
vec3 arsInk(float r) {
  return r < 0.36 ? vec3(0.20, 0.10, 1.0) : r < 0.6 ? vec3(0.52, 0.10, 0.95) : r < 0.76 ? vec3(0.0, 0.85, 0.55) : r < 0.9 ? vec3(1.0, 0.07, 0.2) : vec3(0.85, 0.8, 1.0);
}
// One of the four shows, for one pane. A turn around the cube is 40 panes, so that all waves close.
vec3 arsShow(float show, vec2 id) {
  float turn = id.x * 0.15708;
  if (show < 0.5) {
    // One colour flows slowly into the next, from violet to red.
    float h = 0.86 + 0.12 * sin(turn * 2.0 + arsTime * 0.35) + 0.05 * sin(id.y * 0.22 - arsTime * 0.5);
    return arsHue(h) * (0.85 + 0.15 * sin(arsTime * 0.9 + id.y * 0.3));
  }
  if (show < 1.5) {
    // The rainbow walks around the cube, brighter crests climb it.
    return arsHue(id.x / 20.0 + id.y * 0.012 - arsTime * 0.06) * (0.62 + 0.38 * sin(id.y * 0.55 + turn * 2.0 - arsTime * 1.6));
  }
  if (show < 2.5) {
    // A mosaic: every pane changes its colour in its own time.
    float beat = arsTime * 0.45 + arsHash(id) * 7.0;
    vec3 a = arsInk(arsHash(id + 17.0 * floor(beat)));
    vec3 b = arsInk(arsHash(id + 17.0 * floor(beat) + 17.0));
    return mix(a, b, smoothstep(0.75, 1.0, fract(beat)));
  }
  // Columns rise and fall as if to music.
  float level = 13.0 + 6.0 * sin(turn * 3.0 + arsTime * 1.1) + 5.0 * sin(turn * 7.0 - arsTime * 1.7);
  float lit = smoothstep(level + 0.6, level - 0.6, id.y);
  return mix(vec3(0.05, 0.03, 0.30), arsHue(0.62 - 0.028 * id.y + 0.04 * sin(arsTime * 0.3)), lit);
}
vec3 arsLights(vec2 id) {
  float t = arsTime / 18.0;
  float now = mod(floor(t), 4.0);
  return mix(arsShow(now, id), arsShow(mod(now + 1.0, 4.0), id), smoothstep(0.86, 1.0, fract(t)));
}
`;

const PANE_GLSL = /* glsl */ `
vec2 paneSize = max(fwidth(vPane), vec2(1e-4));
vec2 paneId = floor(vPane);
vec2 paneAt = fract(vPane);
float paneNear = smoothstep(1.6, 4.0, min(1.0 / paneSize.x, 1.0 / paneSize.y));
float paneTone = arsHash(paneId);
bool paneCube = vPane.x < 45.0;
// Clear glass where one looks out: the upper floor, and single panes elsewhere. The rest is frosted.
float paneClear = paneCube ? (paneId.y > 18.5 && paneId.y < 21.5 ? step(0.25, paneTone) : step(0.9, paneTone)) : step(0.78, paneTone);
float paneLine = 1.0 - arsBand(paneAt.x, 0.014, 0.986, paneSize.x) * arsBand(paneAt.y, 0.05, 0.95, paneSize.y);
vec3 paneFrost = diffuseColor.rgb * (0.86 + 0.22 * paneTone);
vec3 paneRoom = vec3(0.09, 0.12, 0.13) * (0.6 + paneTone);
diffuseColor.rgb = mix(diffuseColor.rgb * (paneCube ? 0.86 : 0.8), mix(mix(paneFrost, paneRoom, paneClear * 0.85), vec3(0.62, 0.68, 0.66), paneLine), paneNear);
float paneInk = 0.0;
if (vPane.x < 10.0) {
  vec2 n = (vPane - vec2(0.3, 22.2)) / vec2(3.9, 2.1);
  // Outside the loop of the test the derivatives still have to be those of the whole face.
  float ink = texture2D(arsName, n).r;
  paneInk = ink * step(0.0, n.x) * step(n.x, 1.0) * step(0.0, n.y) * step(n.y, 1.0);
}
// The Lentos (lentos.ts) has its panes from column 1000 on, and windows from row 100 on; from row 200 on it is the
// foyer of the Brucknerhaus (brucknerhaus.ts), both directions in metres.
bool paneLentos = vPane.x > 900.0;
bool paneWindow = vPane.y > 90.0;
bool paneFoyer = vPane.y > 190.0;
// From row 300 on they are the shingles of the Quadrill (quadrill.ts): x counts panes, y rows.
bool paneTower = vPane.y > 290.0;
float towerGlass = 0.0;
float towerTone = 0.0;
float lentosFin = 0.0;
float lentosInk = texture2D(lentosPrint, vPane * vec2(0.13, 2.0)).r;
if (paneLentos) {
  // Fins hold the panes, at every other joint, from row to row by turns; behind the glass stands dark concrete.
  lentosFin = paneWindow ? 0.0 : (1.0 - arsBand(paneAt.x, 0.06, 0.94, paneSize.x)) * step(0.5, mod(floor(vPane.x + 0.5) + paneId.y, 2.0));
  float joint = 1.0 - arsBand(paneAt.y, 0.02, 0.98, paneSize.y);
  vec3 wall = vec3(0.115, 0.135, 0.132) * (0.85 + 0.3 * paneTone);
  vec3 near = mix(mix(wall, vec3(0.045), 0.6 * joint), vec3(0.42, 0.47, 0.46), max(0.8 * lentosFin, 0.5 * lentosInk));
  diffuseColor.rgb = mix(vec3(0.165, 0.19, 0.187), near, paneNear);
  if (paneWindow) diffuseColor.rgb = mix(vec3(0.03, 0.036, 0.038), vec3(0.3), paneLine * paneNear);
  if (paneTower) {
    // Each row is moved by half a pane; a strip of bronze, in the shadow of the pane beside it, closes the gap.
    float row = floor(vPane.y);
    bool clearTop = row > 323.5;
    float x = vPane.x + (clearTop ? 0.0 : 0.5 * mod(row, 2.0) + 0.16 * arsHash(vec2(row, 3.0)));
    towerTone = arsHash(vec2(floor(x), clearTop ? 324.0 : row));
    float pane = arsBand(fract(x), 0.0, clearTop ? 0.97 : 0.77, paneSize.x);
    float shade = arsBand(fract(x), 0.77, 0.83, paneSize.x);
    float joint = clearTop ? 1.0 : arsBand(paneAt.y, 0.07, 0.99, paneSize.y);
    towerGlass = mix(0.72, pane * joint, paneNear);
    vec3 gap = mix(vec3(0.2, 0.15, 0.095), vec3(0.035), max(clearTop ? 0.0 : 0.7 * shade, 1.0 - joint));
    vec3 inside = clearTop ? vec3(0.13, 0.19, 0.2) : vec3(0.035, 0.05, 0.065) * (0.7 + 0.6 * towerTone);
    diffuseColor.rgb = mix(mix(vec3(0.15, 0.115, 0.08), gap, paneNear), inside, towerGlass);
  }
}
`;

const GLOW_GLSL = /* glsl */ `
if (paneLentos) {
  vec3 toEye = normalize(cameraPosition - vPanePos);
  vec3 tilted = normalize(vPaneNormal + (vec3(paneTone, fract(paneTone * 7.3), fract(paneTone * 3.7)) - 0.5) * 0.02);
  vec3 day0 = outgoingLight;
  float fresnel = 0.17 + 0.83 * pow(1.0 - clamp(dot(toEye, tilted), 0.0, 1.0), 5.0);
  outgoingLight = mix(outgoingLight, glassSky(reflect(-toEye, tilted)), fresnel * (1.0 - 0.6 * lentosFin * paneNear));
  // In the evening the space behind the glass is lit in blue, the fins brightest; rooms are lit warm.
  vec3 light = vec3(0.012, 0.13, 0.86) * (0.8 + 0.3 * paneTone * paneNear) + vec3(0.12, 0.3, 0.3) * lentosFin * paneNear + vec3(0.05, 0.12, 0.12) * lentosInk * paneNear;
  if (paneWindow) light = vec3(1.0, 0.7, 0.36) * (0.45 + 0.3 * paneTone) * (1.0 - 0.8 * paneLine * paneNear);
  outgoingLight = mix(outgoingLight, light, lentosLight * 0.88);
  if (paneTower) {
    // The panes lean a little, each its own way, and mirror another piece of the sky.
    vec3 lean = normalize(vPaneNormal + (vec3(towerTone, fract(towerTone * 7.3), fract(towerTone * 3.7)) - 0.5) * vec3(0.14, 0.2, 0.14) + vec3(0.0, 0.04, 0.0));
    float mirror = 0.42 + 0.58 * pow(1.0 - clamp(dot(toEye, lean), 0.0, 1.0), 5.0);
    outgoingLight = mix(day0, glassSky(reflect(-toEye, lean)), mirror * towerGlass);
    float lit = step(0.66, fract(towerTone * 13.7)) * towerGlass;
    outgoingLight = mix(outgoingLight, vec3(1.0, 0.72, 0.4) * (0.4 + 0.4 * towerTone), lentosLight * 0.8 * mix(0.25, lit, paneNear));
  } else if (paneFoyer) {
    // One looks through the glass at columns, and past them at the wall of the hall with a gallery in front of it.
    vec3 out1 = normalize(vPaneNormal);
    vec3 right = cross(vec3(0.0, 1.0, 0.0), out1);
    float deep = 1.0 / max(dot(toEye, out1), 0.12);
    vec2 slide = -vec2(dot(toEye, right), toEye.y) * deep;
    vec2 wallAt = vec2(vPane.x, vPane.y - 200.0) + slide * 9.0;
    vec2 railAt = vec2(vPane.x, vPane.y - 200.0) + slide * 5.0;
    float postAt = fract((vPane.x - 1000.0 + slide.x * 1.4) / 6.52);
    float soft = paneSize.x / 6.52;
    vec3 room = vec3(0.17, 0.115, 0.075) * (0.75 + 0.25 * arsBand(fract(wallAt.x / 2.2), 0.04, 0.96, paneSize.x / 2.2));
    // Doors to the hall in the wall, on both storeys.
    float door = arsBand(fract(wallAt.x / 13.0), 0.3, 0.52, paneSize.x / 13.0) * (arsBand(wallAt.y, 0.0, 2.5, paneSize.y) + arsBand(wallAt.y, 4.2, 6.8, paneSize.y));
    room = mix(room, vec3(0.035, 0.028, 0.024), 0.8 * door);
    room = mix(room, vec3(0.3, 0.27, 0.23), arsBand(railAt.y, 3.0, 4.4, paneSize.y));
    room = mix(room, vec3(0.26, 0.245, 0.22), smoothstep(9.6, 9.6 + 2.0 * paneSize.y, wallAt.y));
    room = mix(room, vec3(0.1, 0.085, 0.07), 1.0 - smoothstep(-2.0 * paneSize.y, 0.0, wallAt.y));
    room = mix(room, vec3(0.36, 0.33, 0.29), arsBand(postAt, 0.0, 0.085, soft));
    vec3 day = mix(room * (skyHorizon * 0.55 + 0.1), glassSky(reflect(-toEye, tilted)), 0.12 + 0.88 * pow(1.0 - clamp(dot(toEye, tilted), 0.0, 1.0), 5.0));
    outgoingLight = mix(day, room * vec3(3.3, 2.75, 2.0) + vec3(0.05, 0.04, 0.025), lentosLight * 0.85);
  }
} else {
  vec3 toEye = normalize(cameraPosition - vPanePos);
  vec3 tilted = normalize(vPaneNormal + (vec3(paneTone, fract(paneTone * 7.3), fract(paneTone * 3.7)) - 0.5) * 0.014);
  float fresnel = 0.12 + 0.88 * pow(1.0 - clamp(dot(toEye, tilted), 0.0, 1.0), 5.0);
  outgoingLight = mix(outgoingLight, glassSky(reflect(-toEye, tilted)), fresnel * (1.0 - 0.7 * paneLine * paneNear));
  // The strip of lights stands at one end of each pane, in every other row at the other end; frosted glass spreads its light.
  float away = mod(paneId.x + paneId.y, 2.0) < 0.5 ? paneAt.x : 1.0 - paneAt.x;
  float spread = 0.42 + 1.05 * exp(-3.4 * away);
  spread = mix(0.72, mix(spread, 0.1 + 1.25 * exp(-11.0 * away), paneClear * 0.8) * (1.0 - 0.75 * paneLine), paneNear);
  vec3 light = arsLights(paneId);
  // Close to the strip the colour turns almost white.
  light = mix(light, vec3(1.0), 0.45 * paneNear * exp(-9.0 * away) * dot(light, vec3(0.4)));
  float share = arsStrength * clamp(0.45 + 0.6 * spread, 0.0, 1.0) * (1.0 - 0.45 * paneClear * paneNear);
  outgoingLight = outgoingLight * (1.0 - share) + light * spread * arsStrength * 1.15;
  outgoingLight *= 1.0 - 0.8 * paneInk;
}
#include <opaque_fragment>`;

/** Panes of frosted glass with coloured lights behind them, that change over time; also the glass of the Lentos, the Brucknerhaus and the Quadrill. */
export function arsFacadeMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const arsName = { value: nameTexture() };
  const lentosPrint = { value: printTexture() };
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 wallGrid;\nvarying vec2 vPane;\nvarying vec3 vPanePos;\nvarying vec3 vPaneNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPane = wallGrid;\nvPanePos = position;\nvPaneNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLASS_SKY_GLSL}${LIGHT_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${PANE_GLSL}`)
      .replace('#include <opaque_fragment>', GLOW_GLSL);
    Object.assign(shader.uniforms, glassSkyUniforms(), lights, { arsName, lentosPrint });
  };
  material.customProgramCacheKey = () => 'ars-electronica-v4';
  return material;
}
