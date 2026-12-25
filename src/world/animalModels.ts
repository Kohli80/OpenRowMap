import * as THREE from 'three';
import { Mesher, type Vec3 } from './mesher';

// Models of the animals (add-animals): front at +z, feet or waterline at y = 0. Some parts swing about an axis across
// the body; the vertex shader moves them (see `animalMaterial`).

type Ring = [z: number, halfWidth: number, bottom: number, top: number];
type Paint = THREE.Color | ((up: number, along: number) => THREE.Color);

const C = (hex: number) => new THREE.Color(hex);
const BLACK = C(0x15161a);

class Body extends Mesher {
  /** Per vertex: height and z of the joint, greatest angle, phase. */
  private readonly limbs: number[] = [];

  /** Everything drawn by `draw` swings about the joint. */
  swing(y: number, z: number, angle: number, phase: number, draw: () => void): void {
    this.rest();
    draw();
    while (this.limbs.length / 4 < this.vertexCount) this.limbs.push(y, z, angle, phase);
  }

  private rest(): void {
    while (this.limbs.length / 4 < this.vertexCount) this.limbs.push(0, 0, 0, 0);
  }

  /** A round body along z through oval rings. */
  loft(rings: Ring[], paint: Paint, x = 0, sides = 10): void {
    const at = ([z, w, y0, y1]: Ring, k: number): Vec3 => {
      const a = (k / sides) * Math.PI * 2;
      return [x + Math.cos(a) * w, (y0 + y1) / 2 + (Math.sin(a) * (y1 - y0)) / 2, z];
    };
    const normal = (k: number): Vec3 => [Math.cos((k / sides) * Math.PI * 2), Math.sin((k / sides) * Math.PI * 2), 0];
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) {
      const up = Math.sin(((k + 0.5) / sides) * Math.PI * 2);
      const color = paint instanceof THREE.Color ? paint : paint(up, (rings[i][0] + rings[i + 1][0]) / 2);
      this.face([at(rings[i], k), at(rings[i], k + 1), at(rings[i + 1], k + 1), at(rings[i + 1], k)], normal(k + 0.5), color, [normal(k), normal(k + 1), normal(k + 1), normal(k)]);
    }
  }

  /** A bent tube through points, as thick as given at each of them. */
  tube(points: Vec3[], radii: number[], color: THREE.Color, sides = 7): void {
    const rings = points.map((p, i) => {
      const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
      const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      const s = new THREE.Vector3().crossVectors(d, Math.abs(d.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
      const t = new THREE.Vector3().crossVectors(d, s);
      return Array.from({ length: sides + 1 }, (_, k) => {
        const [c, e] = [Math.cos((k / sides) * Math.PI * 2), Math.sin((k / sides) * Math.PI * 2)];
        const n: Vec3 = [s.x * c + t.x * e, s.y * c + t.y * e, s.z * c + t.z * e];
        return { n, p: [p[0] + n[0] * radii[i], p[1] + n[1] * radii[i], p[2] + n[2] * radii[i]] as Vec3 };
      });
    });
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) {
      const q = [rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]];
      this.face(q.map((v) => v.p), q[0].n.map((v, j) => v + q[1].n[j]) as Vec3, color, q.map((v) => v.n));
    }
  }

  eyes(x: number, y: number, z: number, size: number): void {
    for (const s of [-1, 1]) this.box(s * x, z, 0, 1, size, size, y - size / 2, y + size / 2, BLACK);
  }

  build(): THREE.BufferGeometry {
    this.rest();
    return this.geometry().setAttribute('limb', new THREE.Float32BufferAttribute(this.limbs, 4));
  }
}

export type DuckKind = 'drake' | 'hen' | 'duckling';

