import type * as THREE from 'three';
import type { LightMood } from './atmosphere';

// Which lights are on in which light mood (add-night-mode D3). Materials hold these objects as uniform values, so
// `setNightLight` switches them everywhere. All materials with fog know `nightLight` (shade.ts).

/** 1 in the light moods "Abend" and "Nacht", otherwise 0. */
export const eveningLight = { value: 0 };
/** 1 in the light mood "Nacht", otherwise 0. */
export const nightLight = { value: 0 };

export function setNightLight(mood: LightMood): void {
  eveningLight.value = mood === 'evening' || mood === 'night' ? 1 : 0;
  nightLight.value = mood === 'night' ? 1 : 0;
  for (const o of ofNight) o.visible = nightLight.value > 0;
}

const ofNight = new Set<THREE.Object3D>();
/** What is drawn at night only; in the other moods it costs nothing. */
export function nightOnly<T extends THREE.Object3D>(o: T): T {
  ofNight.add(o);
  o.visible = nightLight.value > 0;
  return o;
}
