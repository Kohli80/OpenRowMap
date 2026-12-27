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

/** Weather goes with every light mood (add-weather). */
export type Weather = 'clear' | 'mist' | 'rain';
export const WEATHERS: readonly Weather[] = ['clear', 'mist', 'rain'];

export function isWeather(v: unknown): v is Weather {
  return typeof v === 'string' && (WEATHERS as readonly string[]).includes(v);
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
  /** Sunlight thrown back by the ground onto walls in the shade. */
  bounce: number;
  /** Haze density; everything above BASE_FOG also becomes mist over the water. */
  fog: number;
}

export interface Conditions extends MoodSettings {
  /** 0: the sun casts clear shadows, 1: its light comes evenly from the whole sky. */
  overcast: number;
  /** How much further than on a fine day the clouds close, 0 to 1. */
  clouds: number;
  /** Share of the sun disc and its glitter that still shows. */
  disc: number;
  /** 0: dry, 1: it rains. */
  rain: number;
}

/** Exponential haze of a clear day: about 9 % at 1 km, 43 % at 2.5 km, 76 % at 4 km, hiding the terrain edge. */
export const BASE_FOG = 0.0003;

/** Haze density of a clear day on the present route; what lies above it becomes mist. Shared by all materials (shade.ts). */
export const HAZE_CLEAR = { value: BASE_FOG };

export const MOODS: Record<LightMood, MoodSettings> = {
  noon: {
    horizon: 0xc6d8e6, zenith: 0x3f78c2, sun: 0xfff2dc, sunHaze: 0xf4e6cc, cloudLit: 0xfffdf8, cloudShade: 0xa9b5c6,
    sunIntensity: 2.85, skyLight: 0xc4d8f0, groundLight: 0x5e5a48, skyIntensity: 1.05, bounce: 0.75, fog: BASE_FOG,
  },
  morning: {
    horizon: 0xe6d9cf, zenith: 0x6f9ccb, sun: 0xffdfb4, sunHaze: 0xffd9a6, cloudLit: 0xfff0de, cloudShade: 0xa7abc0,
    sunIntensity: 2.45, skyLight: 0xccd6ec, groundLight: 0x645c4e, skyIntensity: 1.1, bounce: 0.65, fog: 0.00042,
  },
  evening: {
    horizon: 0xf7d0a4, zenith: 0x4670b4, sun: 0xffc88c, sunHaze: 0xffb873, cloudLit: 0xffdcb8, cloudShade: 0xa08e9c,
    sunIntensity: 2.65, skyLight: 0xbcc0e0, groundLight: 0x685444, skyIntensity: 1.0, bounce: 0.7, fog: 0.00034,
  },
};

const blend = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

/** Colours and light of a mood in the given weather. */
export function conditions(mood: LightMood, weather: Weather): Conditions {
  const m = MOODS[mood];
  if (weather === 'mist') {
    // Light fog: about 30 % haze at 500 m, 75 % at 1 km. The sun still comes through, pale.
    const horizon = blend(m.horizon, 0xd6d8d8, 0.7);
    return {
      ...m, horizon, zenith: blend(m.zenith, horizon, 0.8), sun: blend(m.sun, 0xf2efe8, 0.4), sunHaze: blend(m.sunHaze, horizon, 0.4),
      cloudLit: blend(m.cloudLit, horizon, 0.65), cloudShade: blend(m.cloudShade, horizon, 0.8),
      sunIntensity: m.sunIntensity * 0.6, skyLight: blend(m.skyLight, 0xd8dde0, 0.6), skyIntensity: m.skyIntensity * 1.3, bounce: m.bounce * 0.6,
      fog: 0.0012, overcast: 0.45, clouds: 0.1, disc: 0.35, rain: 0,
    };
  }
  if (weather === 'rain') {
    const horizon = blend(m.horizon, 0xa3adb4, 0.82);
    return {
      ...m, horizon, zenith: blend(m.zenith, 0x727d87, 0.88), sun: blend(m.sun, 0xe4e9ee, 0.75), sunHaze: horizon,
      cloudLit: blend(m.cloudLit, 0xa9b2ba, 0.85), cloudShade: blend(m.cloudShade, 0x6d7882, 0.85),
      sunIntensity: m.sunIntensity * 0.3, skyLight: blend(m.skyLight, 0xcdd5db, 0.75), skyIntensity: m.skyIntensity * 1.35, bounce: 0,
      fog: 0.0008, overcast: 1, clouds: 1, disc: 0, rain: 1,
    };
  }
  return { ...m, overcast: 0, clouds: 0, disc: 1, rain: 0 };
}

