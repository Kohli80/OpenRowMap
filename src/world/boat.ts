import * as THREE from 'three';
import { FINE_LAYER } from './fineDetail';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ANKLE, FOOT_ANGLE, HIP_HEIGHT, buildRower, seatZ, type Handle } from './rower';
import type { RowerModel } from './rowerFormat';
import { SURFACE, addSurfaces } from './surfaces';
import { BLADE_LEVER, type OarPose } from './strokeAnimator';

// A racing single: about 8.2 m long and hardly wider than the rower. Lengths in metres.
const HULL_LENGTH = 8.2;
const HULL_HALF_WIDTH = 0.18;
/** Height of the hull's upper edge above the water. */
const GUNWALE = 0.14;
/** The open part of the boat, along z. */
const COCKPIT: [number, number] = [-0.72, 1.12];
const RIGGER = 0.8; // oarlock distance from the centre line
const PIVOT_HEIGHT = 0.4; // oarlock above the water
const OAR_INBOARD = 0.88;
const OAR_OUTBOARD = 2.05;
/** Middle of the fist from the oarlock. */
const GRIP = OAR_INBOARD - 0.06;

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
  shoe: 0xf2f2f2,
  sole: 0x2a2d31,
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

/** Oar tilt about the oarlock so that the blade is `lift` metres above the water. */
const oarTilt = (lift: number) => Math.asin(Math.max(-1, Math.min(1, (lift - PIVOT_HEIGHT) / OAR_OUTBOARD)));

/** Where the rower holds the oar on a side (1 = +x), in the frame of the boat. The left hand leads just above the right. */
export function handleAt(p: OarPose, side: 1 | -1): Handle {
  const tilt = oarTilt(p.lift);
  const inward = new THREE.Vector3(-side * Math.cos(p.sweep) * Math.cos(tilt), -Math.sin(tilt), Math.sin(p.sweep) * Math.cos(tilt));
  const grip = new THREE.Vector3(side * RIGGER, PIVOT_HEIGHT - side * 0.012, 0).addScaledVector(inward, GRIP);
  return { grip, inward };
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

/** A flat arm from a to b, `w0` to `w1` wide along the boat, `height` thick. */
function flatBar(a: THREE.Vector3, b: THREE.Vector3, w0: number, w1: number, height: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  const at = g.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const t = at.getY(i) + 0.5;
    at.setXYZ(i, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + at.getX(i) * height, a.z + (b.z - a.z) * t + at.getZ(i) * (w0 + (w1 - w0) * t));
  }
  // For arms towards +x this swaps two axes, so their faces would look inwards.
  if (b.x > a.x) g.setIndex(Array.from(g.getIndex()!.array).reverse());
  g.computeVertexNormals();
  return g;
}

