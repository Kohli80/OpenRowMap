import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { SimplifyModifier } from 'three/examples/jsm/modifiers/SimplifyModifier.js';
import { CENTRE_BONES, encodeRower, sideBone } from '../../src/world/rowerFormat.ts';

// Builds the rower's body (public/models/rower.bin) from the MakeHuman base mesh, its body shapes, skeleton and
// skin weights. These assets are released under CC0 1.0: https://github.com/makehumancommunity/makehuman
// The body is shaped, dressed by moving and colouring its skin, given closed fists, thinned out, and its 163
// bones are merged into the 21 a rower needs.

const here = dirname(fileURLToPath(import.meta.url));
const COMMIT = 'a8bc2d54ff0ac92e78ff71431b1023eda42bf482';
const SOURCE = `https://raw.githubusercontent.com/makehumancommunity/makehuman/${COMMIT}/makehuman/data/`;
/** Body shapes and how much of each: a tall, lean, muscular young man of about 1.9 m. */
const SHAPES: Array<[string, number]> = [
  ['caucasian-male-young', 1],
  ['universal-male-young-maxmuscle-averageweight', 0.6],
  ['universal-male-young-averagemuscle-averageweight', 0.4],
  ['proportions/male-young-averagemuscle-averageweight-idealproportions', 0.6],
  ['height/male-young-averagemuscle-averageweight-maxheight', 0.2],
];
/** Vertices of the skin; the others are helpers for clothes and joints. */
const SKIN = 13380;
/** Vertices kept: the rower is seen from 14 m. */
const KEEP = 6000;

const COLOURS = { skin: [217, 164, 128], lips: [186, 118, 100], hair: [70, 48, 34], cap: [244, 244, 240], shirt: [186, 40, 34], trim: [240, 240, 236], shorts: [27, 36, 52], glasses: [18, 20, 24], sock: [236, 236, 232] } as const;
type Colour = keyof typeof COLOURS;

async function source(path: string): Promise<string> {
  const file = join(here, 'cache', path.replaceAll('/', '_'));
  if (!existsSync(file)) {
    const res = await fetch(SOURCE + path);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, await res.text());
  }
  return readFileSync(file, 'utf8');
}

const [obj, rigText, weightText, ...shapes] = await Promise.all(
  ['3dobjs/base.obj', 'rigs/default.mhskel', 'rigs/default_weights.mhw', ...SHAPES.map(([f]) => `targets/macrodetails/${f}.target`)].map(source),
);
const V: THREE.Vector3[] = [];
const quads: number[][] = [];
let group = '';
for (const line of obj.split('\n')) {
  const w = line.trim().split(/\s+/);
  if (w[0] === 'v') V.push(new THREE.Vector3(+w[1], +w[2], +w[3]));
  else if (w[0] === 'g') group = w[1];
  else if (w[0] === 'f' && group === 'body') quads.push(w.slice(1).map((s) => parseInt(s, 10) - 1));
}
SHAPES.forEach(([, share], k) => {
  for (const line of shapes[k].split('\n')) {
    if (!/^\d/.test(line)) continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
    V[i].add(new THREE.Vector3(x, y, z).multiplyScalar(share));
  }
});
// Decimetres looking towards +z become metres looking towards -z.
for (const v of V) v.set(-v.x, v.y, -v.z).multiplyScalar(0.1);

interface Rig {
  joints: Record<string, number[]>;
  bones: Record<string, { head: string; tail: string; parent: string | null }>;
}
const rig = JSON.parse(rigText) as Rig;
const joint = (bone: string, end: 'head' | 'tail' = 'head'): THREE.Vector3 => {
  const ids = rig.joints[rig.bones[bone][end]];
  return ids.reduce((s, i) => s.add(V[i]), new THREE.Vector3()).divideScalar(ids.length);
};
const origin = joint('upperleg01.L').add(joint('upperleg01.R')).multiplyScalar(0.5);
for (const v of V) v.sub(origin);

const weightsOf: Array<Map<string, number>> = Array.from({ length: SKIN }, () => new Map());
for (const [bone, list] of Object.entries((JSON.parse(weightText) as { weights: Record<string, Array<[number, number]>> }).weights)) {
  for (const [i, w] of list) if (i < SKIN) weightsOf[i].set(bone, w);
}