/** A mallard on the water, 0.58 m long; it dips its bill now and then. */
export function duckGeometry(kind: DuckKind): THREE.BufferGeometry {
  const m = new Body();
  const [back, side, breast, head, bill] =
    kind === 'drake' ? [C(0x6d6358), C(0xbdbab2), C(0x5a3322), C(0x14523a), C(0xd2b132)] : kind === 'hen' ? [C(0x5b4632), C(0x8a6d4c), C(0x7d5f41), C(0x77604a), C(0xb0702c)] : [C(0x5c4a2c), C(0xd8bd5c), C(0xd8bd5c), C(0xc9ad50), C(0x4e4a45)];
  m.loft([[-0.3, 0.01, 0.12, 0.15], [-0.24, 0.05, 0.05, 0.15], [-0.12, 0.105, -0.05, 0.17], [0.04, 0.12, -0.06, 0.165], [0.16, 0.09, -0.05, 0.13], [0.23, 0.02, 0, 0.06]], (up, z) => (z > 0.09 ? breast : up > 0.45 ? back : z < -0.2 && kind === 'drake' ? BLACK : side));
  // Tail feathers, curled on the drake.
  m.tube([[0, 0.12, -0.26], [0, 0.17, -0.34]], [0.03, 0.008], kind === 'drake' ? C(0xe8e6de) : back, 5);
  m.swing(0.1, 0.16, 0.95, 0, () => {
    m.tube([[0, 0.07, 0.15], [0, 0.16, 0.19], [0, 0.25, 0.2]], [0.055, 0.04, 0.045], head);
    if (kind === 'drake') m.tube([[0, 0.135, 0.182], [0, 0.155, 0.188]], [0.05, 0.047], C(0xf0efe8));
    m.loft([[0.14, 0.01, 0.25, 0.28], [0.16, 0.036, 0.22, 0.305], [0.21, 0.046, 0.21, 0.315], [0.26, 0.032, 0.215, 0.29], [0.28, 0.012, 0.23, 0.265]], head);
    m.loft([[0.27, 0.022, 0.225, 0.262], [0.31, 0.02, 0.22, 0.24], [0.345, 0.022, 0.215, 0.227]], bill, 0, 6);
    m.eyes(0.04, 0.275, 0.235, 0.014);
  });
  return m.build();
}

/** A grey heron standing in shallow water, 0.95 m tall; its neck strikes now and then. */
export function heronGeometry(): THREE.BufferGeometry {
  const m = new Body();
  const [grey, dark, white, leg, bill] = [C(0x8e98a0), C(0x3a4048), C(0xe9ebea), C(0x7c7048), C(0xd39a3a)];
  for (const s of [-1, 1]) {
    m.tube([[s * 0.045, 0.52, -0.02], [s * 0.045, 0.27, 0.03], [s * 0.05, -0.15, 0]], [0.02, 0.012, 0.011], leg, 5);
  }
  m.loft([[-0.38, 0.01, 0.42, 0.45], [-0.25, 0.06, 0.45, 0.56], [-0.08, 0.1, 0.48, 0.69], [0.08, 0.085, 0.55, 0.74], [0.16, 0.03, 0.63, 0.73]], (up, z) => (z < -0.2 ? dark : up > -0.4 ? grey : white));
  // Dark flight feathers along the wing.
  for (const s of [-1, 1]) m.loft([[-0.34, 0.01, 0.43, 0.47], [-0.18, 0.02, 0.49, 0.58], [0.05, 0.015, 0.58, 0.66]], dark, s * 0.085, 6);
  m.swing(0.68, 0.12, 0.85, 0, () => {
    m.tube([[0, 0.66, 0.1], [0, 0.72, 0.2], [0, 0.82, 0.21], [0, 0.92, 0.14], [0, 1.02, 0.13], [0, 1.08, 0.17]], [0.055, 0.042, 0.032, 0.028, 0.026, 0.03], white);
    m.tube([[0, 0.7, 0.225], [0, 0.82, 0.24]], [0.012, 0.012], dark, 4);
    m.loft([[0.12, 0.01, 1.08, 1.1], [0.15, 0.028, 1.05, 1.12], [0.21, 0.03, 1.045, 1.115], [0.27, 0.016, 1.055, 1.09]], (up) => (up > 0.5 ? dark : white), 0, 8);
    m.tube([[0, 1.1, 0.15], [0, 1.06, 0.02]], [0.012, 0.003], dark, 4);
    m.tube([[0, 1.075, 0.26], [0, 1.055, 0.42]], [0.017, 0.003], bill, 5);
    m.eyes(0.026, 1.085, 0.235, 0.012);
  });
  return m.build();
}