/** Sun position (design R8, G1): shared with the route build through `sun.ts`. */
const sun = sunDirection();
export const SUN_DIRECTION = new THREE.Vector3(sun.x, sun.y, sun.z).normalize();

/** Turns the sun for a route south of the equator (add-sydney-route). Call before anything of the world is made. */
export function setSunAzimuth(degrees?: number): void {
  const { x, y, z } = sunDirection(degrees);
  SUN_DIRECTION.set(x, y, z).normalize();
}

// Live colours: shaders hold these objects as uniform values, so `setMoodColours` changes them everywhere.
export const HORIZON_COLOR = new THREE.Color();
export const ZENITH_COLOR = new THREE.Color();
export const SUN_COLOR = new THREE.Color();
export const SUN_HAZE_COLOR = new THREE.Color();
export const CLOUD_LIT_COLOR = new THREE.Color();
export const CLOUD_SHADE_COLOR = new THREE.Color();

/** How far the clouds close, for the sky's shader. */
export const CLOUD_COVER = { value: 0 };

export function setMoodColours(mood: LightMood, weather: Weather = 'clear'): void {
  const m = conditions(mood, weather);
  CLOUD_COVER.value = m.clouds;
  HORIZON_COLOR.set(m.horizon);
  ZENITH_COLOR.set(m.zenith);
  SUN_COLOR.set(m.sun).multiplyScalar(m.disc);
  SUN_HAZE_COLOR.set(m.sunHaze);
  CLOUD_LIT_COLOR.set(m.cloudLit);
  CLOUD_SHADE_COLOR.set(m.cloudShade);
}
setMoodColours('noon');

/** Mist density at the water per unit of haze density above BASE_FOG, and the height over which it thins out, metres. */
const MIST_GAIN = 10;
const MIST_HEIGHT = 8;
/** The mist gets no denser than this; beyond it fog lies evenly over the land. */
const MIST_LIMIT = 0.0002;
/** Height of the chase camera above the water, metres. */
const CAMERA_HEIGHT = 5;

/**
 * How fast the haze builds up per colour channel. Air scatters blue light most, so distant hills first
 * turn blue and only then fade away (after Inigo Quilez, "Better Fog").
 */
const HAZE_SPREAD = 'vec3( 0.85, 1.0, 1.4 )';

/** GLSL: `hazeTint(dir)` is the share of the warm sun haze at the horizon in direction dir. Sky and fog share it, so they meet. */
export function hazeTintGlsl(): string {
  const across = new THREE.Vector2(SUN_DIRECTION.x, SUN_DIRECTION.z).normalize();
  return /* glsl */ `
float hazeTint(vec3 dir) {
  float toSun = max(dot(dir.xz, vec2(${across.x.toFixed(6)}, ${across.y.toFixed(6)})) / max(length(dir.xz), 1e-4), 0.0);
  return toSun * toSun * toSun * 0.45;
}
`;
}

/** A colour that three.js passes on by reference when it copies the uniforms for each material, linear or as shown on screen. */
function liveColour(c: THREE.Color, space: THREE.ColorSpace) {
  const out = { r: 0, g: 0, b: 0 };
  return { get r() { return c.getRGB(out, space).r; }, get g() { return c.getRGB(out, space).g; }, get b() { return c.getRGB(out, space).b; } };
}

let fogPatched = false;
/**
 * Replaces the fog of every material: haze that scatters blue most and turns warmer towards the sun, and
 * mist over the water. The mist depends on the height relative to the camera, and its strength comes from
 * the haze density. Must run before any material is created.
 */
