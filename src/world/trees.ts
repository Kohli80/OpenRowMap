import * as THREE from 'three';
import { RetryDelay } from '../assets/retry';
import { SUN_DIRECTION } from './atmosphere';
import { uploadFirst } from './upload';
import type { LoadedRoute } from '../route/route';
import { ATLAS_WIDTH, BROADLEAF_CELLS, CELL_HEIGHT, CITY_CELL, CITY_CELLS, CELLS, CONIFER_CELLS, CROWN_FILL, SHRUB_CELL, SHRUB_CELLS } from './treeAtlas';
import { decodeTreeChunk, isVegetation, treeFile, type ShrubRecord, type TreeRecord, type TreesMeta, type VegetationMeta } from '../route/routeFormat';

/** Trees are placed per tile; the set is rebuilt when the boat enters another tile (design R5). */
export const TILE = 200;
/** Second candidate per mask cell only this close to the boat: denser forest near, thinner far. */
const DENSE_RANGE = 250;
/** Trees shrink to nothing over the outer part of the range, so they do not pop in. */
const FADE = 0.15;
/** Beyond this distance every third tree is left out: far crowns overlap, and the count drives the cost. */
const THIN_BEYOND = 350;
/** Beyond this distance only every third tree is drawn, wider, so the hillsides stay covered. */
const SPARSE_BEYOND = 800;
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

/** West, east, north and south end of the plants in a chunk; worked out once. */
const extents = new WeakMap<TreeChunk, [number, number, number, number]>();
function extentOf(chunk: TreeChunk): [number, number, number, number] {
  let e = extents.get(chunk);
  if (!e) {
    e = [Infinity, -Infinity, Infinity, -Infinity];
    for (const list of [chunk.trees, chunk.shrubs]) {
      for (const { x, z } of list) e = [Math.min(e[0], x), Math.max(e[1], x), Math.min(e[2], z), Math.max(e[3], z)];
    }
    extents.set(chunk, e);
  }
  return e;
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
    const [west, east, north, south] = extentOf(chunk);
    const away = Math.hypot(Math.max(west - cx, 0, cx - east), Math.max(north - cz, 0, cz - south));
    if (away > range) continue;
    for (const t of chunk.trees) {
      const d2 = (t.x - cx) ** 2 + (t.z - cz) ** 2;
      if (d2 > range * range) continue;
      const d = Math.sqrt(d2);
      trees.push({ item: t, distance: d, fade: fadeAt(d, range) });
    }
    if (away > shrubRange || shrubRange <= 0) continue;
    for (const s of chunk.shrubs) {
      const d2 = (s.x - cx) ** 2 + (s.z - cz) ** 2;
      if (d2 > shrubRange * shrubRange) continue;
      const d = Math.sqrt(d2);
      shrubs.push({ item: s, distance: d, fade: fadeAt(d, shrubRange) });
    }
  }
  if (trees.length > capacity) {
    trees.sort((a, b) => b.item.height - a.item.height);
    trees.length = capacity;
  }
  return { trees, shrubs };
}

/** Roughly from near to far: in RINGS rings, which is much faster than sorting. */
const RINGS = 160;
export function nearestFirst<T>(items: readonly Selected<T>[], range: number): Selected<T>[] {
  const rings: Selected<T>[][] = Array.from({ length: RINGS }, () => []);
  for (const item of items) rings[Math.min(RINGS - 1, Math.floor((item.distance / range) * RINGS))].push(item);
  return rings.flat();
}

/** The photo colour lifted towards a warm mid-green by 45 % and brightened by 15 %: the photo shows crowns dark and bluish, as sRGB 0..1. */
export function crownColour(r: number, g: number, b: number): [number, number, number] {
  const mid = [112, 128, 58];
  const lift = (v: number, m: number) => Math.min(1, ((v * 0.55 + m * 0.45) * 1.15) / 255);
  return [lift(r, mid[0]), lift(g, mid[1]), lift(b, mid[2])];
}

/** Loads the tree chunks near the boat in the background and keeps them decoded. */
export class TreeChunkLoader {
  private readonly loaded = new Map<string, TreeChunk>();
  private readonly pending = new Set<string>();
  private readonly available: Map<string, [number, number]>;
  private readonly retry: RetryDelay;