// Closed fists: the finger bones turn about the axis of the handle, thumbs lie against its end.
const J = Object.fromEntries((['R', 'L'] as const).map((s) => {
  const knuckles = [2, 3, 4, 5].map((f) => joint(`finger${f}-1.${s}`));
  const middle = knuckles.reduce((a, b) => a.clone().add(b)).multiplyScalar(0.25);
  const along = middle.clone().sub(joint(`wrist.${s}`)).normalize();
  const axis = knuckles[0].clone().sub(knuckles[3]).normalize();
  // Relaxed fingers bend a little, which tells the side of the palm.
  const tip = joint(`finger3-3.${s}`, 'tail').sub(joint(`finger3-1.${s}`));
  const palm = tip.addScaledVector(along, -tip.dot(along));
  palm.addScaledVector(axis, -palm.dot(axis)).normalize();
  const grip = middle.clone().addScaledVector(palm, 0.03).addScaledVector(along, 0.012);
  const turn = new THREE.Vector3().crossVectors(along, palm).normalize();
  for (let f = 1; f <= 5; f++) {
    const thumb = f === 1;
    const total = new THREE.Matrix4();
    const bones = [1, 2, 3].map((k) => `finger${f}-${k}.${s}`);
    const heads = bones.map((b) => joint(b));
    const angles = thumb ? [0.15, 0.35, 0.3] : [0.75, 1.25, 0.75];
    const moves = bones.map((_, k) => {
      const at = heads[k].clone().applyMatrix4(total);
      const step = new THREE.Matrix4().makeTranslation(at).multiply(new THREE.Matrix4().makeRotationAxis(turn, angles[k])).multiply(new THREE.Matrix4().makeTranslation(at.clone().negate()));
      total.premultiply(step);
      return total.clone();
    });
    for (let i = 0; i < SKIN; i++) {
      const shift = new THREE.Vector3();
      bones.forEach((b, k) => {
        const w = weightsOf[i].get(b);
        if (w) shift.addScaledVector(V[i].clone().applyMatrix4(moves[k]).sub(V[i]), w);
      });
      V[i].add(shift);
    }
  }
  return [s, { grip, axis, palm }];
}));

