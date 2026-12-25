import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { shoreSegments } from './bank';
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