/** A cormorant sitting upright, 0.8 m tall, or drying its spread wings. */
export function cormorantGeometry(drying: boolean): THREE.BufferGeometry {
  const m = new Body();
  const [black, bronze, white, bill] = [C(0x1b1e22), C(0x3a352c), C(0xd8d2c2), C(0xb09a62)];
  for (const s of [-1, 1]) m.tube([[s * 0.05, 0.14, -0.02], [s * 0.06, 0, 0.04]], [0.025, 0.02], black, 5);
  // The body leans back, so it is a tube from the tail to the neck.
  m.tube([[0, 0.02, -0.28], [0, 0.09, -0.18], [0, 0.2, -0.08], [0, 0.34, 0], [0, 0.46, 0.05], [0, 0.54, 0.07]], [0.03, 0.05, 0.1, 0.115, 0.08, 0.045], black, 9);
  m.swing(0.52, 0.06, -0.3, 1, () => {
    m.tube([[0, 0.52, 0.07], [0, 0.61, 0.1], [0, 0.69, 0.07], [0, 0.76, 0.08]], [0.05, 0.036, 0.03, 0.033], black);
    m.loft([[0.03, 0.012, 0.77, 0.8], [0.07, 0.033, 0.74, 0.81], [0.13, 0.027, 0.745, 0.8], [0.16, 0.012, 0.755, 0.785]], (up) => (up < -0.3 ? white : black), 0, 8);
    m.tube([[0, 0.772, 0.15], [0, 0.77, 0.23], [0, 0.755, 0.245]], [0.013, 0.008, 0.003], bill, 5);
  });
  for (const s of [-1, 1]) {
    if (!drying) {
      m.tube([[s * 0.09, 0.42, 0.02], [s * 0.11, 0.26, -0.08], [s * 0.05, 0.08, -0.2]], [0.035, 0.05, 0.012], bronze, 6);
      continue;
    }
    m.swing(0.42, -0.02, 0.12, 2.4, () => {
      const [shoulder, wrist, tip, trail, root]: Vec3[] = [[s * 0.07, 0.44, 0], [s * 0.34, 0.53, 0.02], [s * 0.6, 0.36, -0.02], [s * 0.36, 0.22, -0.08], [s * 0.08, 0.2, -0.08]];
      for (const side of [-1, 1]) m.face([shoulder, wrist, tip, trail, root], [0, 0, side], side > 0 ? black : bronze);
      m.tube([shoulder, wrist, tip], [0.024, 0.02, 0.006], black, 5);
    });
  }
  return m.build();
}

/** A fairway buoy in the colour of the instance, 2.1 m high, with room for a bird on top. */
export function buoyGeometry(): THREE.BufferGeometry {
  const m = new Body();
  const white = C(0xffffff);
  m.lathe(0, 0, -0.5, [[0, 0.7], [0.75, 0.85], [0.95, 0.75], [1.05, 0.4]], 14, white, 0, true);
  m.lathe(0, 0, 0.5, [[0, 0.34], [1.5, 0.2], [1.6, 0.2]], 10, white, 0, true);
  m.lathe(0, 0, 2.08, [[0, 0.24], [0.04, 0.24], [0.045, 0]], 10, C(0xb5b8ba));
  return m.build();
}
export const BUOY_TOP = 2.12;

/** Three timber piles tied together, as ships moor to on the Thames. */
export function pilesGeometry(): THREE.BufferGeometry {
  const m = new Body();
  const [wood, wet, iron] = [C(0x57514a), C(0x2f332a), C(0x3a3c3d)];
  for (const [x, z] of [[0, 0.3], [0.3, -0.2], [-0.3, -0.2]]) {
    m.lathe(x, z, -1.5, [[0, 0.21], [2.6, 0.2]], 9, wet, 0, true);
    m.lathe(x, z, 1.1, [[0, 0.2], [2, 0.19], [2.02, 0]], 9, wood, 0, true);
  }
  m.lathe(0, 0, 2.4, [[0, 0.5], [0.22, 0.5]], 12, iron, 0, true);
  return m.build();
}
export const PILE_TOP = 3.12;

