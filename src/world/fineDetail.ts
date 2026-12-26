import * as THREE from 'three';

/** Layer of small parts for the main camera and the sun's shadows: the picture in the water does without them. */
export const FINE_LAYER = 1;

/** Shows a mesh in world coordinates only within `range` metres (from its middle) and not in the water's mirror. */
export function fineDetail(mesh: THREE.Mesh, range: number): THREE.LOD {
  mesh.geometry.computeBoundingSphere();
  const { center, radius } = mesh.geometry.boundingSphere!;
  const lod = new THREE.LOD();
  lod.name = 'fine detail';
  lod.position.copy(center);
  mesh.position.copy(center).negate();
  mesh.layers.set(FINE_LAYER);
  lod.addLevel(mesh, 0);
  lod.addLevel(new THREE.Object3D(), range + radius);
  return lod;
}