  constructor(
    private readonly meta: TreesMeta,
    private readonly origin: { minX: number; minZ: number },
    private readonly fetchChunk: (file: string) => Promise<ArrayBuffer>,
    /** Told the west and north edge of what has arrived and its size, metres. */
    private readonly onLoad: (minX: number, minZ: number, size: number) => void,
    now?: () => number,
  ) {
    this.retry = new RetryDelay(now);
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
      if (this.loaded.has(w.key) || this.pending.has(w.key) || !this.retry.ready(w.key)) continue;
      this.pending.add(w.key);
      const [row, col] = w.rc;
      const [x0, z0] = [this.origin.minX + col * size, this.origin.minZ + row * size];
      this.fetchChunk(treeFile(this.meta, row, col))
        .then((buf) => {
          this.loaded.set(w.key, decodeTreeChunk(new Uint8Array(buf), x0, z0));
          this.retry.loaded(w.key);
          this.onLoad(x0, z0, size);
        })
        .catch((err: unknown) => {
          this.retry.failed(w.key);
          console.warn(err);
        })
        .finally(() => this.pending.delete(w.key));
    }
  }
}

/** The tree pictures (see treeAtlas.ts), shared by all leaf materials: empty, so nothing is drawn, until they have arrived. */
const pictures = { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) };
pictures.value.needsUpdate = true;

/** Hands over the content of public/textures/trees.bin. */
export function setTreePictures(file: ArrayBuffer): void {
  if (file.byteLength !== ATLAS_WIDTH * CELL_HEIGHT * 4) throw new Error('trees.bin does not match treeAtlas.ts; run npm run build:trees');
  const texture = new THREE.DataTexture(new Uint8Array(file), ATLAS_WIDTH, CELL_HEIGHT, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 2;
  texture.needsUpdate = true;
  pictures.value = texture;
}

/** An upright quad, x from -1 to 1 and y from 0 to 1; the shader turns it to the camera. */
function quadGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** Material for the camera-facing plant quads: picture, coverage and normals from the atlas, wind. */
export function createLeafMaterial(): { material: THREE.MeshLambertMaterial; maxDistance: { value: number }; windTime: { value: number } } {
  // Coverage from the picture, smoothed by the multisampling (alpha to coverage).
  const material = new THREE.MeshLambertMaterial({ alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide });
  material.defines = { ...material.defines, SHADE_LEAVES: '' };
  // Trees further than maxDistance from the camera are dropped in the vertex shader;
  // the water reflection pass uses this to draw only nearby trees (design R7).
  const maxDistance = { value: 1e9 };
  const windTime = { value: 0 };
  const sunDirection = { value: SUN_DIRECTION };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.leafSun = sunDirection;
    shader.uniforms.maxDistance = maxDistance;
    shader.uniforms.windTime = windTime;
    shader.uniforms.treeAtlas = pictures;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        [
          '#include <common>',
          'uniform float maxDistance;',
          'uniform float windTime;',
          'attribute float treeCell;', // cell number, plus 0.5 for a mirrored picture
          'varying vec2 vTreeUv;',
          'varying vec3 vTreeRight;',
          'varying vec3 vTreeUp;',
          'varying vec3 vTreeFront;',
        ].join('\n'),
      )
      .replace(
        '#include <project_vertex>',
        [
          'vec3 treeBase = instanceMatrix[3].xyz;',
          'float treeHeight = instanceMatrix[1].y;',
          'vec2 toCamera = normalize(cameraPosition.xz - treeBase.xz + 1e-4);',
          'vec3 right = vec3(toCamera.y, 0.0, -toCamera.x);',
          'vec3 treeWorld = treeBase + right * (position.x * instanceMatrix[0].x) + vec3(0.0, position.y * treeHeight, 0.0);',
          // Wind (V6): the top sways, phase from the position.
          'float phase = treeBase.x * 0.37 + treeBase.z * 0.23;',
          'treeWorld.xz += vec2(1.0, 0.6) * (sin(windTime * 1.1 + phase) * 0.012 * treeHeight * position.y);',
          'float cell = floor(treeCell);',
          'float flip = fract(treeCell) > 0.25 ? -1.0 : 1.0;',
          `vTreeUv = vec2((cell + 0.5 + 0.5 * position.x * flip) / ${CELLS.toFixed(1)}, position.y);`,
          'vTreeRight = (viewMatrix * vec4(right * flip, 0.0)).xyz;',
          'vTreeUp = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;',
          'vTreeFront = (viewMatrix * vec4(toCamera.x, 0.0, toCamera.y, 0.0)).xyz;',
          'vec4 mvPosition = viewMatrix * vec4(treeWorld, 1.0);',
          'gl_Position = projectionMatrix * mvPosition;',
          'if (distance(treeBase, cameraPosition) > maxDistance) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
        ].join('\n'),
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D treeAtlas;\nuniform vec3 leafSun;\nvarying vec2 vTreeUv;\nvarying vec3 vTreeRight;\nvarying vec3 vTreeUp;\nvarying vec3 vTreeFront;',
      )
      .replace(
        '#include <map_fragment>',
        'vec4 leaf = texture2D(treeAtlas, vTreeUv);\ndiffuseColor.rgb *= (0.1 + 1.55 * leaf.b) * mix(0.64, 1.0, smoothstep(0.0, 0.45, vTreeUv.y));\ndiffuseColor.a = leaf.a;',
      )
      .replace(
        '#include <normal_fragment_begin>',
        [
          'float faceDirection = 1.0;',
          'vec2 leafN = leaf.rg * 2.0 - 1.0;',
          'vec3 normal = normalize(vTreeRight * leafN.x + vTreeUp * leafN.y + vTreeFront * sqrt(max(0.05, 1.0 - dot(leafN, leafN))));',
          'vec3 nonPerturbedNormal = normal;',
        ].join('\n'),
      );
    // Against the light the thin rim of a crown glows yellow-green, its dense middle stays dark (after Crysis, GPU Gems 3, 16).
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      [
        '#include <lights_fragment_end>',
        '#ifdef USE_FOG',
        'float against = max(dot(normalize(vFogRay), leafSun), 0.0);',
        'float thin = smoothstep(0.25, 0.7, leaf.b) * (0.35 + 0.65 * smoothstep(0.3, 0.9, vTreeUv.y));',
        'reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 1.0, 0.45) * shadeSun * (thin * (0.12 + 0.75 * against * against));',
        '#endif',
      ].join('\n'),
    );
  };
  return { material, maxDistance, windTime };
}

