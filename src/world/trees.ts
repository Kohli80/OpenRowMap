import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { decodeTreeChunk, isVegetation, treeFile, type ShrubRecord, type TreeRecord, type TreesMeta, type VegetationMeta } from '../route/routeFormat';

/** Trees are placed per tile; the set is rebuilt when the boat enters another tile (design R5). */
export const TILE = 200;
/** Second candidate per mask cell only this close to the boat: denser forest near, thinner far. */
const DENSE_RANGE = 250;
/** Trees shrink to nothing over the outer part of the range, so they do not pop in. */
const FADE = 0.15;
/** Level of detail: the finest crowns within NEAR, medium within MID, coarse beyond. */
const NEAR = 50;
const MID = 150;
/** Icosahedron detail of broadleaf crowns per level (near, mid, far). */
const CROWN_DETAIL = [2, 1, 0];
/** Beyond this distance every third tree is left out: far crowns overlap, and the count drives the cost. */
const THIN_BEYOND = 350;
/**
 * The measured crown radius is where the canopy drops below 55 % of the top; the visible crown
 * reaches a little further, so models are drawn this much wider.
 */
const CROWN_SCALE = 1.2;
/** Shrubs are drawn only this close (add-realistic-vegetation V6). */
export const SHRUB_RANGE = 150;
/** Instances per mesh. */
const CAPACITY = 40000;
/** At most this many tree chunk requests at once. */
const MAX_IN_FLIGHT = 2;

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
 * Fallback for routes without laser scan trees: trees in the vegetation mask within `range` of (cx, cz).
 * Each mask cell gets one candidate at a hashed position, plus a second one near the boat. The result
 * depends only on the position and range, so the same place always has the same trees.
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

export interface TreeChunk {
  trees: TreeRecord[];
  shrubs: ShrubRecord[];
}

/** A laser scan tree or shrub chosen for drawing, with its distance and fade-in factor. */
export interface Selected<T> {
  item: T;
  distance: number;
  /** 1 inside the range, shrinking to 0 over its outer `FADE` part. */
  fade: number;
}

/**
 * Trees within `range` and shrubs within `shrubRange` of (cx, cz) from the loaded chunks.
 * If more trees than `capacity` fall in, the tallest are kept (V6).
 */
export function selectVegetation(
  chunks: Iterable<TreeChunk>,
  cx: number,
  cz: number,
  range: number,
  shrubRange = SHRUB_RANGE,
  capacity = Infinity,
): { trees: Selected<TreeRecord>[]; shrubs: Selected<ShrubRecord>[] } {
  const trees: Selected<TreeRecord>[] = [];
  const shrubs: Selected<ShrubRecord>[] = [];
  const fadeAt = (d: number, r: number) => Math.min(1, (r - d) / (r * FADE));
  for (const chunk of chunks) {
    for (const t of chunk.trees) {
      const d = Math.hypot(t.x - cx, t.z - cz);
      if (d <= range) trees.push({ item: t, distance: d, fade: fadeAt(d, range) });
    }
    if (shrubRange <= 0) continue;
    for (const s of chunk.shrubs) {
      const d = Math.hypot(s.x - cx, s.z - cz);
      if (d <= shrubRange) shrubs.push({ item: s, distance: d, fade: fadeAt(d, shrubRange) });
    }
  }
  if (trees.length > capacity) {
    trees.sort((a, b) => b.item.height - a.item.height);
    trees.length = capacity;
  }
  return { trees, shrubs };
}

/** The photo colour lifted towards a mid-green by 25 % and brightened by 15 % (V6), as sRGB 0..1. */
export function crownColour(r: number, g: number, b: number): [number, number, number] {
  const mid = [85, 115, 55];
  const lift = (v: number, m: number) => Math.min(1, ((v * 0.75 + m * 0.25) * 1.15) / 255);
  return [lift(r, mid[0]), lift(g, mid[1]), lift(b, mid[2])];
}

/** Loads the tree chunks near the boat in the background and keeps them decoded. */
export class TreeChunkLoader {
  private readonly loaded = new Map<string, TreeChunk>();
  private readonly pending = new Set<string>();
  private readonly available: Map<string, [number, number]>;

