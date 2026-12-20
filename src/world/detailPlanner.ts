/** A terrain chunk that has a detail image. */
export interface DetailChunk {
  key: string;
  minX: number;
  minZ: number;
  size: number;
}

export interface DetailPlan {
  /** Chunks that should hold a detail texture, nearest first. */
  want: string[];
  /** Loaded chunks to release. */
  evict: string[];
}

/** Distance from a point to a chunk's square (0 inside). */
export function distanceToChunk(c: DetailChunk, x: number, z: number): number {
  const dx = Math.max(c.minX - x, 0, x - (c.minX + c.size));
  const dz = Math.max(c.minZ - z, 0, z - (c.minZ + c.size));
  return Math.hypot(dx, dz);
}

/**
 * Picks the `limit` chunks nearest to the boat within `maxDistance` (design R3).
 * Loaded chunks outside that set are released, so the number held stays bounded.
 */
export function planDetail(
  chunks: readonly DetailChunk[],
  loaded: ReadonlySet<string>,
  x: number,
  z: number,
  limit: number,
  maxDistance: number,
): DetailPlan {
  const ranked = chunks
    .map((c) => ({ key: c.key, d: distanceToChunk(c, x, z) }))
    .filter((c) => c.d <= maxDistance)
    .sort((a, b) => a.d - b.d)
    .slice(0, Math.max(0, limit))
    .map((c) => c.key);
  const wanted = new Set(ranked);
  return { want: ranked, evict: [...loaded].filter((k) => !wanted.has(k)) };
}
