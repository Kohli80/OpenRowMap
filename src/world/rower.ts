import * as THREE from 'three';
import { BONE_COUNT, CENTRE_BONES, SIDE_BONES, sideBone, type RowerHeader, type RowerModel } from './rowerFormat';
import { CATCH, FINISH, type OarPose } from './strokeAnimator';

// The rower: a skinned body (tools/build-rower) moved by the oars. The hands hold the handles and the feet stay
// in the shoes; hips, back and shoulders follow the stroke, and knees and elbows bend to fit.

/** Height of the hip joints above the water, and their place along z with the seat in the middle of its slide. */
export const HIP_HEIGHT = 0.36;
const HIP_CENTRE = 0.375;
/** Seat metres per metre of `slide`. */
const SEAT_TRAVEL = 0.77;
/** Ankle joints (x is mirrored) and the angle of the foot plate. */
export const ANKLE = new THREE.Vector3(0.085, 0.21, -0.28);
export const FOOT_ANGLE = 0.8;

const X = new THREE.Vector3(1, 0, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

/** Seat position along z for a pose. */
export const seatZ = (p: OarPose): number => HIP_CENTRE + p.slide * SEAT_TRAVEL;

/** Upper body angle from upright: negative towards the stern (catch), positive towards the bow (finish). The back swings after the legs have started. */
export function torsoLean(sweep: number): number {
  const t = Math.max(0, Math.min(1, (sweep - CATCH) / (FINISH - CATCH)));
  const s = Math.max(0, (t - 0.15) / 0.85);
  return -0.4 + 0.74 * s * s * (3 - 2 * s);
}

/** Middle joint of a two-bone limb from a to b, bent towards `pole`. */
export function bend(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const axis = b.clone().sub(a);
  const d = Math.min(axis.length(), (l1 + l2) * 0.999);
  axis.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * Math.max(d, 1e-3));
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const side = pole.clone().addScaledVector(axis, -pole.dot(axis)).normalize();
  return a.clone().addScaledVector(axis, along).addScaledVector(side, out);
}