  constructor(
    private readonly meta: TreesMeta,
    private readonly origin: { minX: number; minZ: number },
    private readonly fetchChunk: (file: string) => Promise<ArrayBuffer>,
    private readonly onLoad: () => void,
  ) {
    this.available = new Map(meta.chunks.map(([r, c]) => [`${r},${c}`, [r, c]]));
  }

  get chunks(): Iterable<TreeChunk> {
    return this.loaded.values();
  }

  get count(): number {
    return this.loaded.size;
  }

  /** Requests the chunks within `range` (plus one chunk) of (x, z), nearest first; drops far ones. */
  update(x: number, z: number, range: number): void {
    const size = this.meta.size;
    const wanted: Array<{ key: string; d: number; rc: [number, number] }> = [];
    for (const [key, rc] of this.available) {
      const x0 = this.origin.minX + rc[1] * size;
      const z0 = this.origin.minZ + rc[0] * size;
      const dx = Math.max(x0 - x, 0, x - (x0 + size));
      const dz = Math.max(z0 - z, 0, z - (z0 + size));
      const d = Math.hypot(dx, dz);
      if (d <= range + size) wanted.push({ key, d, rc });
      else if (d > range + 2 * size) this.loaded.delete(key);
    }
    wanted.sort((a, b) => a.d - b.d);
    for (const w of wanted) {
      if (this.pending.size >= MAX_IN_FLIGHT) break;
      if (this.loaded.has(w.key) || this.pending.has(w.key)) continue;
      this.pending.add(w.key);
      const [row, col] = w.rc;
      this.fetchChunk(treeFile(this.meta, row, col))
        .then((buf) => {
          this.loaded.set(w.key, decodeTreeChunk(new Uint8Array(buf), this.origin.minX + col * size, this.origin.minZ + row * size));
          this.onLoad();
        })
        .catch((err: unknown) => console.warn(err))
        .finally(() => this.pending.delete(w.key));
    }
  }
}

/** A position on the unit sphere displaced by a fixed smooth noise, so crowns are not perfect balls. */
function lumpy(x: number, y: number, z: number, amount: number): number {
  return 1 + amount * (Math.sin(4.1 * x + 1.3) * Math.sin(3.7 * y + 0.4) + 0.6 * Math.sin(5.3 * z + 2.1) * Math.sin(4.7 * x - 0.8));
}

/**
 * Broadleaf crown: an ellipsoid (radius 1, from y = 0.2 to 1) with spherical normals, so it shades softly
 * without facets, on a trunk. Unit model: the instance scale is (crown radius, height, crown radius).
 * Level 0 is near, 2 far: the far model has no trunk.
 */
function broadleafGeometry(level: number): THREE.BufferGeometry {
  const detail = CROWN_DETAIL[level];
  const crown = new THREE.IcosahedronGeometry(1, detail);
  const p = crown.getAttribute('position');
  // Spherical normals: the undisplaced unit directions.
  crown.setAttribute('normal', p.clone());
  for (let i = 0; i < p.count; i++) {
    const f = lumpy(p.getX(i), p.getY(i), p.getZ(i), 0.07);
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  crown.scale(1, 0.4, 1).translate(0, 0.6, 0);
  if (level === 2) return merged([[crown, [1, 1, 1], true]]);
  return merged([
    [new THREE.CylinderGeometry(0.05, 0.08, 0.4, level === 0 ? 6 : 4, 1, true).translate(0, 0.2, 0), [0.45, 0.38, 0.3], false],
    [crown, [1, 1, 1], true],
  ]);
}

/**
 * Conifer: two stacked cones with smooth normals on a short trunk; widest (radius 1) at the lower cone's base.
 * The far model (level 2) is a single cone without trunk.
 */
function coniferGeometry(level: number): THREE.BufferGeometry {
  if (level === 2) return merged([[new THREE.ConeGeometry(0.85, 0.85, 5, 1, true).translate(0, 0.15 + 0.425, 0), [1, 1, 1], true]]);
  const segments = level === 0 ? 10 : 7;
  return merged([
    [new THREE.CylinderGeometry(0.05, 0.08, 0.2, 4, 1, true).translate(0, 0.1, 0), [0.4, 0.33, 0.27], false],
    [new THREE.ConeGeometry(1, 0.66, segments, 1, true).translate(0, 0.15 + 0.33, 0), [1, 1, 1], true],
    [new THREE.ConeGeometry(0.62, 0.5, segments, 1, true).translate(0, 0.5 + 0.25, 0), [1, 1, 1], true],
  ]);
}

/** Shrub: a flattened lumpy ball from y = 0 to 1, radius 1. */
function shrubGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const p = g.getAttribute('position');
  g.setAttribute('normal', p.clone());
  for (let i = 0; i < p.count; i++) {
    const f = lumpy(p.getX(i), p.getY(i), p.getZ(i), 0.12);
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  g.scale(1, 0.5, 1).translate(0, 0.5, 0);
  return merged([[g, [1, 1, 1], true]]);
}

/**
 * Merges geometries, keeping their normals, with a vertex colour per part. Shaded parts get a little
 * darkening towards their bottom, as crowns are darker inside and below.
 */
function merged(parts: Array<[THREE.BufferGeometry, [number, number, number], boolean]>): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  for (const [g, rgb, shaded] of parts) {
    const geo = g.index ? g.toNonIndexed() : g;
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      lo = Math.min(lo, pos.getY(i));
      hi = Math.max(hi, pos.getY(i));
    }
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      const ao = shaded ? 0.72 + 0.28 * ((pos.getY(i) - lo) / (hi - lo || 1)) : 1;
      colors.push(rgb[0] * ao, rgb[1] * ao, rgb[2] * ao);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return out;
}

