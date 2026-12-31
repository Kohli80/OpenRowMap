import * as THREE from 'three';
import { HAZE_CLEAR, HAZE_DIRECTION, HORIZON_COLOR, SUN_COLOR, SUN_DIRECTION } from './atmosphere';
import { nightLight } from './nightLight';

// Shadows of the sun and open sky for everything that stands still (add-shadows-and-sky-light). The sun never moves,
// so for every spot there is one height above which the sun reaches it. A picture of the world from above gives that
// height and how much sky is open, in a square around the boat that is worked out again every STEP metres, a little
// per frame. Every material reads it with one texture lookup.

/** Meshes on this layer throw shadows and hide the sky. */
export const SHADE_LAYER = 3;
/** Metres per texel. */
const TEXEL = 1.6;
/** The square is worked out again after the boat has moved this far. */
const STEP = 100;
/** Share of the square's half width by which it lies ahead of the boat. */
const AHEAD = 0.45;
/** Doublings of the shadow sweep: 2^8 texels, more than the longest shadow of the Shard. */
const SWEEPS = 8;
/** The sky is counted in this many strips, one per frame. */
const STRIPS = 4;

/** Height of the sun over one metre on the ground; the same wherever it stands. */
const SUN_RISE = SUN_DIRECTION.y / Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.z);
/** Direction to the sun on the ground, east and south; a route may turn the sun before the world is made. */
const across = new THREE.Vector2();
const lookAtSun = () => across.set(SUN_DIRECTION.x, SUN_DIRECTION.z).normalize();
lookAtSun();

const empty = new THREE.DataTexture(new Uint8Array([0, 255, 0, 0]), 1, 1);
empty.needsUpdate = true;

/** Held by all materials at once: they are handed on by reference, see `installShade`. */
export const shadeUniforms = {
  /** Height the sun reaches down to, share of open sky at the ground, height of the ground, height of what hides the sky. */
  shadeMap: { value: empty as THREE.Texture },
  /** West edge, south edge, 1 / width, 1 when there is a picture. */
  shadeFrame: { value: new THREE.Vector4(0, 0, 1, 0) },
  /** Heights in the picture are relative to this. */
  shadeBase: { value: 0 },
  /** Sunlight thrown back by the ground onto walls that face away from the sun. */
  shadeBounce: { value: new THREE.Color() },
  /** 1: clouds spread the sun's light over the whole sky, so it throws no clear shadows (add-weather). */
  shadeOvercast: { value: 0 },
  /** 1: rain has wetted everything under the open sky. */
  shadeWet: { value: 0 },
  /** What wet ground mirrors. */
  shadeWetSky: { value: HORIZON_COLOR },
  hazeClear: HAZE_CLEAR,
  hazeDirection: HAZE_DIRECTION,
  /** 1 in the light mood "Nacht", for all that shines or looks different then. */
  nightLight,
  /** Height the sun reaches down to over the whole route, for shadows of mountains (add-geirangerfjord-route). */
  shadeLand: { value: empty as THREE.Texture },
  /** West and north edge, 1 / width, 1 / depth; all 0 when the land is too low to matter. */
  shadeLandFrame: { value: new THREE.Vector4(0, 0, 0, 0) },
};

