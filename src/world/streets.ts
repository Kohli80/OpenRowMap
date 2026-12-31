import * as THREE from 'three';
import type { Street } from '../route/routeFormat';
import { toLine, pointOnLine } from './cyclists';
import { streetWidth } from '../route/bridgeUse';
import { fineDetail } from './fineDetail';
import type { Lamps } from './lamps';

// Streets along both banks (add-riverside-streets): asphalt with markings, laid on the ground,
// which the route build has fitted to them. The traffic on them is
// that of the bridges, see bridgeTraffic.ts.

/** Where a street stands higher than this above the ground, a wall closes the gap, metres. */
const GAP = 0.25;
/** Streets are drawn in squares of this size up to this distance, metres. */
const CELL = 300;
const RANGE = 650;
/** Metres between street lamps, and their height. */
export const STREET_LAMPS = 36;
const LAMP_TOP = 7.5;

/** Centre line of a street with its heights, which the route build has made even (build-roads.ts). */
export function layStreet(s: Pick<Street, 'points' | 'heights'>): { points: Array<[number, number]>; heights: number[] } {
  const line = toLine(s.points);
  const n = s.heights.length - 1;
  const points = s.heights.map((_, i): [number, number] => {
    const p = pointOnLine(line, (i / n) * line.length);
    return [p.x, p.z];
  });
  return { points, heights: s.heights };
}

/** Height of the asphalt over a place on a street, for those who ride across. */
export function asphaltAt(streets: readonly Street[]): (x: number, z: number) => number | undefined {
  const SIZE = 20;
  const cells = new Map<string, Array<{ a: [number, number]; b: [number, number]; ha: number; hb: number; half: number }>>();
  for (const s of streets) {
    const { points, heights } = layStreet(s);
    const half = streetWidth(s) / 2;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const piece = { a, b, ha: heights[i - 1], hb: heights[i], half };
      for (let c = Math.floor((Math.min(a[0], b[0]) - half) / SIZE); c <= (Math.max(a[0], b[0]) + half) / SIZE; c++) for (let r = Math.floor((Math.min(a[1], b[1]) - half) / SIZE); r <= (Math.max(a[1], b[1]) + half) / SIZE; r++) {
        const key = `${c}_${r}`;
        (cells.get(key) ?? cells.set(key, []).get(key)!).push(piece);
      }
    }
  }
  return (x, z) => {
    let top: number | undefined;
    for (const { a, b, ha, hb, half } of cells.get(`${Math.floor(x / SIZE)}_${Math.floor(z / SIZE)}`) ?? []) {
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) <= half) top = Math.max(top ?? -Infinity, ha + (hb - ha) * t);
    }
    return top;
  };
}