/** Instanced plant quads: instance matrix = position and (half width, height), attribute treeCell = picture. */
export function leafQuads(material: THREE.Material, capacity: number): THREE.InstancedMesh {
  const g = quadGeometry();
  const cells = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
  cells.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('treeCell', cells);
  const m = new THREE.InstancedMesh(g, material, capacity);
  m.count = 0;
  m.frustumCulled = false; // instances spread over the whole range around the boat
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.setColorAt(0, new THREE.Color()); // allocate instanceColor
  return m;
}

export interface Trees {
  group: THREE.Group;
  /** Call every frame; rebuilds the trees when the boat enters another tile, the range changes or chunks arrive. */
  update(x: number, z: number, waterLevel: number): void;
  setRange(range: number): void;
  /** Limit drawn trees to this distance from the camera for the water's mirror (Infinity for all). */
  setMaxDistance(d: number): void;
  /** Time in seconds, for the wind. */
  setTime(t: number): void;
  readonly count: number;
  /** The drawn trees, for their shadows, and a number that changes when more have been loaded. */
  readonly crowns: THREE.InstancedMesh;
  readonly growth: number;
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
  const { material, maxDistance, windTime } = createLeafMaterial();
  const treeMesh = leafQuads(material, CAPACITY);
  const shrubMesh = leafQuads(material, CAPACITY);
  group.add(treeMesh, shrubMesh);

  let currentRange = range;
  let tileKey = '';
  let dirty = false;
  /** Trees have arrived that are still out of range. */
  let waiting = false;
  /** Middle of the tile around which the trees stand now. */
  let [centreX, centreZ] = [0, 0];
  let total = 0;
  /** Distance of each drawn tree from that middle, in the order of drawing. */
  const distances = new Float32Array(CAPACITY);
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion(); // no rotation: the shader turns the quads
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const color = new THREE.Color();
  const meta = route.meta.trees;
  const loader =
    meta && fetchChunk
      ? new TreeChunkLoader(meta, { minX: route.meta.terrain.minX, minZ: route.meta.terrain.minZ }, fetchChunk, (x, z, size) => {
          const away = Math.hypot(Math.max(x - centreX, 0, centreX - x - size), Math.max(z - centreZ, 0, centreZ - z - size));
          if (away <= currentRange) dirty = true;
          else waiting = true;
        })
      : undefined;
  const all = [treeMesh, shrubMesh];

  let drawn = 0;
  const finish = (counts: Map<THREE.InstancedMesh, number>) => {
    total = 0;
    for (const m of all) {
      m.count = counts.get(m) ?? 0;
      total += m.count;
      uploadFirst(m.instanceMatrix, m.count);
      uploadFirst(m.geometry.getAttribute('treeCell') as THREE.BufferAttribute, m.count);
      uploadFirst(m.instanceColor, m.count);
    }
    drawn = treeMesh.count;
  };
  const put = (counts: Map<THREE.InstancedMesh, number>, mesh: THREE.InstancedMesh, cell: number) => {
    const n = counts.get(mesh) ?? 0;
    if (n >= CAPACITY) return;
    scale.x /= CROWN_FILL;
    mesh.geometry.getAttribute('treeCell').setX(n, cell);
    mesh.setMatrixAt(n, matrix.compose(pos, quat, scale));
    mesh.setColorAt(n, color);
    counts.set(mesh, n + 1);
  };
  /** Picture for a tree: a variant of its kind, half of them mirrored. */
  const city = route.meta.banks?.kind === 'quay';
  const cellOf = (conifer: boolean, seed: number) => {
    const s = (seed * 97) % 1;
    const n = city && !conifer ? CITY_CELL + Math.floor(s * CITY_CELLS) : conifer ? BROADLEAF_CELLS + Math.floor(s * CONIFER_CELLS) : Math.floor(s * BROADLEAF_CELLS);
    return n + ((seed * 1009) % 1 < 0.5 ? 0.5 : 0);
  };

