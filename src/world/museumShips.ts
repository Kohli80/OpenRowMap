import * as THREE from 'three';
import { endeavourModel } from './endeavour';
import type { Mesher } from './mesher';
import { onslowModel } from './onslow';
import { SURFACE, addSurfaces } from './surfaces';
import { vampireModel } from './vampire';

// The ships of the Australian National Maritime Museum in Darling Harbour. Their places come from their outlines in
// OpenStreetMap, which are left out of the route (`drop` in sydney-harbour.city.json); all three bows point south-west.

export interface MuseumShip {
  name: string;
  /** Middle of the ship on the local plane, and the direction of the bow. */
  x: number;
  z: number;
  bowX: number;
  bowZ: number;
  length: number;
  beam: number;
  model: () => Mesher;
}

export const MUSEUM_SHIPS: MuseumShip[] = [
  { name: 'HMB Endeavour', x: -872.8, z: 706.8, bowX: -0.71, bowZ: 0.704, length: 34, beam: 8.9, model: endeavourModel },
  { name: 'HMAS Onslow', x: -865.5, z: 776.9, bowX: -0.7105, bowZ: 0.7037, length: 90, beam: 8.1, model: onslowModel },
  { name: 'HMAS Vampire', x: -849.7, z: 800.6, bowX: -0.7181, bowZ: 0.6959, length: 118.9, beam: 13.1, model: vampireModel },
];

/** The three ships at their berths, on water at height 0. */
export function buildMuseumShips(): THREE.Mesh[] {
  const material = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 25, specular: 0x202326 });
  addSurfaces(material, true, 0.3);
  return MUSEUM_SHIPS.map((ship) => {
    const mesh = new THREE.Mesh(ship.model().geometry(false, SURFACE.steel, true), material);
    mesh.name = ship.name;
    mesh.position.set(ship.x, 0, ship.z);
    mesh.rotation.y = Math.atan2(ship.bowX, ship.bowZ);
    return mesh;
  });
}
