import * as THREE from 'three';
import type { Street } from '../route/routeFormat';
import { toLine, pointOnLine } from './cyclists';
import { fineDetail } from './fineDetail';

// Streets along both banks (add-riverside-streets): asphalt with markings, laid on the ground. The traffic on them is
// that of the bridges, see bridgeTraffic.ts.

/** Metres between two cross-sections, and from the ground up to the asphalt. */
const STEP = 6;
const LIFT = 0.07;
/** Streets are drawn in squares of this size up to this distance, metres. */
const CELL = 300;
const RANGE = 650;

export function streetWidth(s: Pick<Street, 'rank' | 'oneway' | 'lanes'>): number {
  const usual = s.oneway ? (s.rank === 2 ? 2 : 1) : 2;
  const lanes = Math.min(6, Math.max(s.oneway ? 1 : 2, s.lanes ?? usual));
  return lanes * (s.rank === 2 ? 3.5 : 3) + (s.rank === 2 ? 1 : 0);
}

/** Centre line with heights every STEP metres; each lies above the ground over the whole width. */
export function layStreet(points: Array<[number, number]>, width: number, groundAt: (x: number, z: number) => number): { points: Array<[number, number]>; heights: number[] } {
  const line = toLine(points);
  const n = Math.max(1, Math.round(line.length / STEP));
  const out: Array<[number, number]> = [];
  const heights: number[] = [];
  for (let i = 0; i <= n; i++) {
    const p = pointOnLine(line, (i / n) * line.length);
    const at = (v: number) => groundAt(p.x - p.dz * v, p.z + p.dx * v);
    out.push([p.x, p.z]);
    heights.push(Math.max(at(0), at(width / 2), at(-width / 2)) + LIFT);
  }
  return { points: out, heights };
}

/** Asphalt with edge lines and a broken line between the lanes, from metres along and across the street. */
function streetMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ color: 0x5e5f62, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 street;\nvarying vec4 vStreet;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStreet = street;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vStreet;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  // x: along, y: across from the middle, z: half width, w: lanes; negative: no lines.
  vec2 fw = max(fwidth(vStreet.xy), vec2(1e-3));
  float half_ = vStreet.z;
  float lane = 2.0 * half_ / abs(vStreet.w);
  // Worn wheel tracks and patches.
  float track = abs(abs(fract((vStreet.y + half_) / lane) - 0.5) * lane - 0.8);
  diffuseColor.rgb *= 1.0 - 0.1 * (1.0 - smoothstep(0.1, 0.5, track));
  diffuseColor.rgb *= 0.94 + 0.12 * step(0.55, fract(sin(floor(vStreet.x / 23.0) * 12.9898 + half_) * 43758.5453));
  if (vStreet.w > 0.0) {
    float edge = abs(abs(vStreet.y) - (half_ - 0.35));
    float line = 1.0 - smoothstep(0.07, 0.07 + fw.y, edge);
    float between = abs(fract((vStreet.y + half_) / lane + 0.5) - 0.5) * lane;
    float inner = step(abs(vStreet.y), half_ - 0.6 * lane);
    line = max(line, inner * step(fract(vStreet.x / 9.0), 0.45) * (1.0 - smoothstep(0.06, 0.06 + fw.y, between)));
    // Lines thinner than a pixel fade.
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72), 0.85 * line * min(1.0, 0.14 / fw.y));
  }
}`,
      );
  };
  material.customProgramCacheKey = () => 'street-v1';
  return material;
}

/** Asphalt with given heights, such as on a bridge. */
export interface Lane3D {
  points: Array<[number, number]>;
  heights: number[];
  width: number;
  /** Lanes side by side; negative: without lines. */
  lanes: number;
}

export function buildStreets(streets: readonly Street[], groundAt: (x: number, z: number) => number, decks: readonly Lane3D[] = []): THREE.Group {
  const group = new THREE.Group();
  group.name = 'streets';
  const material = streetMaterial();
  const cells = new Map<string, { position: number[]; normal: number[]; street: number[]; index: number[] }>();
  // Main roads last, so they lie over the mouths of side streets.
  const onGround = [...streets]
    .sort((a, b) => a.rank - b.rank)
    .map((s): Lane3D => {
      const width = streetWidth(s);
      const { points, heights } = layStreet(s.points, width, groundAt);
      return { points, heights: heights.map((h) => h + s.rank * 0.015), width, lanes: Math.round(width / (s.rank === 2 ? 3.5 : 3)) * (s.rank === 0 ? -1 : 1) };
    });
  for (const { points, heights, width, lanes } of [...onGround, ...decks]) {
    let along = 0;
    for (let i = 1; i < points.length; i++) {
      const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const key = `${Math.floor(ax / CELL)}_${Math.floor(az / CELL)}`;
      const c = cells.get(key) ?? cells.set(key, { position: [], normal: [], street: [], index: [] }).get(key)!;
      const v0 = c.position.length / 3;
      // Cross-sections stand on the half angle of a bend, so pieces meet without gaps.
      for (const [k, d] of [[i - 1, 0], [i, len]] as const) {
        const [p, q] = [points[Math.max(0, k - 1)], points[Math.min(points.length - 1, k + 1)]];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const [nx, nz] = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
        for (const side of [-1, 1]) {
          const v = (side * width) / 2;
          c.position.push(points[k][0] + nx * v, heights[k], points[k][1] + nz * v);
          c.normal.push(0, 1, 0);
          c.street.push(along + d, v, width / 2, lanes);
        }
      }
      c.index.push(v0, v0 + 1, v0 + 3, v0, v0 + 3, v0 + 2);
      along += len;
    }
  }
  for (const c of cells.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(c.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(c.normal, 3));
    g.setAttribute('street', new THREE.Float32BufferAttribute(c.street, 4));
    g.setIndex(c.index);
    group.add(fineDetail(new THREE.Mesh(g, material), RANGE));
  }
  return group;
}
