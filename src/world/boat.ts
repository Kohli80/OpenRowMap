import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BLADE_LEVER, CATCH, FINISH, type OarPose } from './strokeAnimator';

const HULL_LENGTH = 8;
const HULL_HALF_WIDTH = 0.24;
/** Height of the hull's upper edge above the water, metres. */
const GUNWALE = 0.13;
/** The open part of the boat, along z. */
const COCKPIT: [number, number] = [-0.75, 1.05];
const RIGGER = 0.8; // oarlock distance from the centre line
const PIVOT_HEIGHT = 0.4; // oarlock above the water
const OAR_INBOARD = 0.85;
const OAR_OUTBOARD = 2.05;

// The rower (1.85 m tall), facing the stern (-z). Lengths in metres.
const HIP_HEIGHT = 0.34;
const HIP_CENTRE = 0.25; // hip position along z with the seat in the middle
const SEAT_TRAVEL = 0.86; // seat metres per metre of `slide`
const FOOT: [number, number, number] = [0.1, 0.2, -0.33];
const THIGH = 0.46;
const SHIN = 0.45;
const TORSO = 0.5; // hip to shoulder
const SHOULDER = 0.19;
const UPPER_ARM = 0.32;
const FOREARM = 0.3;

const COLORS = {
  hull: 0xf0b429,
  deck: 0xf4f1e8,
  stripe: 0xb3261e,
  inside: 0x3a3f45,
  metal: 0xaeb4ba,
  carbon: 0x24272b,
  blade: 0x1c62a8,
  bladeTip: 0xf4f4f4,
  grip: 0x4a7a3a,
  skin: 0xd9a07a,
  hair: 0x4a3324,
  shirt: 0xc23b2a,
  shorts: 0x1d2a3d,
  shoe: 0xe8e8e8,
  glasses: 0x15181c,
  cap: 0xf5f5f2,
};

/** Blade centre distance from the oarlock along the oar. */
const BLADE_OUT = BLADE_LEVER; // OAR_OUTBOARD - 0.2

/**
 * World positions (x, z) of the left and right blade for an oar pose, with the boat at
 * (x, z) turned by `heading` (Three.js rotation.y; the bow points along +z before turning).
 */
export function bladePositions(sweep: number, x: number, z: number, heading: number): Array<[number, number]> {
  // In the boat frame both blades sit at the same distance along +z; x is mirrored.
  const across = RIGGER + BLADE_OUT * Math.cos(sweep);
  const along = -BLADE_OUT * Math.sin(sweep);
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  return [-across, across].map((lx) => [x + lx * cos + along * sin, z - lx * sin + along * cos]);
}

/** Joints of one side of the rower in the boat frame, for a pose. */
export interface Limbs {
  hip: THREE.Vector3;
  knee: THREE.Vector3;
  foot: THREE.Vector3;
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  hand: THREE.Vector3;
}

/** Oar tilt about the oarlock so that the blade is `lift` metres above the water. */
const oarTilt = (lift: number) => Math.asin(Math.max(-1, Math.min(1, (lift - PIVOT_HEIGHT) / OAR_OUTBOARD)));