export interface Trees {
  group: THREE.Group;
  /** Call every frame; rebuilds the trees when the boat enters another tile, the range changes or chunks arrive. */
  update(x: number, z: number, waterLevel: number): void;
  setRange(range: number): void;
  /** Limit drawn trees to this distance from the camera (Infinity for all). */
  setMaxDistance(d: number): void;
  /** Time in seconds, for the wind. */
  setTime(t: number): void;
  readonly count: number;
}

/**
 * Trees: from the route's laser scan tree chunks when it has them (add-realistic-vegetation V6),
 * otherwise placed in the forest mask. `fetchChunk` loads a tree file by its name in the route asset.
 */
export function buildTrees(
  route: LoadedRoute,
  heightAt: (x: number, z: number) => number,
  range: number,
  fetchChunk?: (file: string) => Promise<ArrayBuffer>,
): Trees {
  const group = new THREE.Group();
  group.name = 'trees';
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  // Trees further than maxDistance from the camera are dropped in the vertex shader;
  // the water reflection pass uses this to draw only nearby trees (design R7).
  const maxDistance = { value: 1e9 };
  const windTime = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.maxDistance = maxDistance;
    shader.uniforms.windTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float maxDistance;\nuniform float windTime;')
      .replace(
        '#include <project_vertex>',
        [
          // Wind (V6): the crown sways with the square of the relative height, phase from the position.
          'vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);',
          'float treeHeight = length(instanceMatrix[1].xyz);',
          'float phase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;',
          'float sway = sin(windTime * 1.1 + phase) * 0.015 * treeHeight * position.y * position.y;',
          'mvPosition.xz += vec2(1.0, 0.6) * sway;',
          'mvPosition = modelViewMatrix * mvPosition;',
          'gl_Position = projectionMatrix * mvPosition;',
          'if (length((modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz) > maxDistance) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
        ].join('\n'),
      );
  };
  const instanced = (g: THREE.BufferGeometry) => {
    const m = new THREE.InstancedMesh(g, material, CAPACITY);
    m.count = 0;
    m.frustumCulled = false; // instances spread over the whole range around the boat
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color()); // allocate instanceColor
    group.add(m);
    return m;
  };
  // Meshes per level of detail (near, mid, far): broadleaf, conifer; then shrubs.
  const lods = [0, 1, 2].map((level) => [instanced(broadleafGeometry(level)), instanced(coniferGeometry(level))]);
  const shrubMesh = instanced(shrubGeometry());

  let currentRange = range;
  let tileKey = '';
  let dirty = false;
  let total = 0;
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const color = new THREE.Color();
  const meta = route.meta.trees;
  const loader =
    meta && fetchChunk
      ? new TreeChunkLoader(meta, { minX: route.meta.terrain.minX, minZ: route.meta.terrain.minZ }, fetchChunk, () => (dirty = true))
      : undefined;
  const all = [...lods.flat(), shrubMesh];

  const finish = (counts: Map<THREE.InstancedMesh, number>) => {
    total = 0;
    for (const m of all) {
      m.count = counts.get(m) ?? 0;
      total += m.count;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  };
  const put = (counts: Map<THREE.InstancedMesh, number>, mesh: THREE.InstancedMesh, angle: number) => {
    const n = counts.get(mesh) ?? 0;
    if (n >= CAPACITY) return;
    quat.setFromAxisAngle(up, angle);
    mesh.setMatrixAt(n, matrix.compose(pos, quat, scale));
    mesh.setColorAt(n, color);
    counts.set(mesh, n + 1);
  };
  const lodOf = (d: number) => (d < NEAR ? 0 : d < MID ? 1 : 2);

  const rebuildScanned = (cx: number, cz: number) => {
    const { trees, shrubs } = selectVegetation(loader!.chunks, cx, cz, currentRange, SHRUB_RANGE, CAPACITY);
    const counts = new Map<THREE.InstancedMesh, number>();
    for (const { item: t, distance, fade } of trees) {
      const h = t.height * fade;
      if (h < 0.5) continue;
      const seed = hash(Math.round(t.x * 10), Math.round(t.z * 10), 1);
      if (distance > THIN_BEYOND && seed < 1 / 3) continue;
      const mesh = lods[lodOf(distance)][t.conifer ? 1 : 0];
      // Sink the base a little, so trees on slopes do not show a gap under the trunk.
      pos.set(t.x, heightAt(t.x, t.z) - 0.5, t.z);
      // Low wide canopy (hedges, bush groups) would become flat discs: the crown is at most about half as wide as tall.
      const w = Math.min(t.crownRadius * (t.conifer ? 1 : CROWN_SCALE), 1 + 0.5 * t.height) * fade;
      scale.set(w, h, w);
      const [r, g, b] = crownColour(t.r, t.g, t.b);
      color.setRGB(r, g, b, THREE.SRGBColorSpace);
      put(counts, mesh, seed * Math.PI * 2);
    }
    for (const { item: s, fade } of shrubs) {
      pos.set(s.x, heightAt(s.x, s.z) - 0.2, s.z);
      scale.set(s.radius * fade, s.height * fade + 0.2, s.radius * fade);
      const k = 0.55 + (s.shade / 255) * 0.9;
      color.setRGB(Math.min(1, 0.3 * k), Math.min(1, 0.4 * k), Math.min(1, 0.2 * k), THREE.SRGBColorSpace);
      put(counts, shrubMesh, hash(Math.round(s.x * 10), Math.round(s.z * 10), 2) * Math.PI * 2);
    }
    finish(counts);
  };

  const rebuildMask = (cx: number, cz: number, waterLevel: number) => {
    const veg = route.meta.vegetation;
    if (!veg) return;
    const counts = new Map<THREE.InstancedMesh, number>();
    for (const t of placeTrees(veg, route.vegetation, cx, cz, currentRange, heightAt, waterLevel)) {
      if (t.height < 0.5) continue;
      const width = t.kind === 1 ? 0.16 + t.shade * 0.08 : 0.3 + t.shade * 0.15;
      pos.set(t.x, t.y - 0.5, t.z);
      scale.set(t.height * width, t.height, t.height * width);
      color.setRGB(0.3 + t.shade * 0.1, 0.42 + t.shade * 0.08, 0.22, THREE.SRGBColorSpace);
      put(counts, lods[lodOf(t.distance)][t.kind], t.shade * Math.PI * 2);
    }
    finish(counts);
  };

  return {
    group,
    get count() {
      return total;
    },
    setMaxDistance(d) {
      maxDistance.value = Number.isFinite(d) ? d : 1e9;
      // The reflection pass (finite distance) leaves out the shrubs: low, and hidden by the bank edge.
      shrubMesh.visible = !Number.isFinite(d);
    },
    setTime(t) {
      windTime.value = t;
    },
    setRange(r) {
      currentRange = r;
      tileKey = '';
    },
    update(x, z, waterLevel) {
      loader?.update(x, z, currentRange);
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      if (key === tileKey && !dirty) return;
      tileKey = key;
      dirty = false;
      // Centre on the tile, so the set only changes when the tile does.
      const cx = (Math.floor(x / TILE) + 0.5) * TILE;
      const cz = (Math.floor(z / TILE) + 0.5) * TILE;
      if (loader) rebuildScanned(cx, cz);
      else rebuildMask(cx, cz, waterLevel);
    },
  };
}
