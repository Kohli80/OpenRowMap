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
}