/** Upper body angle from upright: negative towards the stern (catch), positive towards the bow (finish). */
export function torsoLean(sweep: number): number {
  const t = Math.max(0, Math.min(1, (sweep - CATCH) / (FINISH - CATCH)));
  return -0.45 + 0.8 * t * t * (3 - 2 * t);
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

/** Where the rower's joints are on one side (1 = +x) for an oar pose. */
export function limbsFor(p: OarPose, side: 1 | -1): Limbs {
  const lean = torsoLean(p.sweep);
  const hipZ = HIP_CENTRE + p.slide * SEAT_TRAVEL;
  const hip = new THREE.Vector3(side * 0.1, HIP_HEIGHT, hipZ);
  const foot = new THREE.Vector3(side * FOOT[0], FOOT[1], FOOT[2]);
  const knee = bend(hip, foot, THIGH, SHIN, new THREE.Vector3(side * 0.25, 1, 0));
  const shoulder = new THREE.Vector3(side * SHOULDER, HIP_HEIGHT + TORSO * Math.cos(lean), hipZ + TORSO * Math.sin(lean));
  // The handle: the inboard end of the oar; the hands cross mid-drive, one just above the other.
  const inboard = OAR_INBOARD - 0.07;
  const tilt = oarTilt(p.lift);
  const hand = new THREE.Vector3(
    side * (RIGGER - inboard * Math.cos(p.sweep) * Math.cos(tilt)),
    PIVOT_HEIGHT - inboard * Math.sin(tilt) + side * 0.02,
    inboard * Math.sin(p.sweep) * Math.cos(tilt),
  );
  const elbow = bend(shoulder, hand, UPPER_ARM, FOREARM, new THREE.Vector3(side * 0.7, -0.6, 0.5));
  return { hip, knee, foot, shoulder, elbow, hand };
}

export interface Boat {
  group: THREE.Group;
  setOars(pose: OarPose): void;
}

/** A geometry in one colour, ready to merge. */
function tinted(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  const c = new THREE.Color(color);
  const n = out.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

/** A round bar from a to b. */
function bar(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, segments = 8): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(rb, ra, d.length(), segments);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

const halfWidth = (t: number) => HULL_HALF_WIDTH * Math.max(0.02, 1 - Math.abs(t) ** 2.3) ** 0.85;

/** Surface through cross-sections; `section(t)` gives the points of the section at t in [-1, 1]. */
function loft(from: number, to: number, stations: number, section: (t: number) => Array<[number, number]>): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  let k = 0;
  for (let s = 0; s <= stations; s++) {
    const t = from + ((to - from) * s) / stations;
    const pts = section(t);
    k = pts.length;
    for (const [x, y] of pts) positions.push(x, y, (t * HULL_LENGTH) / 2);
  }
  for (let s = 0; s < stations; s++) {
    for (let i = 0; i < k - 1; i++) {
      const a = s * k + i;
      index.push(a, a + k, a + 1, a + 1, a + k, a + k + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Hull, decks, cockpit and riggers in one geometry. */
function hullGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Sheer: the gunwale rises a little towards the ends.
  const sheer = (t: number) => GUNWALE + 0.05 * t * t;
  const arc = (t: number, a0: number, a1: number): Array<[number, number]> =>
    Array.from({ length: 7 }, (_, i) => {
      const a = a0 + ((a1 - a0) * i) / 6;
      return [Math.cos(a) * halfWidth(t), sheer(t) + Math.sin(a) * (0.24 * (1 - 0.55 * t * t))];
    });
  // Hull below the gunwale, with a coloured stripe along its upper edge.
  parts.push(tinted(loft(-1, 1, 40, (t) => arc(t, 0, -Math.PI)), COLORS.hull));
  for (const s of [1, -1]) {
    const strip = (t: number): Array<[number, number]> => [
      [s * (halfWidth(t) + 0.004), sheer(t) + s * 0.012],
      [s * (halfWidth(t) + 0.004), sheer(t) - s * 0.012],
    ];
    parts.push(tinted(loft(-0.98, 0.98, 40, strip), COLORS.stripe));
  }
  // Crowned decks fore and aft of the cockpit.
  const deck = (t: number): Array<[number, number]> =>
    Array.from({ length: 7 }, (_, i) => {
      const u = 1 - i / 3;
      return [-u * halfWidth(t), sheer(t) + 0.055 * (1 - u * u) * (1 - t * t * 0.6)];
    });
  const [c0, c1] = COCKPIT.map((z) => z / (HULL_LENGTH / 2));
  parts.push(tinted(loft(-1, c0, 16, deck), COLORS.deck), tinted(loft(c1, 1, 16, deck), COLORS.deck));
  // Cockpit: floor and a raised edge all around.
  const length = COCKPIT[1] - COCKPIT[0];
  const middle = (COCKPIT[0] + COCKPIT[1]) / 2;
  parts.push(tinted(new THREE.PlaneGeometry(HULL_HALF_WIDTH * 1.9, length).rotateX(-Math.PI / 2).translate(0, 0.05, middle), COLORS.inside));
  for (const s of [1, -1]) {
    parts.push(tinted(new THREE.BoxGeometry(0.02, 0.11, length).translate(s * (HULL_HALF_WIDTH - 0.015), GUNWALE + 0.04, middle), COLORS.deck));
    parts.push(tinted(new THREE.BoxGeometry(0.02, 0.02, length * 0.75).translate(s * 0.09, 0.16, middle + 0.12), COLORS.metal));
  }
  for (const z of COCKPIT) parts.push(tinted(new THREE.BoxGeometry(HULL_HALF_WIDTH * 1.95, 0.12, 0.02).translate(0, GUNWALE + 0.04, z), COLORS.deck));
  // Foot plate and shoes.
  parts.push(tinted(new THREE.BoxGeometry(0.36, 0.26, 0.02).rotateX(-0.75).translate(0, 0.16, FOOT[2] - 0.08), COLORS.carbon));
  for (const s of [1, -1]) {
    parts.push(tinted(new THREE.SphereGeometry(1, 10, 8).scale(0.05, 0.13, 0.055).rotateX(-0.75).translate(s * FOOT[0], FOOT[1] + 0.01, FOOT[2] - 0.01), COLORS.shoe));
    // Rigger: two stays to the oarlock, a brace below and the pin.
    const lock = new THREE.Vector3(s * RIGGER, PIVOT_HEIGHT - 0.05, 0);
    for (const z of [-0.42, 0.42]) parts.push(tinted(bar(new THREE.Vector3(s * (HULL_HALF_WIDTH - 0.01), GUNWALE + 0.08, z), lock, 0.017, 0.013), COLORS.metal));
    parts.push(tinted(bar(new THREE.Vector3(s * (HULL_HALF_WIDTH - 0.01), GUNWALE, 0), lock, 0.012, 0.01), COLORS.metal));
    parts.push(tinted(bar(new THREE.Vector3(s * RIGGER, PIVOT_HEIGHT - 0.07, 0), new THREE.Vector3(s * RIGGER, PIVOT_HEIGHT + 0.06, 0), 0.014, 0.014), COLORS.carbon));
    parts.push(tinted(new THREE.BoxGeometry(0.05, 0.07, 0.06).translate(s * RIGGER, PIVOT_HEIGHT, 0), COLORS.carbon));
  }
  // Bow ball.
  parts.push(tinted(new THREE.SphereGeometry(0.035, 8, 6).translate(0, GUNWALE + 0.05, HULL_LENGTH / 2 + 0.01), COLORS.bladeTip));
  return mergeGeometries(parts);
}

/** Upper body above the hip (origin), upright: shirt, shorts, neck. */
function torsoGeometry(): THREE.BufferGeometry {
  const profile = (pts: Array<[number, number]>) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 16).scale(1.15, 1, 0.72);
  return mergeGeometries([
    tinted(profile([[0, -0.1], [0.12, -0.09], [0.155, -0.02], [0.15, 0.07]]), COLORS.shorts),
    tinted(profile([[0.152, 0.06], [0.142, 0.16], [0.16, 0.3], [0.178, 0.42], [0.16, 0.5], [0.1, 0.55], [0.055, 0.57]]), COLORS.shirt),
    tinted(new THREE.CylinderGeometry(0.05, 0.058, 0.12, 10).translate(0, 0.6, 0), COLORS.skin),
  ]);
}

/** Head around the origin, looking towards -z: face, hair, cap and sunglasses. */
function headGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    tinted(new THREE.SphereGeometry(0.105, 16, 12).scale(0.88, 1.18, 1), COLORS.skin),
    tinted(new THREE.SphereGeometry(0.11, 14, 10, 0, Math.PI, 0.5, 1.6).scale(0.9, 1.1, 1.02), COLORS.hair),
    tinted(new THREE.SphereGeometry(0.114, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.93, 0.95, 1.03).translate(0, 0.035, 0), COLORS.cap),
    tinted(new THREE.CylinderGeometry(0.085, 0.085, 0.012, 14).scale(1, 1, 1.1).translate(0, 0.042, -0.095), COLORS.cap),
    tinted(new THREE.BoxGeometry(0.15, 0.035, 0.03).translate(0, 0.012, -0.093), COLORS.glasses),
    tinted(new THREE.ConeGeometry(0.018, 0.045, 6).translate(0, -0.02, -0.108), COLORS.skin),
  ]);
}