/** A dog trotting on its lead, 0.55 m at the shoulder; the coat takes the colour of the instance. The lead ends at the walker's hand. */
export function dogGeometry(): THREE.BufferGeometry {
  const m = new Body();
  const [coat, light] = [C(0xffffff), C(0xc8c0b4)];
  m.loft([[-0.36, 0.03, 0.42, 0.5], [-0.3, 0.09, 0.34, 0.55], [-0.05, 0.1, 0.33, 0.55], [0.17, 0.12, 0.27, 0.57], [0.3, 0.08, 0.34, 0.56], [0.34, 0.03, 0.42, 0.52]], (up) => (up < -0.6 ? light : coat));
  for (const s of [-1, 1]) {
    m.swing(0.4, 0.22, 0.5, s > 0 ? 0 : Math.PI, () => m.tube([[s * 0.075, 0.42, 0.22], [s * 0.075, 0.2, 0.2], [s * 0.075, 0.02, 0.22], [s * 0.075, 0.01, 0.27]], [0.05, 0.03, 0.025, 0.022], coat, 6));
    m.swing(0.42, -0.26, 0.5, s > 0 ? Math.PI : 0, () => m.tube([[s * 0.075, 0.46, -0.25], [s * 0.08, 0.24, -0.22], [s * 0.08, 0.16, -0.31], [s * 0.08, 0.02, -0.28], [s * 0.08, 0.01, -0.23]], [0.07, 0.04, 0.026, 0.024, 0.022], coat, 6));
  }
  m.swing(0.5, -0.34, 0.35, 1, () => m.tube([[0, 0.49, -0.34], [0, 0.58, -0.48], [0, 0.7, -0.54]], [0.028, 0.024, 0.01], coat, 6));
  m.swing(0.52, 0.3, 0.07, 0, () => {
    m.tube([[0, 0.47, 0.27], [0, 0.62, 0.38]], [0.085, 0.062], coat);
    m.loft([[0.32, 0.03, 0.62, 0.7], [0.36, 0.068, 0.58, 0.74], [0.45, 0.065, 0.58, 0.73], [0.5, 0.04, 0.585, 0.675], [0.6, 0.032, 0.59, 0.65], [0.62, 0.01, 0.61, 0.64]], coat, 0, 8);
    m.beam([0, 0.64, 0.6], [0, 0.635, 0.63], 0.03, BLACK);
    for (const s of [-1, 1]) m.tube([[s * 0.055, 0.72, 0.38], [s * 0.085, 0.65, 0.39], [s * 0.08, 0.59, 0.4]], [0.02, 0.026, 0.008], light, 5);
    m.eyes(0.045, 0.685, 0.485, 0.018);
  });
  m.tube([[0, 0.53, 0.3], [0, 0.57, 0.34]], [0.085, 0.078], C(0xa32a24));
  m.tube([[0, 0.62, 0.28], [0.22, 0.66, -0.5], [0.44, 0.95, -1.36]], [0.009, 0.009, 0.009], C(0x2a2a2c), 4);
  return m.build();
}

/** The person holding the lead, in a jacket of the instance's colour. */
export function walkerGeometry(): THREE.BufferGeometry {
  const m = new Body();
  const [jacket, trousers, skin, hair, shoe] = [C(0xffffff), C(0x39414f), C(0xd8aa8a), C(0x4a3728), C(0x23211f)];
  for (const s of [-1, 1]) m.swing(0.92, 0, 0.42, s > 0 ? 0 : Math.PI, () => {
    m.tube([[s * 0.09, 0.95, 0], [s * 0.095, 0.5, 0.02], [s * 0.095, 0.08, -0.02]], [0.095, 0.065, 0.05], trousers);
    m.tube([[s * 0.095, 0.06, -0.06], [s * 0.1, 0.045, 0.16]], [0.055, 0.04], shoe, 6);
  });
  m.loft([[-0.13, 0.12, 0.92, 1.4], [-0.09, 0.2, 0.84, 1.46], [0.07, 0.2, 0.84, 1.46], [0.12, 0.12, 0.92, 1.38]], jacket);
  // The left arm swings, the right one holds the lead.
  m.swing(1.38, 0, 0.4, 0, () => {
    m.tube([[-0.21, 1.4, 0], [-0.26, 1.12, -0.02], [-0.25, 0.9, 0.05]], [0.06, 0.05, 0.04], jacket);
    m.beam([-0.25, 0.9, 0.05], [-0.25, 0.82, 0.07], 0.07, skin);
  });
  m.tube([[0.21, 1.4, 0], [0.26, 1.14, 0.02], [0.24, 1.0, 0.2]], [0.06, 0.05, 0.04], jacket);
  m.beam([0.24, 1.0, 0.2], [0.24, 0.98, 0.28], 0.07, skin);
  m.tube([[0, 1.42, 0], [0, 1.54, 0.01]], [0.06, 0.05], skin);
  m.lathe(0, 0.01, 1.5, [[0, 0.05], [0.06, 0.09], [0.14, 0.1], [0.22, 0.07], [0.25, 0]], 9, skin, 0, true);
  m.lathe(0, -0.015, 1.61, [[0, 0.112], [0.08, 0.1], [0.15, 0.05], [0.165, 0]], 9, hair, 0, true);
  return m.build();
}

