import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { shoreSegments } from './bank';
import { fineDetail } from './fineDetail';
import { Mesher, type Vec3 } from './mesher';
import { SURFACE, addSurfaces } from './surfaces';

// Embankment walls along the water in a city (add-london-test-route), instead of stones and reeds.

const PARAPET = 1;
const PARAPET_WIDTH = 0.6;
/** Paved strip behind the wall; it covers the terrain, whose coarse grid slopes into the water there. */
const STRIP = 16;
const WET = new THREE.Color(0x3f4437);
const WEED = new THREE.Color(0x5c6049);
const GRANITE = new THREE.Color(0x99958b);
const COPING = new THREE.Color(0xb3aea2);
const PAVING = new THREE.Color(0x9b978e);

const IRON = new THREE.Color(0x23272a);
const GLOBE = new THREE.Color(0xf4f1e6);
const LAMP_SPACING = 32;

/** The shore as long lines `inland` metres behind the edge, in the order of the shore. */
export function promenades(water: Pick<LoadedRoute['water'], 'positions' | 'indices'>, inland: number): Array<Array<[number, number]>> {
  const s = shoreSegments(water.positions, water.indices);
  const key = (x: number, z: number) => `${Math.round(x * 20)}_${Math.round(z * 20)}`;
  const at = new Map<string, number[]>();
  const count = s.length / 7;
  for (let i = 0; i < count; i++) for (const e of [0, 2]) {
    const k = key(s[i * 7 + e], s[i * 7 + e + 1]);
    at.set(k, [...(at.get(k) ?? []), i]);
  }
  const used = new Uint8Array(count);
  const lines: Array<Array<[number, number]>> = [];
  for (let first = 0; first < count; first++) {
    if (used[first]) continue;
    // Walk along the shore from both ends of the segment.
    const line: Array<[number, number]> = [];
    for (const from of [0, 2]) {
      let i = first;
      let end = from;
      for (;;) {
        used[i] = 1;
        const p: [number, number] = [s[i * 7 + end] + s[i * 7 + 4] * inland, s[i * 7 + end + 1] + s[i * 7 + 5] * inland];
        if (from === 0) line.unshift(p);
        else line.push(p);
        const k = key(s[i * 7 + end], s[i * 7 + end + 1]);
        const next = at.get(k)!.find((j) => !used[j]);
        if (next === undefined) break;
        end = key(s[next * 7], s[next * 7 + 1]) === k ? 2 : 0;
        i = next;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Lamps with globes on the parapet and benches behind it. */
export function buildPromenade(lines: Array<Array<[number, number]>>, top: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'promenade';
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  addSurfaces(material);
  for (const line of lines) {
    let next = LAMP_SPACING / 2;
    let m = new Mesher();
    let lamps = 0;
    const flush = () => {
      if (m.indices.length > 0) group.add(fineDetail(new THREE.Mesh(m.geometry(), material), 420));
      m = new Mesher();
      lamps = 0;
    };
    for (let i = 1; i < line.length; i++) {
      const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
      for (; next < len; next += LAMP_SPACING) {
        const [x, z] = [ax + ux * next, az + uz * next];
        const y = top + PARAPET;
        m.box(x, z, ux, uz, 0.8, 0.8, top, y + 0.35, COPING);
        m.lathe(x, z, y + 0.35, [[0, 0.3], [0.5, 0.2], [0.7, 0.09], [3, 0.07], [3.1, 0.16], [3.2, 0.1]], 8, IRON);
        m.lathe(x, z, y + 3.5, [[0, 0.08], [0.1, 0.24], [0.3, 0.32], [0.5, 0.24], [0.62, 0]], 10, GLOBE, 0, true);
        if (++lamps === 8) flush();
      }
      next -= len;
    }
    flush();
  }
  return group;
}

export function buildQuay(route: Pick<LoadedRoute, 'water'>, top: number, heightAt: (x: number, z: number) => number): THREE.Mesh {
  const m = new Mesher();
  const s = shoreSegments(route.water.positions, route.water.indices);
  for (let o = 0; o < s.length; o += 7) {
    const [ax, az, bx, bz, nx, nz, level] = s.subarray(o, o + 7);
    // d metres inland from the water's edge.
    const quad = (d0: number, y0: number, d1: number, y1: number, facing: Vec3, color: THREE.Color) =>
      m.face([[ax + nx * d0, y0, az + nz * d0], [bx + nx * d0, y0, bz + nz * d0], [bx + nx * d1, y1, bz + nz * d1], [ax + nx * d1, y1, az + nz * d1]], facing, color);
    const water: Vec3 = [-nx, 0, -nz];
    quad(0, level - 3, 0, level + 0.7, water, WET);
    quad(0, level + 0.7, 0, level + 1.5, water, WEED);
    quad(0, level + 1.5, 0, top - 0.3, water, GRANITE);
    quad(-0.15, top - 0.3, -0.15, top, water, COPING);
    quad(-0.15, top - 0.3, 0, top - 0.3, [0, -1, 0], COPING);
    quad(-0.15, top, 0, top, [0, 1, 0], COPING);
    quad(0, top, 0, top + PARAPET, water, GRANITE);
    quad(0, top + PARAPET, PARAPET_WIDTH, top + PARAPET, [0, 1, 0], COPING);
    quad(PARAPET_WIDTH, top, PARAPET_WIDTH, top + PARAPET, [nx, 0, nz], GRANITE);
    // Narrow where there is water again behind the wall (piers, dock entrances).
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    let strip = STRIP;
    while (strip > 2 && heightAt(mx + nx * strip, mz + nz * strip) < level) strip /= 2;
    quad(PARAPET_WIDTH, top + 0.02, strip, top + 0.02, [0, 1, 0], PAVING);
  }
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  addSurfaces(material);
  const mesh = new THREE.Mesh(m.geometry(false, SURFACE.stone), material);
  mesh.name = 'quay';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
