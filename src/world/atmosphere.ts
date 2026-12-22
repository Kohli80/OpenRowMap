import * as THREE from 'three';
import { meadowNoiseTexture } from './meadow';
import { sunDirection } from './sun';

// Light moods, the shared sky colours, haze with mist over the water, and the sky as glass mirrors it
// (improve-water-sky-and-life).

export type LightMood = 'noon' | 'morning' | 'evening';
export const LIGHT_MOODS: readonly LightMood[] = ['noon', 'morning', 'evening'];

export function isLightMood(v: unknown): v is LightMood {
  return typeof v === 'string' && (LIGHT_MOODS as readonly string[]).includes(v);
}

export interface MoodSettings {
  horizon: number;
  zenith: number;
  /** Colour of the sun light, the sun disc and its glints. */
  sun: number;
  /** Haze low in the sky towards the sun. */
  sunHaze: number;
  cloudLit: number;
  cloudShade: number;
  sunIntensity: number;
  skyLight: number;
  groundLight: number;
  skyIntensity: number;
  /** Haze density; everything above BASE_FOG also becomes mist over the water. */
  fog: number;
}

/** Exponential haze of a clear day: about 9 % at 1 km, 43 % at 2.5 km, 76 % at 4 km, hiding the terrain edge. */
export const BASE_FOG = 0.0003;

export const MOODS: Record<LightMood, MoodSettings> = {
  noon: {
    horizon: 0xc6d8e6, zenith: 0x3f78c2, sun: 0xfff2dc, sunHaze: 0xf4e6cc, cloudLit: 0xfffdf8, cloudShade: 0xa9b5c6,
    sunIntensity: 2.1, skyLight: 0xd6e4f0, groundLight: 0x6a6a50, skyIntensity: 1.5, fog: BASE_FOG,
  },
  morning: {
    horizon: 0xe6d9cf, zenith: 0x6f9ccb, sun: 0xffdfb4, sunHaze: 0xffd9a6, cloudLit: 0xfff0de, cloudShade: 0xa7abc0,
    sunIntensity: 1.8, skyLight: 0xdcdfea, groundLight: 0x6e6858, skyIntensity: 1.5, fog: 0.00042,
  },
  evening: {
    horizon: 0xf7d0a4, zenith: 0x4670b4, sun: 0xffc88c, sunHaze: 0xffb873, cloudLit: 0xffdcb8, cloudShade: 0xa08e9c,
    sunIntensity: 2.0, skyLight: 0xccc8dc, groundLight: 0x74604e, skyIntensity: 1.35, fog: 0.00034,
  },
};

/** Sun position (design R8, G1): shared with the route build through `sun.ts`. */
const sun = sunDirection();
export const SUN_DIRECTION = new THREE.Vector3(sun.x, sun.y, sun.z).normalize();

// Live colours: shaders hold these objects as uniform values, so `setMoodColours` changes them everywhere.
export const HORIZON_COLOR = new THREE.Color();
export const ZENITH_COLOR = new THREE.Color();
export const SUN_COLOR = new THREE.Color();
export const SUN_HAZE_COLOR = new THREE.Color();
export const CLOUD_LIT_COLOR = new THREE.Color();
export const CLOUD_SHADE_COLOR = new THREE.Color();

export function setMoodColours(mood: LightMood): void {
  const m = MOODS[mood];
  HORIZON_COLOR.set(m.horizon);
  ZENITH_COLOR.set(m.zenith);
  SUN_COLOR.set(m.sun);
  SUN_HAZE_COLOR.set(m.sunHaze);
  CLOUD_LIT_COLOR.set(m.cloudLit);
  CLOUD_SHADE_COLOR.set(m.cloudShade);
}
setMoodColours('noon');

/** Mist density at the water per unit of haze density above BASE_FOG, and the height over which it thins out, metres. */
const MIST_GAIN = 10;
const MIST_HEIGHT = 8;
/** Height of the chase camera above the water, metres. */
const CAMERA_HEIGHT = 5;

let fogPatched = false;
/**
 * Adds mist over the water to the fog of every material. The mist depends on the height relative to the
 * camera, and its strength comes from the haze density, so materials need no extra uniform.
 */
export function installMist(): void {
  if (fogPatched) return;
  fogPatched = true;
  const chunk = THREE.ShaderChunk as Record<string, string>;
  const patch = (name: string, from: string, to: string) => {
    if (!chunk[name].includes(from)) throw new Error(`Fog shader ${name} has changed; adapt installMist`);
    chunk[name] = chunk[name].replace(from, to);
  };
  patch('fog_pars_vertex', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogUp;');
  patch('fog_vertex', 'vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\tvFogUp = dot( viewMatrix[ 1 ].xyz, mvPosition.xyz );');
  patch('fog_pars_fragment', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogUp;');
  patch(
    'fog_fragment',
    'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
    `float mist = max( fogDensity - ${BASE_FOG}, 0.0 ) * ${MIST_GAIN.toFixed(1)} * exp( - max( vFogUp + ${CAMERA_HEIGHT.toFixed(1)}, 0.0 ) / ${MIST_HEIGHT.toFixed(1)} );
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth - mist * vFogDepth );`,
  );
}

/** GLSL: `glassSky(R)` is what glass mirrors in direction R: sky with clouds, the far bank, water below. */
export const GLASS_SKY_GLSL = /* glsl */ `
uniform vec3 skyHorizon;
uniform vec3 skyZenith;
uniform vec3 skySun;
uniform vec3 skySunDirection;
uniform sampler2D skyNoise;
vec3 glassSky(vec3 R) {
  float h = max(R.y, 0.0);
  vec3 c = mix(skyHorizon, skyZenith, pow(h, 0.55));
  vec2 p = R.xz / (h + 0.15);
  float n = texture2D(skyNoise, p * 0.05).r * 0.6 + texture2D(skyNoise, p * 0.14 + 0.3).r * 0.4;
  c = mix(c, vec3(0.92, 0.93, 0.94), smoothstep(0.48, 0.72, n) * smoothstep(0.03, 0.2, h) * 0.7);
  float bank = texture2D(skyNoise, vec2(atan(R.z, R.x) * 0.6, 0.5)).r * 0.07;
  vec3 low = mix(vec3(0.07, 0.11, 0.10), vec3(0.10, 0.14, 0.07), smoothstep(-0.03, 0.0, R.y));
  c = mix(low, c, smoothstep(0.02 + bank, 0.045 + bank, R.y));
  return c + skySun * pow(max(dot(R, skySunDirection), 0.0), 500.0) * 3.0;
}
`;

/** Uniforms for GLASS_SKY_GLSL. */
export function glassSkyUniforms(): Record<string, THREE.IUniform> {
  return {
    skyHorizon: { value: HORIZON_COLOR },
    skyZenith: { value: ZENITH_COLOR },
    skySun: { value: SUN_COLOR },
    skySunDirection: { value: SUN_DIRECTION },
    skyNoise: { value: meadowNoiseTexture() },
  };
}