/** Turns axes along `dir` with their z axis towards `pole`. */
function axes(dir: THREE.Vector3, pole: THREE.Vector3): THREE.Quaternion {
  const y = dir.clone().normalize();
  const z = pole.clone().addScaledVector(y, -pole.dot(y)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
}
/** The turn that takes direction and pole of the standing body to those of the pose. */
const turn = (dir0: THREE.Vector3, pole0: THREE.Vector3, dir: THREE.Vector3, pole: THREE.Vector3) => axes(dir, pole).multiply(axes(dir0, pole0).invert());

const vec = (v: readonly [number, number, number], side: 1 | -1 = 1) => new THREE.Vector3(v[0] * side, v[1], v[2]);
const minus = (a: THREE.Vector3, b: THREE.Vector3) => a.clone().sub(b);
/** From the middle of a limb's ends to its middle joint: where it bends to. */
const bulge = (a: THREE.Vector3, m: THREE.Vector3, b: THREE.Vector3) => m.clone().sub(a.clone().add(b).multiplyScalar(0.5));

/** Joints of one side in the pose. */
export interface Limbs {
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
  hip: THREE.Vector3;
  knee: THREE.Vector3;
  ankle: THREE.Vector3;
}
/** Where a handle is: the middle of the fist and the direction along the handle towards its end. */
export interface Handle {
  grip: THREE.Vector3;
  inward: THREE.Vector3;
}

export interface RowerPose {
  /** One matrix per bone, from the standing body to the pose, in the frame of the boat. */
  bones: THREE.Matrix4[];
  limbs: Record<1 | -1, Limbs>;
}

/** Poses the rower for an oar pose; `handle` gives the handle on a side (1 = +x). */
export function poseRower(h: RowerHeader, p: OarPose, handle: (side: 1 | -1) => Handle): RowerPose {
  const bones = Array.from({ length: BONE_COUNT }, () => new THREE.Matrix4());
  /** Bone that turns by q and takes the joint `from` to `to`. */
  const put = (bone: number, from: THREE.Vector3, to: THREE.Vector3, q: THREE.Quaternion) => {
    bones[bone].compose(to.clone().sub(from.clone().applyQuaternion(q)), q, new THREE.Vector3(1, 1, 1));
  };
  // The back: a chain from the hips up. It rounds a little towards the catch, and the head stays level.
  // With the blades up the hands are lower, and the body follows them.
  const lean = torsoLean(p.sweep) - 0.5 * p.lift;
  const reach = Math.max(0, -lean);
  const angles = [lean * 0.8, lean - 0.12 * reach, lean * 1.05 - 0.35 * reach, lean * 0.6, lean * 0.2];
  const joints = [new THREE.Vector3(), vec(h.spine), vec(h.chest), vec(h.neck), vec(h.head)];
  CENTRE_BONES.forEach((_, i) => {
    const at = i === 0 ? new THREE.Vector3(0, HIP_HEIGHT, seatZ(p)) : joints[i].clone().applyMatrix4(bones[i - 1]);
    put(i, joints[i], at, new THREE.Quaternion().setFromAxisAngle(X, angles[i]));
  });
  const chest = bones[CENTRE_BONES.indexOf('chest')];
  const chestTurn = new THREE.Quaternion().setFromRotationMatrix(chest);

  const limbs = {} as Record<1 | -1, Limbs>;
  for (const side of [1, -1] as const) {
    const s = Object.fromEntries(Object.entries(h.side).map(([k, v]) => [k, vec(v, side)])) as Record<keyof RowerHeader['side'], THREE.Vector3>;
    const bone = (name: (typeof SIDE_BONES)[number]) => sideBone(name, side);
    // Hand: the fist closes around the handle, palm down.
    const { grip, inward } = handle(side);
    const handTurn = turn(s.gripAxis, s.palm, inward, DOWN);
    const wrist = grip.clone().add(minus(s.wrist, s.grip).applyQuaternion(handTurn));
    put(bone('hand'), s.grip, grip, handTurn);
    // Shoulder: reaches after the hand at the catch, pulled back at the finish.
    const clavicle = s.clavicle.clone().applyMatrix4(chest);
    const shoulder = s.shoulder.clone().applyMatrix4(chest);
    shoulder.add(new THREE.Vector3(-side * 0.02, -0.02, -0.025 + 0.12 * Math.max(0, lean) - 0.1 * reach));
    const clavicleTurn = new THREE.Quaternion().setFromUnitVectors(minus(s.shoulder, s.clavicle).applyQuaternion(chestTurn).normalize(), minus(shoulder, clavicle).normalize()).multiply(chestTurn);
    put(bone('clavicle'), s.shoulder, shoulder, clavicleTurn);
    // Arm: the forearm twists between elbow and hand.
    const elbow = bend(shoulder, wrist, s.shoulder.distanceTo(s.elbow), s.elbow.distanceTo(s.wrist), new THREE.Vector3(side * 0.55, -0.75, 0.45));
    const elbow0 = bulge(s.shoulder, s.elbow, s.wrist);
    const elbow1 = bulge(shoulder, elbow, wrist);
    put(bone('upperArm'), s.shoulder, shoulder, turn(minus(s.elbow, s.shoulder), elbow0, minus(elbow, shoulder), elbow1));
    const [fore0, fore1] = [minus(s.wrist, s.elbow), minus(wrist, elbow)];
    const atElbow = turn(fore0, elbow0, fore1, elbow1);
    const atHand = turn(fore0, s.palm, fore1, s.palm.clone().applyQuaternion(handTurn));
    put(bone('foreArm'), s.elbow, elbow, atElbow.clone().slerp(atHand, 0.2));
    put(bone('wrist'), s.wrist, wrist, atElbow.clone().slerp(atHand, 0.7));
    // Leg.
    const hip = s.hip.clone().applyMatrix4(bones[0]);
    const ankle = new THREE.Vector3(side * ANKLE.x, ANKLE.y, ANKLE.z);
    const knee = bend(hip, ankle, s.hip.distanceTo(s.knee), s.knee.distanceTo(s.ankle), new THREE.Vector3(side * 0.03, 1, 0));
    const knee0 = new THREE.Vector3(0, 0, -1);
    const knee1 = bulge(hip, knee, ankle);
    put(bone('thigh'), s.hip, hip, turn(minus(s.knee, s.hip), knee0, minus(knee, hip), knee1));
    put(bone('shin'), s.knee, knee, turn(minus(s.ankle, s.knee), knee0, minus(ankle, knee), knee1));
    put(bone('foot'), s.ankle, ankle, new THREE.Quaternion().setFromAxisAngle(X, FOOT_ANGLE));
    limbs[side] = { shoulder, elbow, wrist, hip, knee, ankle };
  }
  return { bones, limbs };
}

export interface Rower {
  /** Add to the boat's group. */
  object: THREE.Object3D;
  setPose(p: OarPose, handle: (side: 1 | -1) => Handle): void;
}

export function buildRower(model: RowerModel): Rower {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(model.positions, 3));
  const linear = new Float32Array(model.colors.length);
  const c = new THREE.Color();
  for (let i = 0; i < linear.length; i += 3) c.setRGB(model.colors[i] / 255, model.colors[i + 1] / 255, model.colors[i + 2] / 255, THREE.SRGBColorSpace).toArray(linear, i);
  g.setAttribute('color', new THREE.BufferAttribute(linear, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(model.bones, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(model.weights, 4, true));
  g.setIndex(new THREE.BufferAttribute(model.indices, 1));
  g.computeVertexNormals();
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  // Each bone's matrix holds the whole way from the standing body to the pose, so the inverses are identities.
  const bones = Array.from({ length: BONE_COUNT }, () => {
    const b = new THREE.Bone();
    b.matrixAutoUpdate = false;
    return b;
  });
  const object = new THREE.Group();
  object.name = 'rower';
  object.add(...bones, mesh);
  mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
  mesh.frustumCulled = false; // always in view, and its bounds change with every frame
  return {
    object,
    setPose(p, handle) {
      poseRower(model.header, p, handle).bones.forEach((m, i) => {
        bones[i].matrix.copy(m);
        bones[i].matrixWorldNeedsUpdate = true;
      });
    },
  };
}