/** The rower's bone for a bone of the original skeleton. */
function merged(bone: string): number {
  const side = bone.endsWith('.L') ? -1 : 1;
  const name = bone.replace(/\.[LR]$/, '');
  if (/^upperleg/.test(name)) return sideBone('thigh', side);
  if (/^lowerleg/.test(name)) return sideBone('shin', side);
  if (/^(foot|toe)/.test(name)) return sideBone('foot', side);
  if (/^(clavicle|shoulder)/.test(name)) return sideBone('clavicle', side);
  if (/^upperarm/.test(name)) return sideBone('upperArm', side);
  if (name === 'lowerarm01') return sideBone('foreArm', side);
  if (name === 'lowerarm02') return sideBone('wrist', side);
  if (/^(wrist|metacarpal|finger)/.test(name)) return sideBone('hand', side);
  if (/^(root|pelvis|spine05)$/.test(name)) return CENTRE_BONES.indexOf('pelvis');
  if (/^spine0[34]$/.test(name)) return CENTRE_BONES.indexOf('spine');
  if (/^(spine0[12]|breast)$/.test(name)) return CENTRE_BONES.indexOf('chest');
  if (/^neck/.test(name)) return CENTRE_BONES.indexOf('neck');
  return CENTRE_BONES.indexOf('head');
}
const skinning = weightsOf.map((m) => {
  const sum = new Map<number, number>();
  for (const [b, w] of m) sum.set(merged(b), (sum.get(merged(b)) ?? 0) + w);
  return [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
});

// Clothes: the skin under them moves out by the thickness of the cloth and takes its colour.
const triangles = quads.flatMap((q) => (q.length === 4 ? [q[0], q[1], q[2], q[0], q[2], q[3]] : q));
const body = new THREE.BufferGeometry();
body.setAttribute('position', new THREE.Float32BufferAttribute(V.slice(0, SKIN).flatMap((v) => v.toArray()), 3));
body.setIndex(triangles);
body.computeVertexNormals();
const eye = joint('eye.L').add(joint('eye.R')).multiplyScalar(0.5);
const neckY = joint('neck01').y;
const share = (v: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => v.clone().sub(a).dot(b.clone().sub(a)) / b.distanceToSquared(a);
const colourOf: Colour[] = [];
for (let i = 0; i < SKIN; i++) {
  const v = V[i];
  const bone = skinning[i][0]?.[0] ?? 4;
  const s = v.x < 0 ? 'L' : 'R';
  const side = v.x < 0 ? -1 : 1;
  let colour: Colour = 'skin';
  let cloth = 0;
  if (bone === 4) {
    // Above the ears and behind them; `front` grows towards the face.
    const [up, front] = [v.y - eye.y, eye.z - v.z];
    if (up > 0.038 - 0.12 * front) [colour, cloth] = ['cap', 0.009];
    else if (up > -0.03 && front < -0.085) [colour, cloth] = ['hair', 0.004];
    else if (Math.abs(up + 0.064) < 0.008 && front > 0 && Math.abs(v.x) < 0.027) colour = 'lips';
  } else if (bone < 3 || bone === sideBone('clavicle', side)) {
    if (v.y < 0.1) [colour, cloth] = ['shorts', 0.006];
    else if (v.y < neckY - 0.012) [colour, cloth] = ['shirt', 0.006];
  } else if (bone === sideBone('thigh', side)) {
    if (share(v, joint(`upperleg01.${s}`), joint(`lowerleg01.${s}`)) < 0.6) [colour, cloth] = ['shorts', 0.007];
  } else if (bone === sideBone('upperArm', side)) {
    const t = share(v, joint(`upperarm01.${s}`), joint(`lowerarm01.${s}`));
    if (t < 0.5) [colour, cloth] = [t > 0.42 ? 'trim' : 'shirt', 0.007];
  } else if (bone === sideBone('shin', side)) {
    if (share(v, joint(`lowerleg01.${s}`), joint(`foot.${s}`)) > 0.72) [colour, cloth] = ['sock', 0.003];
  }
  colourOf.push(colour);
  const n = new THREE.Vector3().fromBufferAttribute(body.getAttribute('normal'), i);
  body.getAttribute('position').setXYZ(i, ...v.clone().addScaledVector(n, cloth).toArray());
}

// The feet are in shoes, which belong to the boat.
const ankleY = joint('foot.L').y;
const inShoe = (i: number) => skinning[i][0]?.[0] === sideBone('foot', V[i].x < 0 ? -1 : 1) && V[i].y < ankleY - 0.01;
const shown: number[] = [];
for (let t = 0; t < triangles.length; t += 3) if (!triangles.slice(t, t + 3).every(inShoe)) shown.push(...triangles.slice(t, t + 3));
body.setIndex(shown);

// Thin out. The modifier moves corners onto each other, so every point left is one of the skin and keeps its bones.
body.deleteAttribute('normal');
const used = new Set(shown);
const at = body.getAttribute('position');
const key = (x: number, y: number, z: number) => [x, y, z].map((c) => Math.fround(c).toFixed(6)).join();
const original = new Map<string, number>();
for (const i of used) original.set(key(at.getX(i), at.getY(i), at.getZ(i)), i);
const compact = new THREE.BufferGeometry();
const renumber = new Map([...used].map((i, k) => [i, k]));
compact.setAttribute('position', new THREE.Float32BufferAttribute([...used].flatMap((i) => [at.getX(i), at.getY(i), at.getZ(i)]), 3));
compact.setIndex(shown.map((i) => renumber.get(i)!));
const thin = await new SimplifyModifier().modify(compact, used.size - KEEP);

const positions: number[] = [];
const colors: number[] = [];
const bones: number[] = [];
const weights: number[] = [];
const indices: number[] = [];
const p = thin.getAttribute('position');
for (let i = 0; i < p.count; i++) {
  const from = original.get(key(p.getX(i), p.getY(i), p.getZ(i)));
  if (from === undefined) throw new Error('A point is not on the skin');
  positions.push(p.getX(i), p.getY(i), p.getZ(i));
  colors.push(...COLOURS[colourOf[from]]);
  const w = skinning[from];
  const total = w.reduce((s, [, x]) => s + x, 0);
  const bytes = w.map(([, x]) => Math.floor((x / total) * 255));
  bytes[0] += 255 - bytes.reduce((a, b) => a + b, 0);
  for (let k = 0; k < 4; k++) {
    bones.push(w[k]?.[0] ?? 0);
    weights.push(bytes[k] ?? 0);
  }
}
indices.push(...Array.from(thin.getIndex()!.array));

/** Adds a rigid piece to the head, its corners in columns of `rows`. */
function addSheet(grid: THREE.Vector3[][], colour: Colour): void {
  const first = positions.length / 3;
  const rows = grid[0].length;
  for (const v of grid.flat()) {
    positions.push(...v.toArray());
    colors.push(...COLOURS[colour]);
    bones.push(4, 0, 0, 0);
    weights.push(255, 0, 0, 0);
  }
  for (let c = 0; c + 1 < grid.length; c++) for (let r = 0; r + 1 < rows; r++) {
    const a = first + c * rows + r;
    indices.push(a, a + rows, a + 1, a + 1, a + rows, a + rows + 1);
  }
}
const arc = (n: number, half: number) => Array.from({ length: n + 1 }, (_, i) => -half + (2 * half * i) / n);
// Wrap-around sunglasses and the peak of the cap.
addSheet(arc(16, 1.4).map((a) => {
  // Lower over the nose and towards the temples than in front of the eyes.
  const low = -0.024 + 0.014 * Math.exp(-((a / 0.16) ** 2)) + 0.016 * (a / 1.4) ** 4;
  return [low, low * 0.5, 0.008, 0.017 - 0.006 * (a / 1.4) ** 4].map((y) => new THREE.Vector3(Math.sin(a) * 0.081, eye.y + y, eye.z + 0.052 - Math.cos(a) * 0.09));
}), 'glasses');
addSheet(arc(12, 1.2).map((a) => [0, 0.5, 1].map((t) => new THREE.Vector3(Math.sin(a) * (0.078 + 0.004 * t), eye.y + 0.052 + 0.012 * Math.cos(a) - 0.022 * t * Math.cos(a), eye.z + 0.052 - Math.cos(a) * (0.08 + 0.062 * t)))), 'cap');

const vec = (v: THREE.Vector3) => v.toArray().map((c) => Math.round(c * 1e4) / 1e4) as [number, number, number];
const header = {
  vertices: positions.length / 3,
  indices: indices.length,
  spine: vec(joint('spine04')),
  chest: vec(joint('spine02')),
  neck: vec(joint('neck01')),
  head: vec(joint('head')),
  side: {
    clavicle: vec(joint('clavicle.R')),
    shoulder: vec(joint('upperarm01.R')),
    elbow: vec(joint('lowerarm01.R')),
    wrist: vec(joint('wrist.R')),
    hip: vec(joint('upperleg01.R')),
    knee: vec(joint('lowerleg01.R')),
    ankle: vec(joint('foot.R')),
    grip: vec(J.R.grip),
    gripAxis: vec(J.R.axis),
    palm: vec(J.R.palm),
  },
};
const out = join(here, '../../public/models/rower.bin');
mkdirSync(dirname(out), { recursive: true });
const data = encodeRower({ header, positions: new Float32Array(positions), colors: new Uint8Array(colors), bones: new Uint8Array(bones), weights: new Uint8Array(weights), indices: new Uint16Array(indices) });
writeFileSync(out, data);
const h = header.side;
const d = (a: number[], b: number[]) => Math.hypot(...a.map((c, i) => c - b[i])).toFixed(3);
console.log(header, `${data.length} bytes, ${indices.length / 3} triangles`);
console.log('upper arm', d(h.shoulder, h.elbow), 'forearm', d(h.elbow, h.wrist), 'thigh', d(h.hip, h.knee), 'shin', d(h.knee, h.ankle));
