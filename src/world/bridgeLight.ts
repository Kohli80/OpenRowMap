import * as THREE from 'three';
import { eveningLight } from './arsElectronica';
import type { BridgeAxis } from './bridgeStyles';
import { Mesher, type Vec3 } from './mesher';
import { SURFACE, addSurfaces } from './surfaces';

// Light of a bridge in the evening, for bridges with the parameter `light` (the Eisenbahnbrücke in Linz): floodlights in
// the ground shine up its arches, which are therefore brightest near the deck, and small lamps line its outer paths.
// The steel glows by itself, without light sources of its own, which would cost time for every pixel (D7).

/** Lamps on both sides together; 84 are published for the Eisenbahnbrücke. */
export const LAMPS = 84;
/** Just above the railing, metres over the deck. */
const LAMP_HEIGHT = 1.3;
/** Share of the light that is left at the crown of the arches. */
const AT_CROWN = 0.62;

/** What is lit: steel, how brightly each of its corners is (0 to 1), and the places of the lamps. */
export class LitBridges {
  readonly steel = new Mesher();
  readonly glow: number[] = [];
  readonly lamps: Vec3[] = [];

  /** Takes the light for all steel drawn since the last call, and sets lamps along both sides of the bridge. */
  light(a: BridgeAxis, at: (t: number, v: number, y: number) => Vec3): void {
    const { positions } = this.steel;
    const first = this.glow.length;
    const up: number[] = [];
    for (let i = first * 3; i < positions.length; i += 3) {
      const t = (positions[i] - a.ox) * a.ux + (positions[i + 2] - a.oz) * a.uz;
      up.push(positions[i + 1] - a.deckAt(t));
    }
    const crown = up.reduce((m, y) => Math.max(m, y), 1);
    // Below the deck, where the piers stand, it stays dark.
    for (const y of up) this.glow.push(y < -1.2 ? 0 : 1 - (1 - AT_CROWN) * Math.min(1, Math.max(0, y / crown)));
    const each = LAMPS / 2;
    for (const side of [-1, 1]) {
      for (let k = 0; k < each; k++) {
        const t = a.t0 + ((a.t1 - a.t0) * (k + 0.5)) / each;
        const edge = a.edgeAt(t, side);
        this.lamps.push(at(t, edge.v + side * 0.1, edge.deck + LAMP_HEIGHT));
      }
    }
  }
}

/** Steel that glows white in the evening, brighter on the faces that look down to the floodlights. */
function litSteel(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.eveningLight = eveningLight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow * (0.86 - 0.14 * normal.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float eveningLight;\nvarying float vGlow;')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, vec3(1.0, 0.985, 0.94), eveningLight * vGlow);\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'lit-steel-v1';
  addSurfaces(material);
  return material;
}

/** Round bright points that never get smaller than a few pixels, or they would flicker far away. */
function lampMaterial(): THREE.PointsMaterial {
  const material = new THREE.PointsMaterial({ color: 0xfff6e6, size: 0.7 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.eveningLight = eveningLight;
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', 'gl_PointSize = clamp(gl_PointSize, 4.6, 14.0);\n#include <fog_vertex>');
    // By day they are not drawn at all. Solid points: the sky is painted over everything that is see-through.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float eveningLight;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (eveningLight < 0.5 || length(gl_PointCoord - 0.5) > 0.5) discard;');
  };
  return material;
}

export function buildLitBridges(lit: LitBridges): THREE.Object3D[] {
  if (lit.steel.indices.length === 0) return [];
  const geometry = lit.steel.geometry(false, SURFACE.concrete);
  geometry.setAttribute('glow', new THREE.Float32BufferAttribute(lit.glow, 1));
  const lamps = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lit.lamps.flat(), 3)), lampMaterial());
  lamps.name = 'bridge lamps';
  return [new THREE.Mesh(geometry, litSteel()), lamps];
}
