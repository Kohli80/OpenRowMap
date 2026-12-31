import * as THREE from 'three';
import { fetchAsset } from '../assets/assets';
import { GLASS_SKY_GLSL, glassSkyUniforms } from './atmosphere';
import { SURFACES } from './surfaceList';

// Photo-scanned surfaces for walls, bridges, quays and ships: relief and grain from CC0 textures of Poly Haven
// (tools/build-surfaces), weathering on top, and light from the water under bridges (add-realistic-surfaces).

/** Codes of the vertex attribute `surface`: 0 (glass on ships), 9 and 10 have no texture, the others are the places in SURFACES plus one. */
export const SURFACE = { none: 0, plaster: 1, brick: 2, concrete: 3, stone: 4, steel: 5, sheet: 6, wood: 7, tiles: 8, lacquer: 9, cloth: 10 } as const;

/**
 * Surface of a painted face, guessed from its colour: warm light greys are masonry (`masonry` says which), dark
 * blue-greys glass, everything else painted metal. With `deck`, warm mid tones are planks, as on ships.
 */
export function surfaceOf(color: { r: number; g: number; b: number }, masonry: number, deck = false): number {
  const c = new THREE.Color(color.r, color.g, color.b).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  const light = (Math.max(c.r, c.g, c.b) + Math.min(c.r, c.g, c.b)) / 2;
  const warm = c.r - c.b;
  if (deck) {
    if (warm > 0.15 && light > 0.35 && c.r - c.g < 0.2 && c.r - c.g > 0.02) return SURFACE.wood;
    return light < 0.17 ? SURFACE.none : SURFACE.steel;
  }
  if (c.r >= c.g - 0.004 && c.g >= c.b - 0.004 && warm > 0.015 && warm < 0.24 && light > 0.42) return masonry;
  return SURFACE.steel;
}

const flat = () => {
  const t = new THREE.DataArrayTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, 1);
  t.needsUpdate = true;
  return t;
};
/** Shared by all materials: plain until the pictures have arrived. */
const maps = { value: flat() };
export const waterLevel = { value: 0 };
const time = { value: 0 };

/** Water level at the boat and world time, for the wet foot of piers and the light under bridges. */
export function setSurfaceWater(level: number, now: number): void {
  waterLevel.value = level;
  time.value = now;
}

/** Loads the surfaces; until then, and if it fails, everything is drawn in plain colours. */
export async function loadSurfaces(url: string): Promise<void> {
  const res = await fetchAsset(url);
  const picture = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture, 0, 0);
  const data = ctx.getImageData(0, 0, picture.width, picture.height).data;
  const t = new THREE.DataArrayTexture(new Uint8Array(data.buffer), picture.width, picture.width, picture.height / picture.width);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  maps.value = t;
}

export const surfaceUniforms = () => ({ surfaceMaps: maps, surfaceWater: waterLevel, surfaceTime: time });

/** GLSL: `surfaceAt(code, uv, dx, dy)` gives normal x, y (-1 to 1) and brightness around 1; uv in metres. */
export const SURFACE_GLSL = /* glsl */ `
uniform highp sampler2DArray surfaceMaps;
uniform float surfaceWater;
uniform float surfaceTime;
const float SURFACE_SIZE[${SURFACES.length}] = float[](${SURFACES.map((s) => s.size.toFixed(2)).join(', ')});
vec3 surfaceAt(float code, vec2 uv, vec2 dx, vec2 dy) {
  if (code < 0.5 || code > 8.5) return vec3(0.0, 0.0, 1.0);
  float size = SURFACE_SIZE[int(code + 0.5) - 1];
  vec3 t = textureGrad(surfaceMaps, vec3(uv / size, floor(code - 0.5)), dx / size, dy / size).rgb;
  return vec3(t.rg * 2.0 - 1.0, t.b * 2.0);
}
`;