export const SHADE_GLSL = /* glsl */ `
uniform highp sampler2D shadeMap;
uniform highp vec4 shadeFrame;
uniform float shadeBase;
uniform vec3 shadeBounce;
uniform float shadeOvercast;
uniform float shadeWet;
uniform float nightLight;
uniform vec3 shadeWetSky;
uniform highp sampler2D shadeLand;
uniform highp vec4 shadeLandFrame;
// Share of the sun and of the sky's light at p; walls look a little in front of themselves.
vec2 shadeAt(vec3 p, vec3 n, float reach) {
  vec2 at = vec2(p.x + n.x * reach - shadeFrame.x, shadeFrame.y - p.z - n.z * reach) * shadeFrame.z;
  vec2 rim = min(at, 1.0 - at);
  float known = smoothstep(0.0, 0.05, min(rim.x, rim.y)) * shadeFrame.w;
  // Mountains throw their shadow for kilometres; its edge is as soft as the sun is wide.
  float land = 1.0;
  if (shadeLandFrame.z > 0.0) land = smoothstep(-7.0, 7.0, p.y + 5.0 - textureLod(shadeLand, (p.xz - shadeLandFrame.xy) * shadeLandFrame.zw, 0.0).r);
  if (known <= 0.0) return vec2(mix(land, 1.0, shadeOvercast), 1.0);
  vec4 t = textureLod(shadeMap, at, 0.0);
  float y = p.y - shadeBase;
  float sun = smoothstep(-1.4, 1.4, y + 0.7 - t.r);
  float open = mix(t.g, 1.0, smoothstep(0.0, 1.0, (y - t.b) / max(t.a - t.b, 1.0)));
  // Under a deck or a crown.
  open = mix(open, 0.6, smoothstep(1.5, 6.0, t.b - y));
  return mix(vec2(mix(land, 1.0, shadeOvercast), 1.0), vec2(mix(min(sun, land), open, shadeOvercast), open), known);
}
// The edge of a shadow is warm, because the sky's blue light gives way last (after Inigo Quilez).
vec3 shadeTint(float sun) {
  return pow(vec3(sun), vec3(1.0, 1.15, 1.35));
}
`;

let installed = false;
/**
 * Brings the shadows into the light of every lit material with fog. Materials can define SHADE_PHOTO (the ground's
 * photo already shows its shadows) or SHADE_LEAVES (soft, crowns let light through). Call after `installHaze` and
 * before any material is created.
 */
export function installShade(): void {
  lookAtSun();
  if (installed) return;
  installed = true;
  Object.assign(THREE.UniformsLib.fog, shadeUniforms);
  for (const shader of Object.values(THREE.ShaderLib)) if ('fogColor' in shader.uniforms) Object.assign(shader.uniforms, shadeUniforms);
  // three.js copies the uniforms for every material, textures too; these must stay the shared ones.
  const utils = THREE.UniformsUtils as unknown as { clone(src: Record<string, THREE.IUniform>): Record<string, THREE.IUniform> };
  const clone = utils.clone;
  utils.clone = (src) => {
    const own = Object.fromEntries(Object.entries(src).filter(([name]) => !(name in shadeUniforms)));
    const shared = Object.fromEntries(Object.entries(shadeUniforms).filter(([name]) => name in src));
    return { ...clone(own), ...shared };
  };

  const chunk = THREE.ShaderChunk as Record<string, string>;
  const patch = (name: string, from: string, to: string) => {
    if (!chunk[name].includes(from)) throw new Error(`Shader ${name} has changed; adapt installShade`);
    chunk[name] = chunk[name].replace(from, to);
  };
  patch('fog_pars_fragment', '#ifdef USE_FOG', `#ifdef USE_FOG\n${SHADE_GLSL}`);
  patch(
    'lights_fragment_begin',
    'vec3 geometryClearcoatNormal = vec3( 0.0 );',
    `vec3 geometryClearcoatNormal = vec3( 0.0 );
vec3 shadeSun = vec3( 1.0 );
float shadeSky = 1.0;
vec3 shadeBack = vec3( 0.0 );
#ifdef USE_FOG
{
	vec3 shadeN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
	#ifndef SHADE_PHOTO
		#ifdef SHADE_LEAVES
			vec2 shade = shadeAt( cameraPosition + vFogRay + vec3( 0.0, 2.5, 0.0 ), shadeN, 3.0 );
			shade = mix( vec2( 0.22, 0.3 ), vec2( 1.0 ), shade );
		#else
			vec2 shade = shadeAt( cameraPosition + vFogRay, shadeN, 2.4 );
		#endif
		shadeSun = shadeTint( shade.x );
		shadeSky = shade.y;
	#endif
	// In the dusk the eye sees less colour; fresh green would shine as if lit.
	if ( nightLight > 0.0 ) {
		#ifdef SHADE_LEAVES
			material.diffuseColor = mix( material.diffuseColor, vec3( 0.75, 0.95, 0.85 ) * dot( material.diffuseColor, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.72 );
		#else
			material.diffuseColor = mix( material.diffuseColor, vec3( dot( material.diffuseColor, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.25 );
		#endif
	}
	#ifndef SHADE_LEAVES
		// Wet ground, decks and roofs are darker and mirror the sky at a flat angle.
		float wet = shadeWet * smoothstep( 0.3, 0.9, shadeN.y ) * smoothstep( 0.3, 0.7, shadeSky );
		material.diffuseColor *= 1.0 - 0.3 * wet;
		#ifndef SHADE_PHOTO
			totalEmissiveRadiance += shadeWetSky * ( 0.55 * wet * pow( 1.0 - max( dot( normalize( - vFogRay ), shadeN ), 0.0 ), 5.0 ) );
		#endif
	#else
		material.diffuseColor *= 1.0 - 0.35 * shadeWet;
	#endif
	shadeBack = shadeBounce * max( 0.0, 0.25 - dot( shadeN, vec3( ${across.x.toFixed(5)}, 0.25, ${across.y.toFixed(5)} ) ) ) * shadeSky;
}
#endif`,
  );
  patch('lights_fragment_begin', 'getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= shadeSun;');
  patch('lights_fragment_begin', '#if NUM_LIGHT_PROBE_GRIDS > 0', 'irradiance = irradiance * shadeSky + shadeBack;\n\n\t#if NUM_LIGHT_PROBE_GRIDS > 0');
}

