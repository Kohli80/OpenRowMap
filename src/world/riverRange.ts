import * as THREE from 'three';

/** Length of the pieces into which long meshes along the river are cut, metres. */
const PIECE = 150;

interface Ranged {
  geometry: THREE.BufferGeometry;
  /** First index entry of each piece, and the total at the end. */
  starts: number[];
  /** Around each piece; empty ones have a negative radius. */
  spheres: THREE.Sphere[];
}

/**
 * Meshes that run along the whole river, such as the water, the quay and the bridges, sorted from its start to its end.
 * Of each only the part between the first and the last piece in the picture is drawn, still in one go.
 */
export class RiverRange {
  private readonly items: Ranged[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly mirrored = new THREE.Sphere();

  /** `path` are places along the river. The meshes must be in world coordinates and not move. */
  constructor(meshes: readonly THREE.Mesh[], path: ReadonlyArray<readonly [number, number]>) {
    const places: Array<readonly [number, number]> = [];
    let since = Infinity;
    path.forEach((p, i) => {
      since += i ? Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0;
      if (since < PIECE) return;
      places.push(p);
      since = 0;
    });
    if (places.length > 1) for (const mesh of meshes) this.items.push(sortAlong(mesh.geometry, places));
  }

  /** Call once per frame with the camera in place. What only the water's mirror shows stays in. */
  update(camera: THREE.Camera, waterLevel: number): void {
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const shows = (s: THREE.Sphere) => {
      if (s.radius < 0) return false;
      if (this.frustum.intersectsSphere(s)) return true;
      this.mirrored.copy(s).center.y = 2 * waterLevel - s.center.y;
      return this.frustum.intersectsSphere(this.mirrored);
    };
    for (const { geometry, starts, spheres } of this.items) {
      let first = 0;
      let last = spheres.length - 1;
      while (first <= last && !shows(spheres[first])) first++;
      while (last > first && !shows(spheres[last])) last--;
      if (first > last) geometry.setDrawRange(0, 0);
      else geometry.setDrawRange(starts[first], starts[last + 1] - starts[first]);
    }
  }

  /** Everything, for the shade seen from above. */
  showAll(): void {
    for (const { geometry } of this.items) geometry.setDrawRange(0, Infinity);
  }
}

function sortAlong(geometry: THREE.BufferGeometry, places: ReadonlyArray<readonly [number, number]>): Ranged {
  const p = geometry.getAttribute('position');
  const index: ArrayLike<number> = geometry.index?.array ?? Uint32Array.from({ length: p.count }, (_, i) => i);
  const count = index.length / 3;
  const pieceOf = new Uint16Array(count);
  const starts = new Array<number>(places.length + 1).fill(0);
  let nearest = 0;
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
    const x = (p.getX(a) + p.getX(b) + p.getX(c)) / 3;
    const z = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
    const away = (k: number) => (places[k][0] - x) ** 2 + (places[k][1] - z) ** 2;
    let best = away(nearest);
    for (let k = 0; k < places.length; k++) {
      const d = away(k);
      if (d < best) [best, nearest] = [d, k];
    }
    pieceOf[t] = nearest;
    starts[nearest + 1] += 3;
  }
  for (let k = 0; k < places.length; k++) starts[k + 1] += starts[k];
  const at = starts.slice();
  const sorted = new Uint32Array(index.length);
  const boxes = places.map(() => new THREE.Box3());
  const point = new THREE.Vector3();
  for (let t = 0; t < count; t++) {
    const k = pieceOf[t];
    for (let i = 0; i < 3; i++) {
      const v = index[t * 3 + i];
      sorted[at[k]++] = v;
      boxes[k].expandByPoint(point.fromBufferAttribute(p, v));
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(sorted, 1));
  return { geometry, starts, spheres: boxes.map((b) => b.getBoundingSphere(new THREE.Sphere())) };
}
