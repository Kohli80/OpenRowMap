import * as THREE from 'three';

/** Whether something is so low and far away that the waves hide nearly all of its mirror image in the water. */
export function looksFlat(box: THREE.Box3, x: number, z: number, waterLevel: number, leastHeight: number): boolean {
  const dx = Math.max(box.min.x - x, 0, x - box.max.x);
  const dz = Math.max(box.min.z - z, 0, z - box.max.z);
  return box.max.y - waterLevel < leastHeight * Math.hypot(dx, dz);
}

/**
 * Leaves low buildings far away out of the water's mirror image. Meshes with the same `userData.tile` go together,
 * or roofs would hang in the water without their walls.
 */
export class MirroredBuildings {
  private readonly tiles: Array<{ meshes: THREE.Mesh[]; box: THREE.Box3 }> = [];
  private readonly hidden: THREE.Mesh[] = [];

  /** The meshes in `groups` must not move. */
  constructor(groups: readonly THREE.Object3D[]) {
    for (const group of groups) {
      const byName = new Map<unknown, { meshes: THREE.Mesh[]; box: THREE.Box3 }>();
      group.updateMatrixWorld(true);
      group.traverse((o) => {
        // Small parts on their own layer are never mirrored.
        if (!(o instanceof THREE.Mesh) || !o.layers.isEnabled(0)) return;
        const name: unknown = o.userData.tile ?? o;
        let tile = byName.get(name);
        if (!tile) byName.set(name, (tile = { meshes: [], box: new THREE.Box3() }));
        tile.meshes.push(o);
        tile.box.expandByObject(o);
      });
      this.tiles.push(...byName.values());
    }
  }

  /** Call before drawing the mirror image; `leastHeight` is height above the water per metre of distance, 0 for everything. */
  hide(x: number, z: number, waterLevel: number, leastHeight: number): void {
    for (const { meshes, box } of this.tiles) {
      if (!looksFlat(box, x, z, waterLevel, leastHeight)) continue;
      for (const mesh of meshes) {
        if (!mesh.visible) continue;
        mesh.visible = false;
        this.hidden.push(mesh);
      }
    }
  }

  /** Call after it. */
  restore(): void {
    for (const mesh of this.hidden) mesh.visible = true;
    this.hidden.length = 0;
  }
}
