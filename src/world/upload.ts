import type * as THREE from 'three';

/** Sends only the first `count` items of a buffer to the graphics card again, not the whole of its capacity. */
export function uploadFirst(attribute: THREE.BufferAttribute | null, count: number): void {
  if (!attribute || count === 0) return;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}