const halfWidth = (t: number) => HULL_HALF_WIDTH * Math.max(0.012, 1 - Math.abs(t) ** 2.1) ** 0.9;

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
      // Both halves of a section are cut the same way, so that the normals along the middle are even.
      if (i < (k - 1) / 2) index.push(a, a + k, a + 1, a + 1, a + k, a + k + 1);
      else index.push(a, a + k, a + k + 1, a, a + k + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Hull, decks and cockpit in one geometry. */
function hullGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Sheer: the gunwale rises a little towards the ends.
  const sheer = (t: number) => GUNWALE + 0.05 * t * t;
  const arc = (t: number, a0: number, a1: number): Array<[number, number]> =>
    Array.from({ length: 7 }, (_, i) => {
      const a = a0 + ((a1 - a0) * i) / 6;
      return [Math.cos(a) * halfWidth(t), sheer(t) + Math.sin(a) * (0.25 * (1 - 0.5 * t * t))];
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
      return [-u * halfWidth(t), sheer(t) + 0.045 * (1 - u * u) * (1 - t * t * 0.6)];
    });
  const [c0, c1] = COCKPIT.map((z) => z / (HULL_LENGTH / 2));
  parts.push(tinted(loft(-1, c0, 16, deck), COLORS.deck), tinted(loft(c1, 1, 16, deck), COLORS.deck));
  // Cockpit: floor and a raised edge all around.
  const length = COCKPIT[1] - COCKPIT[0];
  const middle = (COCKPIT[0] + COCKPIT[1]) / 2;
  parts.push(tinted(loft(c0, c1, 8, (t) => [[0.018 - halfWidth(t), 0.05], [halfWidth(t) - 0.018, 0.05]]), COLORS.inside));
  for (const s of [1, -1]) {
    // Sides that follow the hull and are highest beside the rower.
    const rise = (t: number) => 0.02 + 0.075 * Math.sin((Math.PI * (t - c0)) / (c1 - c0)) ** 0.6;
    const board = (t: number): Array<[number, number]> => {
      const [x, y] = [halfWidth(t), sheer(t)];
      const pts: Array<[number, number]> = [[s * x, y - 0.01], [s * (x + 0.004), y + rise(t)], [s * (x - 0.014), y + rise(t)], [s * (x - 0.018), 0.05]];
      return s > 0 ? pts : pts.reverse();
    };
    parts.push(tinted(loft(c0, c1, 20, board), COLORS.deck));
    parts.push(tinted(new THREE.BoxGeometry(0.02, 0.02, length * 0.75).translate(s * 0.09, 0.16, middle + 0.12), COLORS.metal));
  }
  // Its ends reach from the floor up to the crown of the decks.
  for (const [z, t] of [[COCKPIT[0], c0], [COCKPIT[1], c1]]) {
    const low = halfWidth(t) - 0.018;
    const wall = new THREE.Shape([[-low, 0.05], ...deck(t), [low, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)));
    parts.push(tinted(new THREE.ShapeGeometry(wall).translate(0, 0, z), COLORS.deck));
  }
  // Splash guard behind the rower's back: a low V that throws waves off the deck.
  for (const s of [1, -1]) parts.push(tinted(new THREE.BoxGeometry(0.012, 0.09, 0.42).rotateY(-s * 0.42).translate(s * 0.085, GUNWALE + 0.09, COCKPIT[1] + 0.2), COLORS.deck));
  // Foot plate and shoes, tilted like the rower's feet.
  parts.push(tinted(new THREE.BoxGeometry(0.3, 0.02, 0.3).rotateX(FOOT_ANGLE).translate(0, ANKLE.y - 0.035, ANKLE.z - 0.14), COLORS.carbon));
  for (const s of [1, -1]) {
    const shoe = [
      tinted(new THREE.CapsuleGeometry(0.043, 0.17, 6, 12).rotateX(-Math.PI / 2).scale(1, 0.85, 1).translate(0, -0.045, -0.075), COLORS.shoe),
      tinted(new THREE.CylinderGeometry(0.047, 0.05, 0.075, 12).translate(0, -0.02, 0.012), COLORS.shoe),
      tinted(new THREE.BoxGeometry(0.075, 0.018, 0.25).translate(0, -0.085, -0.075), COLORS.sole),
      tinted(new THREE.BoxGeometry(0.09, 0.02, 0.035).translate(0, -0.012, -0.075), COLORS.sole),
    ];
    for (const g of shoe) parts.push(g.rotateX(FOOT_ANGLE).translate(s * ANKLE.x, ANKLE.y, ANKLE.z));
  }
  // Plate with the lane number on the bow.
  parts.push(tinted(new THREE.BoxGeometry(0.012, 0.17, 0.17).translate(0, GUNWALE + 0.14, HULL_LENGTH / 2 - 0.35), COLORS.bladeTip));
  // Bow ball.
  parts.push(tinted(new THREE.SphereGeometry(0.035, 8, 6).translate(0, GUNWALE + 0.05, HULL_LENGTH / 2 + 0.01), COLORS.bladeTip));
  return mergeGeometries(parts);
}