/** Light thrown back by the ground, for the sun's present colour. */
export function setBounce(strength: number): void {
  shadeUniforms.shadeBounce.value.setRGB(0.95, 0.86, 0.68).multiply(SUN_COLOR).multiplyScalar(strength);
}

/**
 * For every point of a height grid the height the sun reaches down to, because of the land further towards the sun.
 * The rows are worked through away from the sun, each from the one before.
 */
export function sunFloor(heights: Float32Array, width: number, height: number, cellSize: number): Float32Array {
  const out = new Float32Array(heights.length);
  const south = across.y > 0;
  // One row towards the sun: this many columns aside and this much higher.
  const aside = across.x / Math.abs(across.y);
  const drop = (cellSize / Math.abs(across.y)) * SUN_RISE;
  const cols = Math.floor(aside);
  const t = aside - cols;
  for (let k = 0; k < height; k++) {
    const r = south ? height - 1 - k : k;
    const before = (south ? r + 1 : r - 1) * width;
    for (let c = 0; c < width; c++) {
      if (k === 0) {
        out[r * width + c] = -1e4;
        continue;
      }
      const a = before + Math.min(width - 1, Math.max(0, c + cols));
      const b = before + Math.min(width - 1, Math.max(0, c + cols + 1));
      out[r * width + c] = Math.max(heights[a], out[a]) * (1 - t) + Math.max(heights[b], out[b]) * t - drop;
    }
  }
  return out;
}

