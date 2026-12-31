import * as THREE from 'three';
import type { Mesher } from './mesher';

// Floodlight on sights at night (add-night-mode D9): the walls shine by themselves, without light sources.

/** Collects how strongly the corners of a mesher's faces are lit, for landmarks with the parameter `light`. */
export class Flood {
  private readonly strength: number[] = [];

  constructor(private readonly mesher: Mesher) {}

  /** Lights everything drawn from vertex `from` on, walls brightest at the foot, where the floodlights stand; roofs hardly. */
  light(from: number, foot: number, top: number): void {
    const { positions, normals } = this.mesher;
    while (this.strength.length < from) this.strength.push(0);
    for (let v = from; v < this.mesher.vertexCount; v++) {
      const up = Math.min(1, Math.max(0, (positions[v * 3 + 1] - foot) / (top - foot)));
      this.strength[v] = (1 - 0.5 * up) * (Math.abs(normals[v * 3 + 1]) < 0.6 ? 1 : 0.18);
    }
  }

  /** Without the attribute a mesh stays dark. */
  addTo(g: THREE.BufferGeometry): void {
    if (this.strength.length === 0) return;
    const out = new Uint8Array(this.mesher.vertexCount);
    this.strength.forEach((s, v) => (out[v] = Math.round(s * 255)));
    g.setAttribute('flood', new THREE.BufferAttribute(out, 1, true));
  }
}

/** Lets a material shine where the attribute `flood` says so. */
export function addFlood(material: THREE.Material): void {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float flood;\nvarying float vFlood;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlood = flood;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFlood;')
      .replace('#include <opaque_fragment>', 'if (nightLight > 0.5) outgoingLight += diffuseColor.rgb * vec3(1.0, 0.74, 0.42) * vFlood * 0.95;\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => `${key}-flood`;
}