export function installHaze(): void {
  if (fogPatched) return;
  fogPatched = true;
  const uniforms = { hazeSun: { value: liveColour(SUN_HAZE_COLOR, THREE.SRGBColorSpace) }, hazeSunLinear: { value: liveColour(SUN_HAZE_COLOR, THREE.LinearSRGBColorSpace) } };
  Object.assign(THREE.UniformsLib.fog, uniforms);
  for (const shader of Object.values(THREE.ShaderLib)) if ('fogColor' in shader.uniforms) Object.assign(shader.uniforms, uniforms);

  const chunk = THREE.ShaderChunk as Record<string, string>;
  const patch = (name: string, from: string, to: string) => {
    if (!chunk[name].includes(from)) throw new Error(`Fog shader ${name} has changed; adapt installHaze`);
    chunk[name] = chunk[name].replace(from, to);
  };
  // From the camera to the point, in world axes.
  patch('fog_pars_vertex', 'varying float vFogDepth;', `varying vec3 vFogRay;\n\tvarying float vHazeTint;\n${hazeTintGlsl()}`);
  patch('fog_vertex', 'vFogDepth = - mvPosition.z;', 'vFogRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n\tvHazeTint = hazeTint( vFogRay );');
  patch('fog_pars_fragment', 'varying float vFogDepth;', 'varying vec3 vFogRay;\n\tvarying float vHazeTint;\n\tuniform vec3 hazeSun;\n\tuniform vec3 hazeSunLinear;\n\tuniform float hazeClear;');
  patch(
    'fog_fragment',
    'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
    `float fogDistance2 = dot( vFogRay, vFogRay );
		float mist = clamp( fogDensity - hazeClear, 0.0, ${MIST_LIMIT} ) * ${MIST_GAIN.toFixed(1)} * exp( - max( vFogRay.y + ${CAMERA_HEIGHT.toFixed(1)}, 0.0 ) / ${MIST_HEIGHT.toFixed(1)} );
		vec3 fogFactor = 1.0 - exp( - fogDensity * fogDensity * fogDistance2 * ${HAZE_SPREAD} - mist * sqrt( fogDistance2 ) );
		// three.js gives fogColor in the colour space of the output; the reflection is drawn in linear colours.
		bool linearOutput = linearToOutputTexel( vec4( 0.5 ) ).g < 0.6;
		vec3 hazeColor = mix( fogColor, linearOutput ? hazeSunLinear : hazeSun, vHazeTint );`,
  );
  // The other fog type is not used; it would not compile with the uniforms above.
  patch('fog_fragment', 'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );', '#error Only FogExp2 is supported, see installHaze');
  patch('fog_fragment', 'mix( gl_FragColor.rgb, fogColor, fogFactor )', 'mix( gl_FragColor.rgb, hazeColor, fogFactor )');
}

/** GLSL: `glassSky(R)` is what glass mirrors in direction R: sky with clouds, the far bank, water below. */
export const GLASS_SKY_GLSL = /* glsl */ `
uniform vec3 skyHorizon;
uniform vec3 skyZenith;
uniform vec3 skySun;
uniform vec3 skySunDirection;
uniform vec3 skyCloud;
uniform sampler2D skyNoise;
vec3 glassSky(vec3 R) {
  float h = max(R.y, 0.0);
  vec3 c = mix(skyHorizon, skyZenith, pow(h, 0.55));
  vec2 p = R.xz / (h + 0.15);
  float n = texture2D(skyNoise, p * 0.05).r * 0.6 + texture2D(skyNoise, p * 0.14 + 0.3).r * 0.4;
  c = mix(c, skyCloud * 0.93, smoothstep(0.48, 0.72, n) * smoothstep(0.03, 0.2, h) * 0.7);
  float bank = texture2D(skyNoise, vec2(atan(R.z, R.x) * 0.6, 0.5)).r * 0.07;
  // The far bank, hazy and out of focus: a sharp dark edge would look like a painted forest on high towers.
  vec3 low = mix(vec3(0.09, 0.12, 0.12), mix(vec3(0.15, 0.18, 0.15), skyHorizon, 0.18), smoothstep(-0.12, 0.02, R.y));
  c = mix(low, c, smoothstep(0.0, 0.05 + bank, R.y));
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
    skyCloud: { value: CLOUD_LIT_COLOR },
    skyNoise: { value: meadowNoiseTexture() },
  };
}