/** A limb of length 1 along +y with rounded ends (the ends keep their shape: lengths are 0.3-0.46 m). */
function limbGeometry(r0: number, r1: number, length: number, color: number, sleeve?: { color: number; upTo: number }): THREE.BufferGeometry {
  const at = (t: number) => r0 + (r1 - r0) * t;
  const tube = (from: number, to: number, grow: number) => new THREE.CylinderGeometry(at(to) + grow, at(from) + grow, (to - from) * length, 10).translate(0, ((from + to) / 2) * length, 0);
  const parts = [
    tinted(new THREE.SphereGeometry(r0, 10, 8), sleeve ? sleeve.color : color),
    tinted(tube(0, 1, 0), color),
    tinted(new THREE.SphereGeometry(r1, 10, 8).translate(0, length, 0), color),
  ];
  if (sleeve) parts.push(tinted(tube(0, sleeve.upTo, 0.008), sleeve.color));
  return mergeGeometries(parts);
}

/** Oar shaft with sleeve, collar and grip along +x (outboard) from the oarlock. */
function shaftGeometry(): THREE.BufferGeometry {
  const v = (x: number) => new THREE.Vector3(x, 0, 0);
  return mergeGeometries([
    tinted(bar(v(-OAR_INBOARD + 0.13), v(OAR_OUTBOARD - 0.4), 0.021, 0.016), COLORS.carbon),
    tinted(bar(v(-0.16), v(0.12), 0.026, 0.026), COLORS.blade),
    tinted(bar(v(-0.06), v(-0.03), 0.042, 0.042), COLORS.bladeTip),
    tinted(bar(v(-OAR_INBOARD), v(-OAR_INBOARD + 0.14), 0.018, 0.018), COLORS.grip),
    // The hand on the grip.
    tinted(new THREE.SphereGeometry(1, 10, 8).scale(0.05, 0.036, 0.045).translate(-OAR_INBOARD + 0.07, 0, 0), COLORS.skin),
  ]);
}