/** Asphalt with edge lines and a broken line between the lanes, from metres along and across the street. */
function streetMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ color: 0x5e5f62, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 street;\nattribute float lamp;\nvarying vec4 vStreet;\nvarying float vLamp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStreet = street;\nvLamp = lamp;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vStreet;\nvarying float vLamp;')
      .replace(
        '#include <opaque_fragment>',
        `if (nightLight > 0.5 && vLamp != 0.0 && vStreet.w != 0.0) {
  // A patch of light under each lamp, at its side of the street.
  vec2 off = vec2((fract(vStreet.x / ${STREET_LAMPS}.0) - 0.5) * ${STREET_LAMPS}.0, vStreet.y - sign(vLamp) * (vStreet.z - 1.0));
  outgoingLight += diffuseColor.rgb * vec3(1.0, 0.6, 0.27) * (1.5 / pow(1.0 + dot(off, off) / 42.0, 2.0));
}
#include <opaque_fragment>`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  // x: along, y: across from the middle, z: half width, w: lanes; negative: no lines; 0: a wall, y metres below its top.
  vec2 fw = max(fwidth(vStreet.xy), vec2(1e-3));
  if (vStreet.w == 0.0) {
    vec2 block = vec2(vStreet.x / 1.1 + 0.5 * mod(floor(vStreet.y / 0.5), 2.0), vStreet.y / 0.5);
    vec2 joint = 1.0 - smoothstep(vec2(0.0), vec2(0.03, 0.06), min(fract(block), 1.0 - fract(block)));
    float far = clamp(4.0 * fw.y, 0.0, 1.0);
    float stone = fract(sin(dot(floor(block), vec2(12.9898, 78.233))) * 43758.5453);
    diffuseColor.rgb = vec3(0.3, 0.285, 0.26) * mix(0.85 + 0.3 * stone - 0.35 * max(joint.x, joint.y), 0.95, far);
  } else {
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
  }
}`,
      );
  };
  material.customProgramCacheKey = () => 'street-v3';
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

/** With `lamps`, lamps stand along the streets where `homes` says that people live. */
export function buildStreets(streets: readonly Street[], groundAt: (x: number, z: number) => number, decks: readonly Lane3D[] = [], lamps?: Lamps, homes: (x: number, z: number) => boolean = () => true): THREE.Group {
  const group = new THREE.Group();
  group.name = 'streets';
  const material = streetMaterial();
  const cells = new Map<string, { position: number[]; normal: number[]; street: number[]; lamp: number[]; index: number[] }>();
  const onRoad = lamps && asphaltAt(streets);
  /** Sets the lamps of a street; returns on which side each stands (-1 or 1), 0 where there is none. */
  const lampsAlong = (points: Array<[number, number]>, heights: number[], width: number): number[] => {
    const sides: number[] = [];
    let along = 0;
    for (let i = 1; i < points.length; i++) {
      const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
      const len = Math.hypot(bx - ax, bz - az);
      while (len > 0.01 && (sides.length + 0.5) * STREET_LAMPS < along + len) {
        const t = ((sides.length + 0.5) * STREET_LAMPS - along) / len;
        const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
        const [nx, nz] = [-(bz - az) / len, (bx - ax) / len];
        const road = heights[i - 1] + (heights[i] - heights[i - 1]) * t;
        // On the side where no other street runs and the ground is about level.
        const side = homes(x, z) ? [1, -1].find((s) => {
          const [px, pz] = [x + nx * s * (width / 2 + 0.6), z + nz * s * (width / 2 + 0.6)];
          return onRoad!(px, pz) === undefined && Math.abs(groundAt(px, pz) - road) < 1.5;
        }) : undefined;
        sides.push(side ?? 0);
        if (!side) continue;
        const [px, pz] = [x + nx * side * (width / 2 + 0.6), z + nz * side * (width / 2 + 0.6)];
        lamps!.post([px, groundAt(px, pz) - 0.2, pz], road + LAMP_TOP, -nx * side, -nz * side, 1.6, 1, 'street');
      }
      along += len;
    }
    return sides;
  };
  // Main roads last, so they lie over the mouths of side streets.
  const onGround = [...streets]
    .sort((a, b) => a.rank - b.rank)
    .map((s): Lane3D => {
      const width = streetWidth(s);
      const { points, heights } = layStreet(s);
      return { points, heights: heights.map((h) => h + s.rank * 0.015), width, lanes: Math.round(width / (s.rank === 2 ? 3.5 : 3)) * (s.rank === 0 ? -1 : 1) };
    });
  for (const { points, heights, width, lanes, ground } of [...onGround.map((l) => ({ ...l, ground: true })), ...decks.map((l) => ({ ...l, ground: false }))]) {
    const sides = ground && lamps ? lampsAlong(points, heights, width) : [];
    let along = 0;
    for (let i = 1; i < points.length; i++) {
      const [[ax, az], [bx, bz]] = [points[i - 1], points[i]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const key = `${Math.floor(ax / CELL)}_${Math.floor(az / CELL)}`;
      const c = cells.get(key) ?? cells.set(key, { position: [], normal: [], street: [], lamp: [], index: [] }).get(key)!;
      const v0 = c.position.length / 3;
      const ends: Array<{ x: number; z: number; top: number; low: number; nx: number; nz: number }> = [];
      // Cross-sections stand on the half angle of a bend, so pieces meet without gaps.
      for (const [k, d] of [[i - 1, 0], [i, len]] as const) {
        const [p, q] = [points[Math.max(0, k - 1)], points[Math.min(points.length - 1, k + 1)]];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const [nx, nz] = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
        for (const side of [-1, 1]) {
          const v = (side * width) / 2;
          const [x, z] = [points[k][0] + nx * v, points[k][1] + nz * v];
          ends.push({ x, z, top: heights[k], low: groundAt(x, z), nx: nx * side, nz: nz * side });
          c.position.push(x, heights[k], z);
          c.normal.push(0, 1, 0);
          c.street.push(along + d, v, width / 2, lanes);
          c.lamp.push(sides[Math.floor((along + len / 2) / STREET_LAMPS)] ?? 0);
        }
      }
      c.index.push(v0, v0 + 1, v0 + 3, v0, v0 + 3, v0 + 2);
      // Retaining walls; those of bridges are built with the bridges.
      if (ground) for (const [a, b] of [[ends[0], ends[2]], [ends[3], ends[1]]]) {
        // The ground may have a hollow between the two ends.
        let gap = Math.max(a.top - a.low, b.top - b.low);
        for (const f of [0.25, 0.5, 0.75]) gap = Math.max(gap, a.top + (b.top - a.top) * f - groundAt(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f));
        if (gap < GAP) continue;
        const v = c.position.length / 3;
        for (const [e, y] of [[a, a.top], [b, b.top], [b, b.top - gap - 0.3], [a, a.top - gap - 0.3]] as const) {
          c.position.push(e.x, y, e.z);
          c.normal.push(e.nx, 0, e.nz);
          c.street.push(along + (e === b ? len : 0), e.top - y, 1, 0);
          c.lamp.push(0);
        }
        c.index.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
      along += len;
    }
  }
  for (const c of cells.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(c.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(c.normal, 3));
    g.setAttribute('street', new THREE.Float32BufferAttribute(c.street, 4));
    g.setAttribute('lamp', new THREE.Float32BufferAttribute(c.lamp, 1));
    g.setIndex(c.index);
    group.add(fineDetail(new THREE.Mesh(g, material), RANGE));
  }
  return group;
}
