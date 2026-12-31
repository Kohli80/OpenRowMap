import * as THREE from 'three';
import { nightLight, nightOnly } from './nightLight';
import type { BridgeAxis } from './bridgeStyles';
import type { Lamps } from './lamps';
import { Mesher, type Ring, type Vec3 } from './mesher';
import { SURFACE, addSurfaces } from './surfaces';

// Light of the bridges at night (add-night-mode D9). Bridges with the parameter `light` are floodlit in the way of
// their style: arches white from below (Eisenbahnbrücke), side girders white panel by panel over warm pier heads
// (Nibelungenbrücke), masts and cables softly with a white line along the deck (VOEST-Brücke). The steel glows by
// itself, without light sources of its own, which would cost time for every pixel. All others have lamps.

/** Lamps on both sides together; 84 are published for the Eisenbahnbrücke. */
export const LAMPS = 84;
/** Just above the railing, metres over the deck. */
const LAMP_HEIGHT = 1.3;
/** Share of the light that is left at the crown of the arches. */
const AT_CROWN = 0.62;
/** Metres between lamps on masts, and between those on railings. */
export const MAST_SPACING = 32;
export const RAIL_SPACING = 24;
const MAST_HEIGHT = 8.5;

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [1, 0.985, 0.94];
const WARM: Rgb = [0.95, 0.5, 0.17];
const SOFT: Rgb = [1, 0.93, 0.8];

export type FloodStyle = 'arch' | 'girder' | 'mast';

/** What is lit: steel, colour and strength (0 to 1) of the light at each of its corners, and the lamps. */
export class LitBridges {
  readonly steel = new Mesher();
  readonly glow: number[] = [];
  /** Per corner: metres along a girder that is lit panel by panel, else 0. */
  readonly along: number[] = [];
  /** Lines of light along the decks, drawn at night only. */
  readonly lines = new Mesher();

  /** `covered` tells whether another deck goes on beside a place, so that nobody would see a lamp there. */
  constructor(readonly lamps?: Lamps, private readonly covered: (x: number, y: number, z: number) => boolean = () => false) {}

  private push(colour: Rgb, strength: number, along = 0): void {
    this.glow.push(...colour, strength);
    this.along.push(along);
  }

  /** Takes the light for all steel drawn since the last call; `heads` is the colour of the piers of a girder. */
  light(a: BridgeAxis, style: FloodStyle, heads?: THREE.Color): void {
    const { positions, normals, colors } = this.steel;
    const first = this.along.length;
    const up: number[] = [];
    const place: number[] = [];
    for (let i = first * 3; i < positions.length; i += 3) {
      const t = (positions[i] - a.ox) * a.ux + (positions[i + 2] - a.oz) * a.uz;
      place.push(t);
      up.push(positions[i + 1] - a.deckAt(t));
    }
    const crown = up.reduce((m, y) => Math.max(m, y), 1);
    up.forEach((y, k) => {
      const i = (first + k) * 3;
      // Below the deck, where the piers stand, it stays dark.
      if (style === 'arch') this.push(WHITE, y < -1.2 ? 0 : 1 - (1 - AT_CROWN) * Math.min(1, Math.max(0, y / crown)));
      else if (style === 'mast') this.push(SOFT, y < -4 ? 0.06 : 0.5 - 0.22 * Math.min(1, Math.max(0, y / crown)));
      else if (heads && Math.abs(colors[i] - heads.r) < 1e-4 && Math.abs(colors[i + 1] - heads.g) < 1e-4) this.push(WARM, y > -4 ? 0.48 : 0);
      else {
        const side = Math.abs(normals[i + 1]) < 0.3 && Math.abs(normals[i] * a.uz - normals[i + 2] * a.ux) > 0.7;
        this.push(WHITE, side ? 0.86 : 0.1, side ? place[k] - a.t0 + 1 : 0);
      }
    });
  }

  /** Small lamps close together along both sides of the deck. */
  beads(a: BridgeAxis, at: At, each: number, height = LAMP_HEIGHT, inset = -0.1): void {
    for (const side of [-1, 1]) for (let k = 0; k < each; k++) {
      const t = a.t0 + ((a.t1 - a.t0) * (k + 0.5)) / each;
      const edge = a.edgeAt(t, side);
      this.lamps?.add(at(t, edge.v - side * inset, edge.deck + height), 'white', 1.5);
    }
  }

