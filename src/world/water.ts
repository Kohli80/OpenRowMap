import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';

/** River surface from the route's triangulated water polygons, at the stored water level. */
export function buildWater(route: LoadedRoute): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(route.water.positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(route.water.indices, 1));
  // The build step makes every triangle face up, so front faces are enough.
  const material = new THREE.MeshLambertMaterial({
    color: 0x3f7fb0,
    // Keep the water in front of riverbed terrain that sits close to the surface near banks.
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  geometry.computeVertexNormals();
  // Flat water: normals straight up, even where the level changes slightly.
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'water';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
