import * as THREE from 'three';
import { BLADE_LEVER, type OarPose } from './strokeAnimator';

const HULL_LENGTH = 7.5;
const HULL_WIDTH = 0.45;
const RIGGER = 0.8; // oarlock distance from the centre line
const OAR_INBOARD = 0.85;
const OAR_OUTBOARD = 2.05;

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

export interface Boat {
  group: THREE.Group;
  setOars(pose: OarPose): void;
}

/**
 * Low-poly single scull with a rower. The bow points along +z, so setting
 * group.rotation.y to a route heading turns it into the direction of travel.
 */
export function buildBoat(): Boat {
  const group = new THREE.Group();
  group.name = 'boat';
  const flat = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });

  // Hull: a box tapered towards bow and stern.
  const hullGeometry = new THREE.BoxGeometry(HULL_WIDTH, 0.22, HULL_LENGTH, 1, 1, 12);
  const pos = hullGeometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getZ(i) / (HULL_LENGTH / 2);
    pos.setX(i, pos.getX(i) * Math.max(0.05, 1 - t * t));
  }
  hullGeometry.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeometry, flat(0xf2c14e));
  hull.position.y = 0.05;
  group.add(hull);

  // Riggers.
  const rigger = new THREE.Mesh(new THREE.BoxGeometry(RIGGER * 2, 0.04, 0.06), flat(0x444444));
  rigger.position.set(0, 0.3, 0);
  group.add(rigger);

  // Rower on a sliding seat, facing the stern (-z).
  const rower = new THREE.Group();
  const shirt = flat(0xc8553d);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.6, 0.24), shirt);
  torso.position.y = 0.55;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), flat(0xe0b48a));
  head.position.y = 0.98;
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.7), flat(0x2d3a4a));
  legs.position.set(0, 0.28, -0.4);
  rower.add(torso, head, legs);
  group.add(rower);

  // Oars pivot at the oarlocks; each oar's handle points inboard, blade outboard.
  const oarMaterial = flat(0xeeeeee);
  const bladeMaterial = flat(0x1f6fb2);
  const makeOar = (side: 1 | -1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * RIGGER, 0.3, 0);
    const shaftLength = OAR_INBOARD + OAR_OUTBOARD;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(shaftLength, 0.04, 0.04), oarMaterial);
    shaft.position.x = side * (OAR_OUTBOARD - OAR_INBOARD) / 2;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.02, 0.18), bladeMaterial);
    blade.position.x = side * (OAR_OUTBOARD - 0.2);
    pivot.add(shaft, blade);
    group.add(pivot);
    return pivot;
  };
  const left = makeOar(-1);
  const right = makeOar(1);

  return {
    group,
    setOars(p) {
      // Sweep: the oar is a lever about the oarlock. At the catch the handles are towards the
      // stern, so the blades point towards the bow (+z); the drive pulls them to the stern.
      left.rotation.y = -p.sweep;
      right.rotation.y = p.sweep;
      // Lift: tilt so the blade tip sits `lift` metres above the water (pivot is 0.3 m up).
      const tilt = Math.asin(Math.max(-1, Math.min(1, (p.lift - 0.3) / OAR_OUTBOARD)));
      left.rotation.z = -tilt;
      right.rotation.z = tilt;
      rower.position.z = p.slide;
      torso.rotation.x = -p.slide * 0.8;
    },
  };
}