  /** Lamps on masts beside the road, or on the railing of a footbridge. */
  row(a: BridgeAxis, at: At, kind: 'masts' | 'doubleMasts' | 'railing'): void {
    if (!this.lamps) return;
    const spacing = kind === 'railing' ? RAIL_SPACING : MAST_SPACING;
    const each = Math.max(1, Math.round((a.t1 - a.t0) / spacing));
    for (const side of [-1, 1]) for (let k = 0; k < each; k++) {
      const t = a.t0 + ((a.t1 - a.t0) * (k + 0.5)) / each;
      const edge = a.edgeAt(t, side);
      const beyond = at(t, edge.v + side * 3, edge.deck);
      if (this.covered(...beyond)) continue;
      if (kind === 'railing') {
        this.lamps.add(at(t, edge.v - side * 0.06, edge.deck + 1.2), 'warm', 1.5);
        continue;
      }
      const across: [number, number] = [a.uz * side, -a.ux * side];
      const twice = kind === 'doubleMasts';
      this.lamps.post(at(t, edge.v - side * 0.4, edge.deck), edge.deck + MAST_HEIGHT, twice ? a.ux : across[0], twice ? a.uz : across[1], twice ? 0.9 : 1.5, twice ? 2 : 1, twice ? 'warm' : 'street');
    }
  }

  /** A white line along the outer edges of the deck. */
  line(a: BridgeAxis, at: At): void {
    const steps = Math.max(1, Math.round((a.t1 - a.t0) / 8));
    for (const side of [-1, 1]) for (let k = 0; k < steps; k++) {
      const [p, q] = [k, k + 1].map((i) => {
        const t = a.t0 + ((a.t1 - a.t0) * i) / steps;
        const edge = a.edgeAt(Math.min(a.t1 - 0.05, Math.max(a.t0 + 0.05, t)), side);
        return { beyond: at(t, edge.v + side * 3, edge.deck), on: at(t, edge.v + side * 0.34, edge.deck - 0.35) };
      });
      if (this.covered(...p.beyond) && this.covered(...q.beyond)) continue;
      this.lines.beam(p.on, q.on, 0.22, new THREE.Color(1, 1, 1), false);
    }
  }

  /** Lamps on the walls of the gate houses of a weir, up- and downstream. */
  gates(houses: Ring[], height: number): void {
    for (const ring of houses) {
      const [cx, cz] = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
      ring.forEach(([x, z], i) => {
        const [x2, z2] = ring[(i + 1) % ring.length];
        // The narrow sides look up and down the river.
        const [mx, mz] = [(x + x2) / 2 - cx, (z + z2) / 2 - cz];
        const out = Math.hypot(mx, mz);
        const len = Math.hypot(x2 - x, z2 - z);
        if (len > 6.5 && i % 2 === 1) return;
        this.lamps?.add([cx + mx * (1 + 0.15 / out), height, cz + mz * (1 + 0.15 / out)], 'street', 2.4);
      });
    }
  }
}

type At = (t: number, v: number, y: number) => Vec3;

/** Steel that glows at night, brighter on the faces that look down to the floodlights. */
function litSteel(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.litNow = nightLight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 glow;\nattribute float along;\nvarying vec4 vGlow;\nvarying float vAlong;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = vec4(glow.rgb, glow.a * (0.86 - 0.14 * normal.y));\nvAlong = along;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float litNow;\nvarying vec4 vGlow;\nvarying float vAlong;')
      .replace(
        '#include <opaque_fragment>',
        `if (litNow > 0.5) {
  float glowing = vGlow.a;
  if (vAlong > 0.0) {
    // One lamp in each panel between two upright ribs, every 3.2 m; the ribs stay darker.
    float panel = abs(fract(vAlong / 3.2) - 0.5) * 2.0;
    float fine = 1.0 - smoothstep(0.25, 1.2, fwidth(vAlong));
    glowing *= mix(0.72, (1.0 - 0.45 * panel * panel) * (1.0 - 0.7 * smoothstep(0.88, 0.95, panel)), fine);
  }
  outgoingLight = mix(outgoingLight, vGlow.rgb, glowing);
}
#include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => 'lit-steel-v2';
  addSurfaces(material);
  return material;
}

export function buildLitBridges(lit: LitBridges): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  if (lit.steel.indices.length > 0) {
    const geometry = lit.steel.geometry(false, SURFACE.concrete);
    geometry.setAttribute('glow', new THREE.Float32BufferAttribute(lit.glow, 4));
    geometry.setAttribute('along', new THREE.Float32BufferAttribute(lit.along, 1));
    out.push(new THREE.Mesh(geometry, litSteel()));
  }
  if (lit.lines.indices.length > 0) {
    const lines = new THREE.Mesh(lit.lines.geometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.97, 1) }));
    lines.name = 'lines of light';
    out.push(nightOnly(lines));
  }
  return out;
}