/** Hatchet blade in the x-y plane (upright, as in the water), its middle at BLADE_OUT along +x. */
function bladeGeometry(): THREE.BufferGeometry {
  const outline = (x0: number, x1: number) => {
    // Deeper below the shaft than above, rounded corners.
    const top = (x: number) => 0.03 + 0.055 * Math.min(1, (x + 0.24) / 0.2);
    const low = (x: number) => -0.03 - 0.115 * Math.min(1, (x + 0.24) / 0.16);
    const s = new THREE.Shape();
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      if (i === 0) s.moveTo(x, top(x));
      else s.lineTo(x, top(x));
    }
    for (let i = n; i >= 0; i--) {
      const x = x0 + ((x1 - x0) * i) / n;
      s.lineTo(x, low(x));
    }
    return new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false }).translate(BLADE_OUT, 0, -0.006);
  };
  return mergeGeometries([
    tinted(outline(-0.24, 0.13), COLORS.blade),
    tinted(outline(0.13, 0.22), COLORS.bladeTip),
    tinted(bar(new THREE.Vector3(OAR_OUTBOARD - 0.45, 0, 0), new THREE.Vector3(BLADE_OUT + 0.05, 0, 0), 0.017, 0.008), COLORS.carbon),
  ]);
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Single scull with a rower. The bow points along +z, so setting group.rotation.y to a route heading
 * turns it into the direction of travel. The rower's hands hold the oar handles and the feet stay on the
 * foot plate; knees and elbows bend to fit (two-bone limbs).
 */
