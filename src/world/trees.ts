import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { isVegetation, type VegetationMeta } from '../route/routeFormat';

/** Trees are placed per tile; the set is rebuilt when the boat enters another tile (design R5). */
export const TILE = 200;
/** Second candidate per mask cell only this close to the boat: denser forest near, thinner far. */
const DENSE_RANGE = 250;
/** Trees shrink to nothing over the outer part of the range, so they do not pop in. */
const FADE = 0.15;
/** Beyond this distance trees use the coarse model (level of detail). */
const LOD_DISTANCE = 250;

export type TreeKind = 0 | 1; // 0 broadleaf, 1 conifer

export interface TreeInstance {
  x: number;
  z: number;
  y: number;
  /** Overall height in metres. */
  height: number;
  kind: TreeKind;
  /** Colour variation, 0..1. */
  shade: number;
  /** Distance from the placement centre, metres. */
  distance: number;
}

/** Deterministic hash of integer coordinates to [0, 1). */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Trees in the vegetation mask within `range` of (cx, cz). Each mask cell gets one candidate
 * at a hashed position, plus a second one near the boat. The result depends only on the
 * position and range, so the same place always has the same trees.
 */
export function placeTrees(
  meta: VegetationMeta,
  bits: Uint8Array,
  cx: number,
  cz: number,
  range: number,
  heightAt: (x: number, z: number) => number,
  waterLevel: number,
): TreeInstance[] {
  const out: TreeInstance[] = [];
  const cell = meta.cellSize;
  const c0 = Math.max(0, Math.floor((cx - range - meta.minX) / cell));
  const c1 = Math.min(meta.width - 1, Math.ceil((cx + range - meta.minX) / cell));
  const r0 = Math.max(0, Math.floor((cz - range - meta.minZ) / cell));
  const r1 = Math.min(meta.height - 1, Math.ceil((cz + range - meta.minZ) / cell));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * meta.width + c;
      if ((bits[i >> 3] & (1 << (i & 7))) === 0) continue;
      for (let k = 0; k < 2; k++) {
        const x = meta.minX + (c + hash(c, r, k * 2) - 0.5) * cell;
        const z = meta.minZ + (r + hash(c, r, k * 2 + 1) - 0.5) * cell;
        const d = Math.hypot(x - cx, z - cz);
        if (d > range || (k === 1 && d > DENSE_RANGE)) continue;
        if (!isVegetation(meta, bits, x, z)) continue;
        const y = heightAt(x, z);
        const above = y - waterLevel;
        const coniferShare = Math.min(0.7, Math.max(0.1, (above - 30) / 150));
        const kind: TreeKind = hash(c, r, k + 10) < coniferShare ? 1 : 0;
        const fade = Math.min(1, (range - d) / (range * FADE));
        const height = (12 + hash(c, r, k + 20) * 16) * fade;
        out.push({ x, z, y, height, kind, shade: hash(c, r, k + 30), distance: d });
      }
    }
  }
  return out;
}

/** Merges geometries into one with a vertex colour per part. */
function merged(parts: Array<[THREE.BufferGeometry, number]>): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const c = new THREE.Color();
  for (const [g, hex] of parts) {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.computeVertexNormals();
    c.set(hex);
    positions.push(...(geo.getAttribute('position').array as Float32Array));
    normals.push(...(geo.getAttribute('normal').array as Float32Array));
    for (let i = 0; i < geo.getAttribute('position').count; i++) colors.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return out;
}

/** Unit-height tree models: base at y = 0, top at y = 1. detail 1 for near trees, 0 for far ones. */
function treeGeometries(detail: 0 | 1): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const trunk = (h: number, r: number, d: number) => new THREE.CylinderGeometry(r * 0.7, r, h, d ? 5 : 3, 1, true).translate(0, h / 2, 0);
  const broadleaf = merged([
    [trunk(0.35, 0.035, detail), 0x5b4632],
    [new THREE.IcosahedronGeometry(0.33, detail).scale(1, 0.95, 1).translate(0, 0.66, 0), 0x4f7a37],
  ]);
  const conifer = merged([
    [trunk(0.2, 0.025, detail), 0x4f3d2c],
    [new THREE.ConeGeometry(0.2, 0.85, detail ? 7 : 5).translate(0, 0.575, 0), 0x2f5a35],
  ]);
  return [broadleaf, conifer];
}

export interface Trees {
  group: THREE.Group;
  /** Call every frame; rebuilds the trees when the boat enters another tile or the range changes. */
  update(x: number, z: number, waterLevel: number): void;
  setRange(range: number): void;
  /** Limit drawn trees to this distance from the camera (Infinity for all). */
  setMaxDistance(d: number): void;
  readonly count: number;
}

export function buildTrees(route: LoadedRoute, heightAt: (x: number, z: number) => number, range: number): Trees {
  const group = new THREE.Group();
  group.name = 'trees';
  const meta = route.meta.vegetation;
  const capacity = 40000;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  // Trees further than maxDistance from the camera are dropped in the vertex shader;
  // the water reflection pass uses this to draw only nearby trees (design R7).
  const maxDistance = { value: 1e9 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.maxDistance = maxDistance;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float maxDistance;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nif (length((modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz) > maxDistance) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
      );
  };
  // Meshes: [broadleaf near, conifer near, broadleaf far, conifer far].
  const meshes = [...treeGeometries(1), ...treeGeometries(0)].map((g) => {
    const m = new THREE.InstancedMesh(g, material, capacity);
    m.count = 0;
    m.frustumCulled = false; // instances spread over the whole range around the boat
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color()); // allocate instanceColor
    group.add(m);
    return m;
  });

  let currentRange = range;
  let tileKey = '';
  let total = 0;
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const color = new THREE.Color();

  const rebuild = (cx: number, cz: number, waterLevel: number) => {
    if (!meta) return;
    const trees = placeTrees(meta, route.vegetation, cx, cz, currentRange, heightAt, waterLevel);
    const counts = [0, 0, 0, 0];
    for (const t of trees) {
      const slot = t.kind + (t.distance > LOD_DISTANCE ? 2 : 0);
      const mesh = meshes[slot];
      const n = counts[slot];
      if (n >= capacity || t.height < 0.5) continue;
      const width = t.kind === 1 ? 0.8 + t.shade * 0.4 : 0.8 + t.shade * 0.5;
      quat.setFromAxisAngle(up, t.shade * Math.PI * 2);
      // Sink the base a little, so trees on slopes do not show a gap under the trunk.
      pos.set(t.x, t.y - 0.5, t.z);
      scale.set(t.height * width, t.height, t.height * width);
      mesh.setMatrixAt(n, matrix.compose(pos, quat, scale));
      color.setRGB(0.8 + t.shade * 0.35, 0.85 + t.shade * 0.25, 0.8 + (1 - t.shade) * 0.3);
      mesh.setColorAt(n, color);
      counts[slot] = n + 1;
    }
    meshes.forEach((m, k) => {
      m.count = counts[k];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
    total = counts.reduce((a, b) => a + b, 0);
  };

  return {
    group,
    get count() {
      return total;
    },
    setMaxDistance(d) {
      maxDistance.value = Number.isFinite(d) ? d : 1e9;
    },
    setRange(r) {
      currentRange = r;
      tileKey = '';
    },
    update(x, z, waterLevel) {
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      if (key === tileKey) return;
      tileKey = key;
      // Centre on the tile, so the set only changes when the tile does.
      rebuild((Math.floor(x / TILE) + 0.5) * TILE, (Math.floor(z / TILE) + 0.5) * TILE, waterLevel);
    },
  };
}