/** A beaver swimming: head, wet back and flat tail at the surface, 1.2 m long. */
export function beaverGeometry(): THREE.BufferGeometry {
  const m = new Body();
  const [fur, dark, muzzle] = [C(0x5a3d26), C(0x3b2a1e), C(0x7a583b)];
  m.loft([[-0.42, 0.06, -0.12, -0.01], [-0.3, 0.16, -0.2, 0.05], [-0.08, 0.2, -0.24, 0.085], [0.14, 0.16, -0.2, 0.06], [0.28, 0.1, -0.14, 0.05]], (up) => (up > 0.5 ? dark : fur));
  m.loft([[0.22, 0.07, -0.08, 0.09], [0.3, 0.1, -0.06, 0.155], [0.41, 0.092, -0.05, 0.15], [0.48, 0.062, -0.035, 0.105], [0.52, 0.03, 0, 0.08]], (up, z) => (z > 0.44 ? muzzle : up > 0 ? fur : dark));
  m.box(0, 0.525, 0, 1, 0.03, 0.062, 0.02, 0.095, BLACK);
  for (const s of [-1, 1]) m.tube([[s * 0.075, 0.13, 0.3], [s * 0.09, 0.165, 0.29]], [0.026, 0.018], dark, 6);
  m.eyes(0.078, 0.1, 0.42, 0.02);
  // The tail beats slowly up and down.
  m.swing(-0.03, -0.4, 0.13, 0, () => m.loft([[-0.76, 0.02, -0.035, -0.015], [-0.7, 0.085, -0.045, 0], [-0.52, 0.085, -0.05, 0.005], [-0.4, 0.04, -0.06, 0]], C(0x33302d)));
  return m.build();
}

/** A harbour seal looking out of the water. */
export function sealGeometry(): THREE.BufferGeometry {
  const m = new Body();
  const [grey, pale] = [C(0x6f7479), C(0xa3a39b)];
  m.tube([[0, -0.5, -0.12], [0, -0.1, -0.05], [0, 0.12, 0], [0, 0.24, 0.02]], [0.24, 0.2, 0.155, 0.12], grey, 11);
  m.loft([[-0.1, 0.03, 0.2, 0.3], [-0.05, 0.11, 0.13, 0.36], [0.04, 0.13, 0.11, 0.38], [0.12, 0.105, 0.11, 0.345], [0.18, 0.075, 0.12, 0.27], [0.24, 0.05, 0.14, 0.24], [0.26, 0.015, 0.17, 0.22]], (up, z) => (up < -0.2 || z > 0.15 ? pale : grey));
  m.box(0, 0.262, 0, 1, 0.03, 0.044, 0.18, 0.222, BLACK);
  m.eyes(0.088, 0.268, 0.135, 0.036);
  for (const s of [-1, 1]) for (const up of [-0.02, 0, 0.02]) m.beam([s * 0.045, 0.18 + up * 0.5, 0.22], [s * 0.14, 0.16 + up * 2, 0.24], 0.004, C(0xd8d6cc));
  return m.build();
}

/**
 * Material whose limbs swing: `rate` in radians per second; `pause` 0 for a steady swing, near 1 for a rare short move
 * with rest in between.
 */
export function animalMaterial(clock: { value: number }, rate: number, pause = 0): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.animalTime = clock;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 limb;\nattribute float phase;\nuniform float animalTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
if (limb.z != 0.0) {
  float beat = sin(animalTime * ${rate.toFixed(3)} + phase * 6.2831853 + limb.w);
  ${pause > 0 ? `beat = smoothstep(${pause.toFixed(3)}, 1.0, beat);` : ''}
  float turn = limb.z * beat;
  vec2 arm = transformed.yz - limb.xy;
  transformed.yz = limb.xy + vec2(arm.x * cos(turn) - arm.y * sin(turn), arm.x * sin(turn) + arm.y * cos(turn));
}`,
    );
  };
  material.customProgramCacheKey = () => `animal-${rate}-${pause}`;
  return material;
}