/** Both riggers with the oarlocks. */
function riggerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    // Wing rigger: a flat tapering arm from the gunwale to the oarlock with a stay towards the bow, then the pin.
    const lock = new THREE.Vector3(s * RIGGER, PIVOT_HEIGHT - s * 0.012 - 0.06, 0);
    const root = new THREE.Vector3(s * (HULL_HALF_WIDTH - 0.02), GUNWALE + 0.09, -0.12);
    const knee = new THREE.Vector3(s * 0.5, GUNWALE + 0.17, -0.05);
    parts.push(tinted(flatBar(root, knee, 0.2, 0.13, 0.024), COLORS.metal), tinted(flatBar(knee, lock, 0.13, 0.06, 0.02), COLORS.metal));
    parts.push(tinted(bar(new THREE.Vector3(s * (HULL_HALF_WIDTH - 0.01), GUNWALE + 0.08, 0.62), lock, 0.013, 0.011), COLORS.metal));
    parts.push(tinted(bar(lock, lock.clone().setY(lock.y + 0.14), 0.009, 0.009), COLORS.metal));
    parts.push(tinted(new THREE.BoxGeometry(0.035, 0.075, 0.018).translate(s * RIGGER, lock.y + 0.065, 0.034), COLORS.carbon));
    parts.push(tinted(new THREE.BoxGeometry(0.035, 0.016, 0.075).translate(s * RIGGER, lock.y + 0.028, 0), COLORS.carbon));
  }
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

/**
 * Single scull with a rower. The bow points along +z, so setting group.rotation.y to a route heading
 * turns it into the direction of travel.
 */
export function buildBoat(model: RowerModel): Boat {
  const group = new THREE.Group();
  group.name = 'boat';
  const glossy = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0x777777, side: THREE.DoubleSide });
  // Lacquer and carbon mirror the sky at flat angles, and the waves throw light on the hull.
  addSurfaces(glossy, true);
  // Seen from behind the boat, a glossy streak on the oar shafts is narrower than a pixel and looks like a dotted line.
  const satin = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 8, specular: 0x1c1c1c, side: THREE.DoubleSide });
  addSurfaces(satin, true);
  const add = (g: THREE.BufferGeometry, parent: THREE.Object3D = group, material = glossy) => {
    g.setAttribute('surface', new THREE.BufferAttribute(new Uint8Array(g.getAttribute('position').count).fill(material === glossy ? SURFACE.lacquer : SURFACE.none), 1));
    const mesh = new THREE.Mesh(g, material);
    parent.add(mesh);
    return mesh;
  };

  add(hullGeometry());
  // Riggers and oar shafts are not in the water's mirror: the waves break such thin things up into dark lines that
  // look like cracks.
  add(riggerGeometry()).layers.set(FINE_LAYER);
  // Seat with its two hollows and the wheels under it.
  const seat = add(
    mergeGeometries([
      tinted(new THREE.BoxGeometry(0.29, 0.022, 0.2), COLORS.carbon),
      ...[-1, 1].map((s) => tinted(new THREE.SphereGeometry(1, 12, 8).scale(0.075, 0.018, 0.085).translate(s * 0.075, 0.008, 0), COLORS.inside)),
      ...[-1, 1].flatMap((s) => [-0.08, 0.08].map((z) => tinted(new THREE.CylinderGeometry(0.018, 0.018, 0.014, 10).rotateZ(Math.PI / 2).translate(s * 0.09, -0.035, z), COLORS.metal))),
    ]),
  );
  const rower = buildRower(model);
  group.add(rower.object);

  const sides = ([-1, 1] as const).map((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * RIGGER, PIVOT_HEIGHT - side * 0.012, 0);
    group.add(pivot);
    // The oar's own frame has +x outboard; the left one is turned around.
    const oar = new THREE.Group();
    if (side < 0) oar.rotation.y = Math.PI;
    pivot.add(oar);
    add(shaftGeometry(), oar, satin).layers.set(FINE_LAYER);
    return { side, pivot, blade: add(bladeGeometry(), oar) };
  });

  const setOars = (p: OarPose) => {
    const tilt = oarTilt(p.lift);
    // Feathered (flat) during the recovery, upright in the water.
    const feather = (Math.PI / 2) * THREE.MathUtils.smoothstep(p.lift, 0.02, 0.12);
    seat.position.set(0, HIP_HEIGHT - 0.125, seatZ(p));
    for (const s of sides) {
      // Sweep: the oar is a lever about the oarlock. At the catch the handles are towards the
      // stern, so the blades point towards the bow (+z); the drive pulls them to the stern.
      s.pivot.rotation.y = s.side * p.sweep;
      s.pivot.rotation.z = s.side * tilt;
      s.blade.rotation.x = feather;
    }
    rower.setPose(p, (side) => handleAt(p, side));
  };
  setOars({ sweep: 0, lift: 0.15, slide: 0 });
  return { group, setOars };
}
