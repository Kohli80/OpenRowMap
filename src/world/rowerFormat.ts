/**
 * The rower's body as a skinned mesh (public/models/rower.bin), written by tools/build-rower/build.ts.
 * The file holds the length of a JSON header, the header, and the arrays. Metres; the origin lies between the
 * hip joints, y is up, the rower stands upright and looks towards -z, so the left side is at -x.
 */
export const CENTRE_BONES = ['pelvis', 'spine', 'chest', 'neck', 'head'] as const;
export const SIDE_BONES = ['clavicle', 'upperArm', 'foreArm', 'wrist', 'hand', 'thigh', 'shin', 'foot'] as const;
/** Bone numbers: the centre bones, then the side bones at +x (right), then those at -x (left). */
export const BONE_COUNT = CENTRE_BONES.length + 2 * SIDE_BONES.length;
export const sideBone = (bone: (typeof SIDE_BONES)[number], side: 1 | -1): number => CENTRE_BONES.length + (side > 0 ? 0 : SIDE_BONES.length) + SIDE_BONES.indexOf(bone);

type Vec = [number, number, number];

export interface RowerHeader {
  vertices: number;
  indices: number;
  /** Joints on the middle line. */
  spine: Vec;
  chest: Vec;
  neck: Vec;
  head: Vec;
  /** Joints of the right side (+x); the left side mirrors them. */
  side: Record<'clavicle' | 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle', Vec> & {
    /** Middle of the closed fist, where the handle runs through. */
    grip: Vec;
    /** Along the handle, towards the thumb. */
    gripAxis: Vec;
    /** Out of the palm. */
    palm: Vec;
  };
}

export interface RowerModel {
  header: RowerHeader;
  positions: Float32Array;
  /** sRGB, 3 per vertex. */
  colors: Uint8Array;
  /** 4 bone numbers and 4 weights (sum 255) per vertex. */
  bones: Uint8Array;
  weights: Uint8Array;
  indices: Uint16Array;
}

/** Positions are stored in units of 0.1 mm. */
const UNIT = 1e-4;

export function encodeRower(m: RowerModel): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(m.header));
  const head = (4 + text.length + 1) & ~1; // the 16-bit arrays start at an even offset
  const n = m.header.vertices;
  const out = new Uint8Array(head + n * 6 + m.header.indices * 2 + n * 11);
  const view = new DataView(out.buffer);
  view.setUint32(0, text.length, true);
  out.set(text, 4);
  let o = head;
  for (const v of m.positions) view.setInt16((o += 2) - 2, Math.round(v / UNIT), true);
  for (const v of m.indices) view.setUint16((o += 2) - 2, v, true);
  for (const a of [m.colors, m.bones, m.weights]) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

export function decodeRower(data: ArrayBuffer): RowerModel {
  const view = new DataView(data);
  const length = view.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as RowerHeader;
  let o = (4 + length + 1) & ~1;
  const n = header.vertices;
  if (o + n * 17 + header.indices * 2 !== data.byteLength) throw new Error('rower.bin is damaged');
  const positions = Float32Array.from(new Int16Array(data, o, n * 3), (v) => v * UNIT);
  o += n * 6;
  const indices = new Uint16Array(data, o, header.indices);
  o += header.indices * 2;
  const bytes = (k: number) => new Uint8Array(data, (o += n * k) - n * k, n * k);
  return { header, positions, indices, colors: bytes(3), bones: bytes(4), weights: bytes(4) };
}
