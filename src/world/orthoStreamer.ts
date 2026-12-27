import * as THREE from 'three';
import { RIDE_TIMEOUT, fetchAsset } from '../assets/assets';
import { RetryDelay } from '../assets/retry';
import { detailFile, type OrthoMeta } from '../route/routeFormat';
import { planDetail, type DetailChunk } from './detailPlanner';
import type { TerrainChunk } from './terrain';

/** Detail textures further than this from the boat are never kept (design R3). */
const MAX_DISTANCE = 3000;
const PLAN_INTERVAL_MS = 1000;
const MAX_IN_FLIGHT = 2;

/** Loads an image as a texture without flipping (v grows southwards, like the image rows). */
export async function loadImageTexture(url: string, renderer: THREE.WebGLRenderer, timeout?: number): Promise<THREE.Texture> {
  const res = await fetchAsset(url, timeout);
  // Decoding happens off the main thread.
  const bitmap = await createImageBitmap(await res.blob());
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return texture;
}

/**
 * Streams detail imagery for the terrain chunks near the boat: nearest first,
 * at most one GPU upload per frame, released when no longer among the nearest.
 */
export class OrthoStreamer {
  private readonly candidates: DetailChunk[];
  private readonly byKey = new Map<string, TerrainChunk>();
  private readonly held = new Map<string, THREE.Texture>();
  private readonly loading = new Set<string>();
  private readonly ready: Array<{ key: string; texture: THREE.Texture }> = [];
  private readonly retry = new RetryDelay();
  private wanted = new Set<string>();
  private lastPlan = -Infinity;

  constructor(
    private readonly dir: string,
    private readonly ortho: OrthoMeta,
    chunks: TerrainChunk[],
    private readonly renderer: THREE.WebGLRenderer,
    private readonly setPicture: (chunk: TerrainChunk, picture: THREE.Texture | null) => void,
    private limit: number,
  ) {
    for (const c of chunks) this.byKey.set(c.key, c);
    const withDetail = new Set(ortho.detail.chunks.map(([r, c]) => `${r}_${c}`));
    this.candidates = chunks.filter((c) => withDetail.has(c.key));
  }

  /** Detail textures currently on the GPU. */
  get count(): number {
    return this.held.size;
  }

  setLimit(limit: number): void {
    this.limit = limit;
    this.lastPlan = -Infinity;
  }

  /** Call once per frame with the boat position. */
  update(x: number, z: number, now: number): void {
    if (now - this.lastPlan >= PLAN_INTERVAL_MS) {
      this.lastPlan = now;
      this.plan(x, z);
    }
    // One upload per frame keeps frame times even.
    const next = this.ready.shift();
    if (next) this.apply(next.key, next.texture);
  }

  private plan(x: number, z: number): void {
    const loadedOrPending = new Set([...this.held.keys(), ...this.loading, ...this.ready.map((r) => r.key)]);
    const { want, evict } = planDetail(this.candidates, loadedOrPending, x, z, this.limit, MAX_DISTANCE);
    this.wanted = new Set(want);
    for (const key of evict) this.release(key);
    for (const key of want) {
      if (this.loading.size >= MAX_IN_FLIGHT) break;
      if (this.held.has(key) || this.loading.has(key) || this.ready.some((r) => r.key === key) || !this.retry.ready(key)) continue;
      this.load(key);
    }
  }

  private load(key: string): void {
    const chunk = this.byKey.get(key)!;
    this.loading.add(key);
    loadImageTexture(this.dir + detailFile(this.ortho, chunk.row, chunk.col), this.renderer, RIDE_TIMEOUT)
      .then((texture) => {
        this.retry.loaded(key);
        texture.channel = 1;
        if (this.loading.delete(key) && this.wanted.has(key)) this.ready.push({ key, texture });
        else disposeTexture(texture);
      })
      .catch((err: unknown) => {
        this.loading.delete(key);
        this.retry.failed(key);
        console.warn(err);
      });
  }

  private apply(key: string, texture: THREE.Texture): void {
    if (!this.wanted.has(key)) {
      disposeTexture(texture);
      return;
    }
    this.renderer.initTexture(texture);
    this.setPicture(this.byKey.get(key)!, texture);
    this.held.set(key, texture);
  }

  private release(key: string): void {
    this.loading.delete(key); // a pending load is dropped when it arrives
    const i = this.ready.findIndex((r) => r.key === key);
    if (i >= 0) disposeTexture(this.ready.splice(i, 1)[0].texture);
    const texture = this.held.get(key);
    if (!texture) return;
    this.setPicture(this.byKey.get(key)!, null);
    disposeTexture(texture);
    this.held.delete(key);
  }
}

function disposeTexture(texture: THREE.Texture): void {
  texture.dispose();
  const image = texture.image as ImageBitmap | undefined;
  image?.close?.();
}