export function buildBoat(): Boat {
  const group = new THREE.Group();
  group.name = 'boat';
  const glossy = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x555555, side: THREE.DoubleSide });
  const matt = new THREE.MeshLambertMaterial({ vertexColors: true });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(g, m);
    parent.add(mesh);
    return mesh;
  };

  add(hullGeometry(), glossy);
  const seat = add(tinted(new THREE.BoxGeometry(0.3, 0.035, 0.22), COLORS.carbon), matt);
  const torso = add(torsoGeometry(), matt);
  const head = add(headGeometry(), matt);

  const sides = ([-1, 1] as const).map((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * RIGGER, PIVOT_HEIGHT, 0);
    group.add(pivot);
    // The oar's own frame has +x outboard; the left one is turned around.
    const oar = new THREE.Group();
    if (side < 0) oar.rotation.y = Math.PI;
    pivot.add(oar);
    add(shaftGeometry(), glossy, oar);
    return {
      side,
      pivot,
      blade: add(bladeGeometry(), glossy, oar),
      thigh: add(limbGeometry(0.078, 0.055, THIGH, COLORS.skin, { color: COLORS.shorts, upTo: 0.6 }), matt),
      shin: add(limbGeometry(0.052, 0.036, SHIN, COLORS.skin), matt),
      upperArm: add(limbGeometry(0.05, 0.038, UPPER_ARM, COLORS.skin, { color: COLORS.shirt, upTo: 0.5 }), matt),
      forearm: add(limbGeometry(0.038, 0.027, FOREARM, COLORS.skin), matt),
    };
  });

  const direction = new THREE.Vector3();
  const place = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    mesh.position.copy(a);
    mesh.quaternion.setFromUnitVectors(UP, direction.subVectors(b, a).normalize());
  };

  const setOars = (p: OarPose) => {
    const tilt = oarTilt(p.lift);
    // Feathered (flat) during the recovery, upright in the water.
    const feather = (Math.PI / 2) * THREE.MathUtils.smoothstep(p.lift, 0.02, 0.12);
    const lean = torsoLean(p.sweep);
    const hipZ = HIP_CENTRE + p.slide * SEAT_TRAVEL;
    seat.position.set(0, HIP_HEIGHT - 0.12, hipZ);
    torso.position.set(0, HIP_HEIGHT, hipZ);
    torso.rotation.x = lean;
    head.position.set(0, HIP_HEIGHT + 0.72 * Math.cos(lean) + 0.02, hipZ + 0.72 * Math.sin(lean) - 0.02);
    head.rotation.x = lean * 0.25;
    for (const s of sides) {
      // Sweep: the oar is a lever about the oarlock. At the catch the handles are towards the
      // stern, so the blades point towards the bow (+z); the drive pulls them to the stern.
      s.pivot.rotation.y = s.side * p.sweep;
      s.pivot.rotation.z = s.side * tilt;
      s.blade.rotation.x = feather;
      const l = limbsFor(p, s.side);
      place(s.thigh, l.hip, l.knee);
      place(s.shin, l.knee, l.foot);
      place(s.upperArm, l.shoulder, l.elbow);
      place(s.forearm, l.elbow, l.hand);
    }
  };
  setOars({ sweep: 0, lift: 0.15, slide: 0 });
  return { group, setOars };
}
