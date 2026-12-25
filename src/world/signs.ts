import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import type { Sign } from '../route/routeFormat';
import { Frame, clock } from './greatChurches';
import { Mesher, type Vec3 } from './mesher';

// Clocks and letters that make single buildings known from the river (correct-landmarks).

const FACE = new THREE.Color(0xd9d3c4);
const HAND = new THREE.Color(0x2c2b29);
const OPENING = new THREE.Color(0x2f3230);
const TRIM = new THREE.Color(0xd2cab6);

export function appendSign(m: Mesher, s: Sign): void {
  const f = new Frame(s.x, s.z, s.nx, s.nz, 0);
  if (s.kind === 'clock') {
    clock(m, f, 0, 0, [1, 0], 0, s.y, s.radius, FACE, HAND);
    return;
  }
  const P = (across: number, up: number, out: number): Vec3 => f.at(out, across, s.y + up);
  const disc = (up: number, r: number, out: number, color: THREE.Color) =>
    m.face(Array.from({ length: 16 }, (_, i): Vec3 => P(Math.cos((i / 8) * Math.PI) * r, up + Math.sin((i / 8) * Math.PI) * r, out)), f.dir(1, 0), color);
  const r = s.radius;
  for (const up of [-2.3 * r, 2.3 * r]) {
    disc(up, r * 1.12, 0.05, TRIM);
    disc(up, r, 0.1, OPENING);
  }
  // The X: two bars across each other.
  const w = r * 0.3;
  for (const q of [-1, 1]) {
    const [a, b] = [r * 0.95, w * Math.SQRT1_2];
    m.face([P(-a * q - b * q, -a + b, 0.1), P(-a * q + b * q, -a - b, 0.1), P(a * q + b * q, a - b, 0.1), P(a * q - b * q, a + b, 0.1)], f.dir(1, 0), OPENING);
  }
}

export function buildSigns(route: Pick<LoadedRoute, 'meta'>): THREE.Mesh | undefined {
  if (!route.meta.signs?.length) return undefined;
  const m = new Mesher();
  for (const s of route.meta.signs) appendSign(m, s);
  const mesh = new THREE.Mesh(m.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'signs';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