const WAVE_LIGHT_GLSL = /* glsl */ `
// Net of light that waves throw on what is above them; fades out where it would be finer than a pixel.
float waveLight(vec3 p) {
  vec2 q = p.xz + p.y * vec2(0.6, 0.5);
  vec2 drift = surfaceTime * vec2(0.021, 0.015);
  float a = texture2D(skyNoise, q * 0.037 + drift).r;
  float b = texture2D(skyNoise, q * 0.045 - drift.yx + 0.5).r;
  float web = 1.0 - smoothstep(0.0, 0.17, abs(a - b));
  vec2 w = fwidth(q);
  return web * web * (1.0 - smoothstep(0.15, 0.6, max(w.x, w.y)));
}
`;

/**
 * Adds surfaces to a Lambert or Phong material whose geometry carries the attribute `surface`. Wraps what
 * addWallGrid did before, so the texture lies under the windows. `gloss` adds the mirrored sky, as on ships, whose
 * waterline is at y = 0 of the model; `wear` (0 to 1) is how rusty and dented they are. With `lit` the panes, which are
 * bluer than anything else that dark, shine at night.
 */
export function addSurfaces(material: THREE.MeshPhongMaterial | THREE.MeshLambertMaterial, gloss = false, wear = 0, lit = false): void {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, surfaceUniforms(), glassSkyUniforms(), gloss ? { surfaceWear: { value: wear } } : {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float surface;\nvarying float vSurface;\nvarying vec3 vSurfacePos;\nvarying vec3 vSurfaceNormal;\nvarying vec3 vSurfaceWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;\nvSurfacePos = position;\nvSurfaceNormal = normal;\nvSurfaceWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    const sky = shader.fragmentShader.includes('vec3 glassSky(') ? '' : GLASS_SKY_GLSL;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${WAVE_LIGHT_GLSL}void main() {`)
      .replace('#include <common>', `#include <common>\nvarying float vSurface;\nvarying vec3 vSurfacePos;\nvarying vec3 vSurfaceNormal;\nvarying vec3 vSurfaceWorld;\nuniform mat3 normalMatrix;\n${gloss ? 'uniform float surfaceWear;\n' : ''}${sky}${SURFACE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
// The texture is projected along the axis the face looks along most.
vec3 surfN = abs(vSurfaceNormal);
vec3 surfT = surfN.x > surfN.z ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
vec3 surfB = vec3(0.0, 1.0, 0.0);
if (surfN.y > 0.75) { surfT = vec3(1.0, 0.0, 0.0); surfB = vec3(0.0, 0.0, 1.0); }
vec3 surfDx = dFdx(vSurfacePos);
vec3 surfDy = dFdy(vSurfacePos);
vec2 surfUV = vec2(dot(vSurfacePos, surfT), dot(vSurfacePos, surfB));
vec3 surf = surfaceAt(vSurface, surfUV, vec2(dot(surfDx, surfT), dot(surfDx, surfB)), vec2(dot(surfDy, surfT), dot(surfDy, surfB)));
float surfUp = vSurfaceWorld.y - surfaceWater;
{
  // Painted metal shows less grain than stone.
  float metal = step(4.5, vSurface) * step(vSurface, 5.5);
  float grain = mix(0.85, 0.45, metal);
  vec3 c = diffuseColor.rgb * mix(1.0, surf.z, grain);
  if (vSurface > 0.5 && vSurface < 8.5 && surfN.y < 0.75) {
    // Rain washes dirt down in streaks; larger patches differ in tone.
    float streak = texture2D(skyNoise, vec2(surfUV.x * 0.021, surfUV.y * 0.0016)).r;
    float patches = texture2D(skyNoise, surfUV * 0.0031 + 0.2).r;
    c *= 1.05 - mix(0.2, 0.1, metal) * smoothstep(0.45, 0.85, streak) - 0.14 * (patches - 0.5);
    ${gloss ? `// Rust runs down from scuppers and seams, scum stands along the waterline.
    float y = vSurfacePos.y;
    float run = texture2D(skyNoise, vec2(surfUV.x * 0.09, y * 0.004 + 0.37)).r;
    float spots = texture2D(skyNoise, surfUV * vec2(0.05, 0.03)).r;
    float rust = smoothstep(0.6, 0.8, run) * smoothstep(0.4, 0.62, spots) * metal * surfaceWear;
    c = mix(c, vec3(0.2, 0.085, 0.035), rust * 0.55);
    float line = y - 0.16 - (run - 0.5) * 0.3;
    c = mix(c, c * 0.45 + vec3(0.02, 0.024, 0.014), (1.0 - smoothstep(0.0, 0.14, line)) * (0.35 + 0.5 * surfaceWear));` : `// Wet foot and algae where the water stands or splashes.
    float line = surfUp + (streak - 0.5) * 0.7;
    c = mix(c, c * vec3(0.34, 0.37, 0.27), 1.0 - smoothstep(0.25, 0.9, line));
    c = mix(c, c * vec3(0.78, 0.8, 0.68), 1.0 - smoothstep(0.8, 2.4, line));`}
  }
  diffuseColor.rgb = c;
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
normal = normalize(normal + normalize(normalMatrix * surfT) * surf.x * 0.9 + normalize(normalMatrix * surfB) * surf.y * 0.9);
${gloss ? `// Plates sag between the frames of the hull, seen in what they mirror.
normal = normalize(normal + normalize(normalMatrix * surfT) * step(4.5, vSurface) * step(vSurface, 5.5) * step(surfN.y, 0.75) * surfaceWear * 0.05 * sin(surfUV.x * 8.4) * (1.0 - smoothstep(0.1, 0.35, fwidth(surfUV.x))));` : ''}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `${
          gloss
            ? `{
  vec3 worldN = normalize(vec3(vec4(normal, 0.0) * viewMatrix));
  vec3 toEye = normalize(cameraPosition - vSurfaceWorld);
  float glass = 1.0 - step(0.5, vSurface);
  float wood = step(6.5, vSurface) * step(vSurface, 7.5);
  float f0 = mix(0.035, 0.1, glass);
  float shine = (f0 + (1.0 - f0) * pow(1.0 - clamp(dot(toEye, worldN), 0.0, 1.0), 5.0)) * mix(0.75, 1.0, glass) * (1.0 - 0.85 * wood) * step(vSurface, 9.5);
  outgoingLight = mix(outgoingLight, glassSky(reflect(-toEye, worldN)), shine);${lit ? `
  if (nightLight > 0.5 && glass > 0.5 && vColor.b - vColor.r > 0.01) {
    // Cabins and saloons, each about 2.4 m long.
    float room = fract(sin(floor(vSurfacePos.z / 2.4) * 12.9898 + floor(vSurfacePos.y / 2.2) * 78.233) * 43758.5453);
    outgoingLight += vec3(1.0, 0.66, 0.34) * (room < 0.72 ? 0.35 + 0.45 * room : 0.04);
  }` : ''}
  outgoingLight += diffuseColor.rgb * skySun * 0.3 * waveLight(vSurfaceWorld) * (1.0 - surfN.y) * exp(-max(vSurfacePos.y, 0.0) / 1.1);
}`
            : `// Sunlight thrown up by the waves plays on undersides and on piers close to the water.
{
  float under = smoothstep(0.1, -0.7, vSurfaceNormal.y);
  float low = exp(-max(surfUp, 0.0) / 9.0) * step(0.0, surfUp);
  float reach = max(under, 0.12 * (1.0 - surfN.y)) * low;
  if (reach > 0.02) {
    outgoingLight += diffuseColor.rgb * (skyHorizon * 0.25 + skySun * 0.4 * waveLight(vSurfaceWorld)) * reach;
  }
}`
        }
#include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `${key}-surfaces-v2${gloss ? '-gloss' : ''}`;
}