/** Lets the mountains of the route throw their shadows. */
export function setLandShade(heights: Float32Array, width: number, height: number, cellSize: number, minX: number, minZ: number): void {
  const texture = new THREE.DataTexture(Uint16Array.from(sunFloor(heights, width, height, cellSize), (v) => THREE.DataUtils.toHalfFloat(Math.max(-1e4, v))), width, height, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  shadeUniforms.shadeLand.value = texture;
  shadeUniforms.shadeLandFrame.value.set(minX - cellSize / 2, minZ - cellSize / 2, 1 / (width * cellSize), 1 / (height * cellSize));
}

/** Lets everything in `group` throw shadows. */
export function castShade(group: THREE.Object3D): void {
  group.traverse((o) => {
    // Parts that only the main camera sees are too thin for the picture.
    if (o instanceof THREE.Mesh && o.layers.isEnabled(0) && !o.userData.noShade) o.layers.enable(SHADE_LAYER);
  });
}

const HEIGHT_VERTEX = /* glsl */ `
uniform float base;
varying float vHeight;
void main() {
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif
  p = modelMatrix * p;
  vHeight = p.y - base;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const QUAD_VERTEX = /* glsl */ `
varying vec2 at;
void main() {
  at = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** One doubling: what stands `reach` further towards the sun lifts the shadow by its height less the sun's rise. */
const SWEEP_FRAGMENT = /* glsl */ `
varying vec2 at;
uniform sampler2D source;
uniform vec2 toSun;
uniform float drop;
uniform float first;
void main() {
  float far = texture2D(source, at + toSun).r - drop;
  gl_FragColor = vec4(first > 0.5 ? far : max(texture2D(source, at).r, far), 0.0, 0.0, 1.0);
}`;

const SKY_FRAGMENT = /* glsl */ `
varying vec2 at;
uniform sampler2D heights;
uniform sampler2D shadows;
uniform float texel;
uniform float metres;
void main() {
  float here = texture2D(heights, at).r;
  float open = 0.0;
  float top = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = (float(i) + 0.5) * 0.7853982;
    vec2 dir = vec2(cos(a), sin(a));
    float steep = 0.0;
    float hides = here;
    float r = 1.6;
    for (int k = 0; k < 5; k++) {
      float h = texture2D(heights, at + dir * r * texel).r;
      float s = (h - here - 0.3) / (r * metres);
      if (s > steep) { steep = s; hides = h; }
      r *= 2.0;
    }
    open += 1.0 / (1.0 + steep * steep);
    top += hides;
  }
  gl_FragColor = vec4(texture2D(shadows, at).r, open / 8.0, here, top / 8.0);
}`;

/** A crown seen from above: a blunt cone over the instance's half width and height. */
function crownGeometry(): THREE.BufferGeometry {
  const p: number[] = [0, 0.92, 0];
  const index: number[] = [];
  const n = 6;
  for (const [r, y] of [[0.5, 0.82], [0.85, 0.45]]) for (let i = 0; i < n; i++) p.push(Math.cos((i / n) * 2 * Math.PI) * r, y, Math.sin((i / n) * 2 * Math.PI) * r);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    index.push(0, 1 + j, 1 + i, 1 + i, 1 + j, 1 + n + i, 1 + j, 1 + n + j, 1 + n + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(index);
  return g;
}

export interface Shade {
  /** Call once per frame before drawing. `growth` changes when trees have been loaded. */
  update(x: number, z: number, dirX: number, dirZ: number, growth: number): void;
  /** False where the device cannot draw the picture; everything is then lit as if in the open. */
  readonly supported: boolean;
}

/** Works out the shade of `scene`'s meshes on SHADE_LAYER and of the plants in `crowns` (position, half width, height). `hooks` are called around drawing the scene from above. */
export function buildShade(renderer: THREE.WebGLRenderer, scene: THREE.Scene, crowns: THREE.InstancedMesh, base: number, pixels: number, hooks?: { before(): void; after(): void }): Shade {
  const gl = renderer.getContext();
  const supported = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const width = pixels * TEXEL;
  shadeUniforms.shadeBase.value = base;
  shadeUniforms.shadeFrame.value.w = 0;
  if (!supported) return { supported, update() {} };

  const target = (format: THREE.PixelFormat, depthBuffer: boolean) =>
    new THREE.WebGLRenderTarget(pixels, pixels, { type: THREE.HalfFloatType, format, depthBuffer, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const heights = target(THREE.RedFormat, true);
  const sweeps = [target(THREE.RedFormat, false), target(THREE.RedFormat, false)];
  const results = [target(THREE.RGBAFormat, false), target(THREE.RGBAFormat, false)];

  const camera = new THREE.OrthographicCamera(-width / 2, width / 2, width / 2, -width / 2, 1, 4500);
  camera.up.set(0, 0, -1);
  camera.layers.set(SHADE_LAYER);
  const heightMaterial = new THREE.ShaderMaterial({ uniforms: { base: { value: base } }, vertexShader: HEIGHT_VERTEX, fragmentShader: 'varying float vHeight;\nvoid main() { gl_FragColor = vec4(vHeight, 0.0, 0.0, 1.0); }', side: THREE.DoubleSide });
  const crownScene = new THREE.Scene();
  const crownMesh = new THREE.InstancedMesh(crownGeometry(), heightMaterial, 0);
  crownMesh.instanceMatrix = crowns.instanceMatrix;
  crownMesh.frustumCulled = false;
  crownMesh.layers.set(SHADE_LAYER);
  crownScene.add(crownMesh);

  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.Camera();
  const sweepMaterial = new THREE.ShaderMaterial({ uniforms: { source: { value: null }, toSun: { value: new THREE.Vector2() }, drop: { value: 0 }, first: { value: 0 } }, vertexShader: QUAD_VERTEX, fragmentShader: SWEEP_FRAGMENT, depthTest: false, depthWrite: false });
  const skyMaterial = new THREE.ShaderMaterial({ uniforms: { heights: { value: heights.texture }, shadows: { value: null }, texel: { value: 1 / pixels }, metres: { value: TEXEL } }, vertexShader: QUAD_VERTEX, fragmentShader: SKY_FRAGMENT, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2), sweepMaterial);
  quad.frustumCulled = false;
  quadScene.add(quad);

  const drawQuad = (material: THREE.Material, to: THREE.WebGLRenderTarget) => {
    quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(quadScene, quadCamera);
  };
  const drawHeights = () => {
    crownMesh.count = crowns.count;
    const { background, overrideMaterial } = scene;
    scene.background = null;
    scene.overrideMaterial = heightMaterial;
    renderer.setRenderTarget(heights);
    renderer.clear();
    hooks?.before();
    renderer.render(scene, camera);
    hooks?.after();
    renderer.render(crownScene, camera);
    scene.background = background;
    scene.overrideMaterial = overrideMaterial;
  };
  let latest = 0;
  const sweep = (i: number) => {
    // The first look starts one texel away, so nothing shades itself.
    const reach = i === 0 ? 1 : 2 ** (i - 1);
    const u = sweepMaterial.uniforms;
    u.source.value = i === 0 ? heights.texture : sweeps[latest].texture;
    u.toSun.value.set(across.x, -across.y).multiplyScalar(reach / pixels);
    u.drop.value = reach * TEXEL * SUN_RISE;
    u.first.value = i === 0 ? 1 : 0;
    latest = 1 - latest;
    drawQuad(sweepMaterial, sweeps[latest]);
  };

  let shown = 0;
  let doneX = Infinity;
  let doneZ = Infinity;
  let doneGrowth = -1;
  let centreX = 0;
  let centreZ = 0;
  let stage = -1;
  const stages: Array<() => void> = [
    drawHeights,
    ...Array.from({ length: Math.ceil((SWEEPS + 1) / 3) }, (_, i) => () => {
      for (let k = i * 3; k < Math.min(SWEEPS + 1, i * 3 + 3); k++) sweep(k);
    }),
    ...Array.from({ length: STRIPS }, (_, i) => () => {
      const to = results[1 - shown];
      skyMaterial.uniforms.shadows.value = sweeps[latest].texture;
      to.scissorTest = true;
      to.scissor.set(0, Math.floor((i * pixels) / STRIPS), pixels, Math.ceil(pixels / STRIPS));
      drawQuad(skyMaterial, to);
    }),
    () => {
      shown = 1 - shown;
      shadeUniforms.shadeMap.value = results[shown].texture;
      shadeUniforms.shadeFrame.value.set(centreX - width / 2, centreZ + width / 2, 1 / width, 1);
    },
  ];

  return {
    supported,
    update(x, z, dirX, dirZ, growth) {
      if (stage < 0) {
        const moved = Math.hypot(x - doneX, z - doneZ) > STEP;
        if (!moved && growth === doneGrowth) return;
        doneX = x;
        doneZ = z;
        doneGrowth = growth;
        // On whole texels, so shadows stay where they are from one picture to the next.
        centreX = Math.round((x + dirX * AHEAD * width * 0.5) / TEXEL) * TEXEL;
        centreZ = Math.round((z + dirZ * AHEAD * width * 0.5) / TEXEL) * TEXEL;
        camera.position.set(centreX, base + 2500, centreZ);
        camera.lookAt(centreX, base, centreZ);
        camera.updateMatrixWorld();
        stage = 0;
      }
      const before = renderer.getRenderTarget();
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      // The first picture is made at once, later ones a stage per frame.
      const first = shadeUniforms.shadeFrame.value.w === 0;
      do stages[stage++]();
      while (first && stage < stages.length);
      if (stage >= stages.length) stage = -1;
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(before);
    },
  };
}