  const shrubCellOf = (seed: number) => SHRUB_CELL + Math.floor(((seed * 97) % 1) * SHRUB_CELLS) + (seed < 0.5 ? 0.5 : 0);

  const rebuildScanned = (cx: number, cz: number) => {
    const { trees, shrubs } = selectVegetation(loader!.chunks, cx, cz, currentRange, SHRUB_RANGE, CAPACITY);
    // Nearest first, so hidden far trees fail the depth test early.
    const counts = new Map<THREE.InstancedMesh, number>();
    for (const { item: t, distance, fade } of nearestFirst(trees, currentRange)) {
      // Heights in the city are guesses by kind of tree; the planes along the Thames are tall.
      const h = t.height * fade * (city ? 1.25 : 1);
      if (h < 0.5) continue;
      const seed = hash(Math.round(t.x * 10), Math.round(t.z * 10), 1);
      const sparse = distance > SPARSE_BEYOND;
      if (distance > THIN_BEYOND && seed < (sparse ? 2 / 3 : 1 / 3)) continue;
      // Sink the base a little, so trees on slopes do not show a gap under the trunk.
      pos.set(t.x, heightAt(t.x, t.z) - 0.5, t.z);
      // Low wide canopy (hedges, bush groups) would become flat discs: the crown is at most about half as wide as tall.
      const w = Math.min(t.crownRadius * (t.conifer ? 1 : CROWN_SCALE), 1 + 0.5 * t.height) * fade;
      scale.set(sparse ? w * 1.5 : w, h, w);
      let [r, g, b] = crownColour(t.r, t.g, t.b);
      if (city) [r, g, b] = [r * 0.88, g * 0.82, b * 1.02];
      // Neighbouring trees differ a little in brightness and warmth.
      const k = 0.82 + ((seed * 13) % 1) * 0.34;
      const warm = 0.96 + ((seed * 29) % 1) * 0.15;
      // Some broadleaf trees are of a paler, silvery kind (willow, poplar).
      const silver = !t.conifer && (seed * 53) % 1 > 0.86 ? 0.35 : 0;
      const mixed = (v: number, s: number) => Math.min(1, (v + (s - v) * silver) * k);
      color.setRGB(mixed(r * warm, 0.52), mixed(g, 0.58), mixed(b / warm, 0.42), THREE.SRGBColorSpace);
      // Low wide trees use the bush picture; a tall tree squashed to their shape looks wrong.
      const bushy = !city && !t.conifer && t.height < 3 * w;
      distances[counts.get(treeMesh) ?? 0] = distance;
      put(counts, treeMesh, bushy ? shrubCellOf(seed) : cellOf(t.conifer, seed));
    }
    for (const { item: s, fade } of shrubs) {
      pos.set(s.x, heightAt(s.x, s.z) - 0.2, s.z);
      scale.set(s.radius * fade, s.height * fade + 0.2, s.radius * fade);
      const k = 0.55 + (s.shade / 255) * 0.9;
      color.setRGB(Math.min(1, 0.3 * k), Math.min(1, 0.4 * k), Math.min(1, 0.2 * k), THREE.SRGBColorSpace);
      put(counts, shrubMesh, shrubCellOf(hash(Math.round(s.x * 10), Math.round(s.z * 10), 2)));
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
      put(counts, treeMesh, cellOf(t.kind === 1, t.shade));
    }
    finish(counts);
  };

  let growth = 0;
  return {
    group,
    crowns: treeMesh,
    get growth() {
      return growth;
    },
    get count() {
      return total;
    },
    setMaxDistance(d) {
      maxDistance.value = Number.isFinite(d) ? d : 1e9;
      // The reflection pass (finite distance) leaves out the shrubs: low, and hidden by the bank edge.
      shrubMesh.visible = !Number.isFinite(d);
      // Those further away are not sent at all. The camera may be anywhere in its tile and a little behind the boat.
      let n = drawn;
      if (loader && Number.isFinite(d)) while (n > 0 && distances[n - 1] > d + TILE) n--;
      treeMesh.count = n;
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
      if (dirty || waiting || !tileKey) growth++;
      tileKey = key;
      dirty = waiting = false;
      // Centre on the tile, so the set only changes when the tile does.
      centreX = (Math.floor(x / TILE) + 0.5) * TILE;
      centreZ = (Math.floor(z / TILE) + 0.5) * TILE;
      if (loader) rebuildScanned(centreX, centreZ);
      else rebuildMask(centreX, centreZ, waterLevel);
    },
  };
}
