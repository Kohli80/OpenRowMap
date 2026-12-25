import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { RIPPLE_COUNT, type RippleSource } from './ripples';
import { HORIZON_COLOR, SUN_COLOR, SUN_DIRECTION, ZENITH_COLOR } from './atmosphere';
import { SHIP_COUNT, type ShipPose } from './traffic';

/** River colour seen straight down: dark green-brown, like the Danube (linear RGB). */
const RIVER_COLOR = new THREE.Color(0x2b3f38);
/** Shallow water near the banks: lighter and murkier (G6). */
const SHALLOW_COLOR = new THREE.Color(0x56604a);
/** Metres from the shore over which the water turns shallow; waves calm within SHORE_CALM. */
export const SHORE_TINT = 25;
export const SHORE_CALM = 10;
/** Shore distances are only needed up to here; further vertices get this value. */
export const SHORE_MAX = 60;
/** Reflection target size relative to the drawing buffer (design R7). */
const REFLECTION_SCALE = 0.5;
/** Cells of the wave noise before it repeats, a power of two; ripples of 1.8 m then repeat after 465 m. */
const NOISE_SIZE = 256;

export interface Water {
  mesh: THREE.Mesh;
  /** Advance the waves; with reflection on, render the mirrored scene first. */
  update(
    time: number,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    waterLevel: number,
    hooks?: { before?: () => void; after?: () => void },
  ): void;
  setReflection(on: boolean): void;
  /** Boat position, unit direction of travel and speed through the water in m/s, for the wake. */
  setBoat(x: number, z: number, dirX: number, dirZ: number, speed: number): void;
  /** Oar sweep in radians (0 = square to the boat), for the shadow of the oars. */
  setOars(sweep: number): void;
  /** Ships under way, at most SHIP_COUNT, for their wakes. */
  setShips(ships: readonly ShipPose[]): void;
  /** How far the water has flowed so far (metres on the local plane), for waves and noise (R12). */
  setFlowOffset(x: number, z: number): void;
  /** The live splash and puddle sources, at most RIPPLE_COUNT, at world time `time`. */
  setRipples(sources: readonly RippleSource[], time: number): void;
  /** Render passes the water adds per frame (0 or 1), for the debug overlay. */
  readonly extraPasses: number;
}

const vertexShader = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform mat4 textureMatrix;
  attribute float shore;
  varying vec3 vWorld;
  varying vec4 vReflectCoord;
  varying float vShore;
  void main() {
    vShore = shore;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vReflectCoord = textureMatrix * world;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const fragmentShader = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform float time;
  uniform vec3 riverColor;
  uniform vec3 shallowColor;
  uniform vec3 horizon;
  uniform vec3 zenith;
  uniform vec3 sunColor;
  uniform vec3 sunDirection;
  uniform sampler2D reflection;
  uniform sampler2D cornerNoise;
  uniform float useReflection;
  uniform vec4 boat;        // x, z, direction of travel x, z
  uniform float boatSpeed;  // m/s
  uniform float wakeWaveSpeed; // boatSpeed averaged over some strokes, for the length of the wake waves
  uniform vec2 flowOffset;  // how far the water has flowed, metres
  uniform vec4 ripples[RIPPLES];      // centre x, z, age, strength
  uniform vec4 rippleShapes[RIPPLES]; // shaft x, z, seed, 1 for a puddle (finish) or 0 for a splash (catch)
  uniform int rippleCount;
  uniform vec4 ships[SHIPS];      // x, z, direction of travel x, z
  uniform vec4 shipShapes[SHIPS]; // length, beam, speed in m/s, unused
  uniform int shipCount;
  uniform float oarSweep;
  varying vec3 vWorld;
  varying vec4 vReflectCoord;
  varying float vShore;

  // One travelling wave: adds its slope to g. dir is a unit vector, len the wavelength in metres.
  void wave(inout vec2 g, vec2 p, vec2 dir, float len, float steep, float fade) {
    float k = 6.2831853 / len;
    float w = sqrt(9.81 * k); // deep-water dispersion
    g += dir * (steep * fade * cos(dot(dir, p) * k - w * time));
  }

  // Value noise with analytic derivatives (after Inigo Quilez); returns (value, d/dx, d/dy).
  // The random corner values come from a texture (cornerNoiseTexture), all four of a cell in one texel. Exact
  // cell numbers matter: a float hash gives neighbouring cells slightly different values for their shared
  // corner kilometres from the origin, which shows as straight creases in the water.
  vec3 noised(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    // Fifth order, so the slope has no kink at the cell borders.
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
    vec4 corners = texelFetch(cornerNoise, ivec2(i) & (NOISE_SIZE - 1), 0);
    float a = corners.x;
    float b = corners.y;
    float c = corners.z;
    float d = corners.w;
    return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
                du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
  }

  // Ship waves of a point moving along dir (after the Kelvin wake), as slope: u metres behind it, v to
  // the side. Only the two parts that stand out are drawn: along the arms of the wedge the waves of its
  // edge, running 35 degrees off the course, as short staggered crests; between the arms weak
  // transverse waves. Their length grows with the square of the speed, as for free waves, but is
  // 1/9 of it: the thin bow mostly raises short waves, and only those show several crests in view.
  vec2 kelvin(float u, float v, vec2 dir, vec2 perp) {
    if (u < 0.1) return vec2(0.0);
    float side = v < 0.0 ? -1.0 : 1.0;
    float k0 = 9.0 * 9.81 / clamp(wakeWaveSpeed * wakeWaveSpeed, 6.0, 36.0);
    float av = abs(v);
    float decay = exp(-u / 22.0) * smoothstep(0.1, 1.2, u);
    // Distance inside the arm; crests are longer and flatter further back.
    float s = 0.31 * u - av;
    float w = s > 0.0 ? 0.3 + 0.1 * u : 0.12 + 0.03 * u;
    float arm = exp(-s * s / (w * w));
    // Crests bend towards the course on the inner side.
    float phase = 1.5 * k0 * (0.8165 * u + 0.5774 * av - 0.2 * s * s / w);
    vec2 slope = (side * perp * 0.5774 - dir * 0.8165) * (0.5 * arm * cos(phase) / sqrt(1.0 + 0.12 * u));
    float inside = smoothstep(-0.2, 0.5, s) * 0.05;
    slope -= dir * (inside * cos(0.35 * k0 * (u + 0.5 * v * v / u)));
    return slope * decay;
  }

  float segmentDistance(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    return length(p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0));
  }

  // Shadow of the boat on the water, 0 to 1; b is across and along the boat, sun the shift per metre of height.
  float boatShadow(vec2 b, vec2 sun) {
    float hull = 1.0 - smoothstep(0.75, 1.5, length((b - sun * 0.1) / vec2(0.3, 4.0)));
    float rower = 1.0 - smoothstep(0.12, 0.36, segmentDistance(b, vec2(0.0, 0.2) + sun * 0.3, vec2(0.0, 0.2) + sun * 1.15));
    vec2 side = vec2(abs(b.x - sun.x * 0.35), b.y - sun.y * 0.35);
    vec2 blade = vec2(0.8 + 1.85 * cos(oarSweep), -1.85 * sin(oarSweep));
    float oar = 1.0 - smoothstep(0.03, 0.11, segmentDistance(side, vec2(0.3, 0.0), blade));
    oar = max(oar, 1.0 - smoothstep(0.08, 0.2, segmentDistance(side, blade * 0.93, blade * 1.06)));
    return max(max(hull, rower), oar * 0.7);
  }

  void main() {
    vec3 toEye = cameraPosition - vWorld;
    float dist = length(toEye);
    vec3 V = toEye / dist;
    vec2 p = vWorld.xz;
    // Waves and ripples are carried by the current (R12).
    vec2 q = p - flowOffset;

    // Patches of rougher and calmer water, drifting slowly.
    float patchy = 0.55 + 0.9 * noised(q * 0.012).x;

    // Short waves fade out with distance, where they would only shimmer.
    vec2 g = vec2(0.0);
    vec3 waveFade = clamp(1.0 - dist / vec3(1200.0, 700.0, 400.0), 0.0, 1.0);
    wave(g, q, vec2(0.96, 0.28), 11.0, 0.018, 1.0);
    wave(g, q, vec2(-0.55, 0.83), 6.7, 0.016, waveFade.x);
    wave(g, q, vec2(0.62, -0.78), 3.9, 0.018, waveFade.y);
    wave(g, q, vec2(-0.93, -0.37), 2.3, 0.02, waveFade.z);
    g *= patchy;
    // Irregular ripples: two octaves of scrolling noise.
    float near1 = clamp(1.0 - dist / 300.0, 0.0, 1.0);
    float near2 = clamp(1.0 - dist / 120.0, 0.0, 1.0);
    // The noise also evolves slowly in place (a second, drifting layer), so it does not look frozen.
    if (near1 > 0.0) g += noised(q * 0.55 + vec2(time * 0.05, -time * 0.04)).yz * 0.045 * near1 * patchy;
    if (near2 > 0.0) g += noised(q * 1.7 - vec2(time * 0.08, time * 0.06)).yz * 0.03 * near2 * patchy;
    // Calmer water near the banks (G6).
    float calm = mix(0.4, 1.0, smoothstep(0.0, SHORE_CALM, vShore));
    g *= calm;
    // The faded waves are still there, only too small to draw: their slope variance per axis goes into the
    // Fresnel term below. A sine wave has steepness^2 / 4, the noise 0.17 x factor^2.
    float hidden = dot(1.0 - waveFade * waveFade, vec3(6.4e-5, 8.1e-5, 1.0e-4))
      + (1.0 - near1 * near1) * 3.5e-4 + (1.0 - near2 * near2) * 1.6e-4;
    float roughness = sqrt(hidden) * patchy * calm;

    // Boat wake and oar ripples (design R11), only near the boat.
    float foam = 0.0;
    vec2 rel = p - boat.xy;
    float boatDist2 = dot(rel, rel);
    if (boatDist2 < 80.0 * 80.0) {
      vec2 dir = boat.zw;
      vec2 perp = vec2(-dir.y, dir.x);
      float u = 3.75 - dot(rel, dir); // metres behind the bow
      float across = dot(rel, perp);
      float speedF = clamp(boatSpeed / 4.5, 0.0, 1.0);
      if (u > 0.0 && speedF > 0.0) {
        // Irregular water breaks the pattern up a little.
        float ragged = 0.55 + 0.9 * noised(q * 0.9 + 3.0).x;
        g += (kelvin(u, across, dir, perp) + 0.6 * kelvin(u - 7.6, across, dir, perp)) * (speedF * ragged);
        // Disturbed water behind the stern: a narrow band of small eddies with broken foam.
        float us = u - 7.8;
        if (us > -0.5 && us < 45.0 && abs(across) < 3.0) {
          float w = 0.05 + 0.035 * max(us, 0.0);
          float band = exp(-across * across / w) * exp(-max(us, 0.0) / 16.0) * smoothstep(-0.5, 0.3, us) * speedF;
          vec3 eddy = 0.5 * noised(q * 5.0 + 7.0) + 0.5 * noised(q * 14.0);
          g += eddy.yz * 0.1 * band;
          foam += 0.3 * band * smoothstep(0.45, 0.85, eddy.x) * exp(-max(us, 0.0) / 6.0);
        }
      }
      // Splashes where the blades entered and puddles where they left the water (R12).
      for (int i = 0; i < RIPPLES; i++) {
        if (i >= rippleCount || boatDist2 > 35.0 * 35.0) break;
        vec4 rp = ripples[i];
        vec4 sh = rippleShapes[i];
        float age = rp.z;
        float strength = rp.w;
        float puddle = sh.w;
        vec2 d = p - rp.xy;
        float reach = 1.5 + age;
        if (dot(d, d) > reach * reach) continue;
        // Uneven water bends the rings and makes them stronger in some directions.
        vec3 uneven = noised(d * 1.3 + sh.z * 40.0);
        d += uneven.yz * (0.06 + 0.04 * age);
        // Rings spread from the line the blade lay along (a point for a splash).
        float halfLen = 0.25 * puddle;
        vec2 dl = d - sh.xy * clamp(dot(d, sh.xy), -halfLen, halfLen);
        float r = max(length(dl), 0.03);
        // Waves from a short push on deep water (Cauchy-Poisson): long ones run ahead, short ones
        // follow, so the group widens and gains rings. k is the local wave number at this place.
        float phase = 9.81 * age * age / (4.0 * r);
        float band = log(phase / r / 11.0 + 1e-6) / 0.75;
        float fade = exp(-age * 0.5) * (1.0 - smoothstep(mix(1.8, 4.0, puddle), mix(3.0, 6.0, puddle), age));
        g -= dl / r * (strength * 0.85 * exp(-band * band) * fade * (0.35 + 1.3 * uneven.x) * sin(phase) / sqrt(1.0 + r));
        float core = exp(-r * r / (0.12 + 0.07 * age));
        if (core > 0.01) {
          // Churned water, with bubbles in broken patches instead of a white blob.
          vec3 churn = 0.5 * noised(d * 7.0 + sh.z * 90.0) + 0.5 * noised(d * 19.0 + sh.z * 50.0);
          g += churn.yz * (0.12 * strength * core * exp(-age * 0.6));
          foam += strength * 0.55 * core * smoothstep(0.42, 0.85, churn.x) * exp(-age * mix(2.5, 0.9, puddle));
        }
        if (puddle > 0.5 && r < 1.6) {
          // Two whirls turning against each other at the blade ends: a smooth hollow with a spiral in it.
          float sig = 0.17 + 0.05 * age;
          float s = strength * exp(-age / 2.2);
          for (int k = -1; k <= 1; k += 2) {
            float turn = float(k);
            vec2 dv = d - sh.xy * (0.25 + 0.03 * age) * turn;
            float rv = length(dv) / sig;
            float e = exp(-rv * rv);
            float spiral = sin(atan(dv.y, dv.x) * turn + rv * 4.0 - age * 3.0);
            g += dv / sig * e * s * (0.55 + 0.45 * spiral);
          }
        }
      }
    }

    // Wakes of ships: long crests along the arms of the wedge, churned water behind the stern.
    for (int i = 0; i < SHIPS; i++) {
      if (i >= shipCount) break;
      vec2 sr = p - ships[i].xy;
      vec4 shape = shipShapes[i];
      if (dot(sr, sr) > 200.0 * 200.0) continue;
      vec2 dir = ships[i].zw;
      vec2 perp = vec2(-dir.y, dir.x);
      float u = 0.5 * shape.x - dot(sr, dir); // metres behind the bow
      float v = dot(sr, perp);
      float av = abs(v);
      float power = clamp(shape.z / 5.0, 0.0, 1.0) * clamp(shape.y / 8.0, 0.3, 1.0);
      if (u > 0.0) {
        float k = 6.2831853 / clamp(0.4 * shape.z * shape.z, 3.0, 12.0);
        float s = 0.32 * u + 0.35 * shape.y - av;
        float w = 1.2 + 0.07 * u;
        float arm = exp(-s * s / (w * w)) * exp(-u / 90.0) * smoothstep(0.0, 6.0, u);
        vec2 out2 = (v < 0.0 ? -perp : perp) * 0.5774 - dir * 0.8165;
        g += out2 * (0.2 * power * arm * cos(k * (0.8165 * u + 0.5774 * av)));
        float us = u - shape.x;
        float bandW = 0.4 * shape.y + 0.05 * max(us, 0.0);
        float churned = us > -1.0 ? exp(-v * v / (bandW * bandW)) * exp(-max(us, 0.0) / 45.0) * power : 0.0;
        // Foam along the bow and the hull.
        float edge = exp(-pow((av - 0.5 * shape.y - 0.3) / 0.5, 2.0)) * exp(-u / (0.25 * shape.x)) * power;
        if (churned + edge > 0.01) {
          vec3 eddy = 0.5 * noised(q * 1.6) + 0.5 * noised(q * 4.7);
          g += eddy.yz * 0.12 * churned;
          foam += (0.55 * churned * exp(-max(us, 0.0) / 18.0) + 0.5 * edge) * smoothstep(0.35, 0.7, eddy.x);
        }
      }
    }

    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));

    float cosTheta = max(dot(N, V), 0.0);
    // Mean Fresnel reflectance of rough water (Bruneton, Neyret, Holzschuch 2010, eq. 26); Schlick's formula
    // where all waves are drawn. Without it, distant water mirrors like glass.
    // The roughness stays below 0.04, where two terms of the series of exp() are enough.
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0 - (13.45 - 18.1 * roughness) * roughness) / (1.0 + 22.7 * roughness * sqrt(roughness));
    vec3 R = reflect(-V, N);

    vec3 skyColor = mix(horizon, zenith, pow(max(R.y, 0.0), 0.55));
    vec3 reflected = skyColor;
    if (useReflection > 0.5) {
      vec2 uv = vReflectCoord.xy / vReflectCoord.w + N.xz * 0.03;
      // Rough water smears the picture along the line of sight, the more the further away it is.
      float far = smoothstep(15.0, 350.0, dist);
      vec2 smear = vec2(0.0, mix(0.001, 0.005, far));
      float soft = mix(-0.3, 1.0, far);
      reflected = 0.5 * (texture2D(reflection, uv + smear, soft).rgb + texture2D(reflection, uv - smear, soft).rgb);
      // The picture is made for flat water. A wave tilted away mirrors the bright horizon, one tilted
      // towards the viewer the darker sky above: add that difference.
      vec3 flatSky = mix(horizon, zenith, pow(max(V.y, 0.0), 0.55));
      // Mostly as brightness: with a warm horizon the plain difference would streak dark reflections yellow.
      vec3 change = skyColor - flatSky;
      change = mix(vec3(dot(change, vec3(0.2126, 0.7152, 0.0722))) * horizon * 1.3, change, 0.25);
      reflected = max(reflected + change * 0.7, 0.0);
    }

    // Shallow, murky water near the banks, reflecting a little less (G6).
    float shallow = 1.0 - smoothstep(0.0, SHORE_TINT, vShore);
    vec3 body = mix(riverColor, shallowColor, shallow * 0.7);
    vec3 color = mix(body, reflected, fresnel * (1.0 - 0.25 * shallow));
    float glint = pow(max(dot(R, sunDirection), 0.0), 400.0);
    color += sunColor * glint * 2.5;
    color = mix(color, vec3(0.78, 0.82, 0.82), clamp(foam, 0.0, 0.45));
    if (boatDist2 < 49.0) {
      vec2 perp = vec2(-boat.w, boat.z);
      vec2 shift = -sunDirection.xz / sunDirection.y;
      // Waves bend the outline a little.
      vec2 b = vec2(dot(rel, perp), dot(rel, boat.zw)) + g * 0.35;
      color *= 1.0 - 0.5 * boatShadow(b, vec2(dot(shift, perp), dot(shift, boat.zw)));
    }

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/**
 * One random value per cell corner, repeating every NOISE_SIZE cells. A texel holds the values of all four
 * corners of its cell: (x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1).
 */
function cornerNoiseTexture(): THREE.DataTexture {
  const n = NOISE_SIZE;
  const values = new Uint8Array(n * n);
  let s = 2024;
  for (let i = 0; i < values.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    values[i] = s >>> 24;
  }
  const at = (x: number, y: number) => values[(y % n) * n + (x % n)];
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      data.set([at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)], (y * n + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** River surface with a wave shader (design R7) on the route's triangulated water polygons. */
export function buildWater(route: LoadedRoute, reflectionOn: boolean): Water {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(route.water.positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(route.water.indices, 1));
  geometry.setAttribute('shore', new THREE.BufferAttribute(shoreDistance(route.water.positions, route.water.indices), 1));
  geometry.computeBoundingSphere();

  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    resolveDepthBuffer: false,
    samples: 4, // thin cables and roof edges would fall apart into dots
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  target.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const textureMatrix = new THREE.Matrix4();

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        time: { value: 0 },
        riverColor: { value: route.meta.waterColors ? new THREE.Color(route.meta.waterColors[0]) : RIVER_COLOR },
        shallowColor: { value: route.meta.waterColors ? new THREE.Color(route.meta.waterColors[1]) : SHALLOW_COLOR },
        horizon: { value: HORIZON_COLOR },
        zenith: { value: ZENITH_COLOR },
        sunColor: { value: SUN_COLOR },
        sunDirection: { value: SUN_DIRECTION },
        reflection: { value: null },
        cornerNoise: { value: null },
        useReflection: { value: 0 },
        textureMatrix: { value: textureMatrix },
        boat: { value: new THREE.Vector4(0, 0, 0, 1) },
        boatSpeed: { value: 0 },
        wakeWaveSpeed: { value: 4.5 },
        flowOffset: { value: new THREE.Vector2() },
        ripples: { value: [] },
        rippleShapes: { value: [] },
        rippleCount: { value: 0 },
        ships: { value: [] },
        shipShapes: { value: [] },
        shipCount: { value: 0 },
        oarSweep: { value: 0 },
      },
    ]),
    defines: { NOISE_SIZE, RIPPLES: RIPPLE_COUNT, SHIPS: SHIP_COUNT, SHORE_TINT: SHORE_TINT.toFixed(1), SHORE_CALM: SHORE_CALM.toFixed(1) },
    vertexShader,
    fragmentShader,
    fog: true,
    // Keep the water in front of riverbed terrain that sits close to the surface near banks.
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  // UniformsUtils.merge clones values; point the shader at the live objects.
  material.uniforms.horizon.value = HORIZON_COLOR;
  material.uniforms.zenith.value = ZENITH_COLOR;
  material.uniforms.sunColor.value = SUN_COLOR;
  const ships = Array.from({ length: SHIP_COUNT }, () => new THREE.Vector4());
  const shipShapes = Array.from({ length: SHIP_COUNT }, () => new THREE.Vector4());
  material.uniforms.ships.value = ships;
  material.uniforms.shipShapes.value = shipShapes;
  material.uniforms.reflection.value = target.texture;
  material.uniforms.cornerNoise.value = cornerNoiseTexture();
  material.uniforms.textureMatrix.value = textureMatrix;
  // Live splash and puddle sources, packed at the front of the uniform arrays.
  const ripples = Array.from({ length: RIPPLE_COUNT }, () => new THREE.Vector4());
  const shapes = Array.from({ length: RIPPLE_COUNT }, () => new THREE.Vector4());
  material.uniforms.ripples.value = ripples;
  material.uniforms.rippleShapes.value = shapes;
  material.uniforms.flowOffset.value = new THREE.Vector2();

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'water';
  mesh.matrixAutoUpdate = false;

  const mirror = new Mirror();
  let reflection = reflectionOn;
  let lastTime = 0;
  const size = new THREE.Vector2();

  return {
    mesh,
    get extraPasses() {
      return reflection ? 1 : 0;
    },
    setBoat(x, z, dirX, dirZ, speed) {
      material.uniforms.boat.value.set(x, z, dirX, dirZ);
      material.uniforms.boatSpeed.value = speed;
    },
    setOars(sweep) {
      material.uniforms.oarSweep.value = sweep;
    },
    setShips(list) {
      const n = Math.min(list.length, SHIP_COUNT);
      for (let i = 0; i < n; i++) {
        const s = list[i];
        ships[i].set(s.x, s.z, s.dirX, s.dirZ);
        shipShapes[i].set(s.length, s.beam, s.speed, 0);
      }
      material.uniforms.shipCount.value = n;
    },
    setFlowOffset(x, z) {
      material.uniforms.flowOffset.value.set(x, z);
    },
    setRipples(sources, time) {
      const n = Math.min(sources.length, RIPPLE_COUNT);
      for (let i = 0; i < n; i++) {
        const s = sources[i];
        ripples[i].set(s.x, s.z, time - s.start, s.strength);
        shapes[i].set(s.shaftX, s.shaftZ, s.seed, s.kind === 'finish' ? 1 : 0);
      }
      material.uniforms.rippleCount.value = n;
    },
    setReflection(on) {
      reflection = on;
      if (!on) target.setSize(1, 1);
    },
    update(time, renderer, scene, camera, waterLevel, hooks) {
      material.uniforms.time.value = time;
      // Follow the speed slowly: otherwise the crests far behind the boat would slide with every stroke.
      const dt = Math.min(0.1, Math.max(0, time - lastTime));
      lastTime = time;
      const u = material.uniforms;
      if (u.boatSpeed.value > 1) u.wakeWaveSpeed.value += (u.boatSpeed.value - u.wakeWaveSpeed.value) * (1 - Math.exp(-dt / 8));

      material.uniforms.useReflection.value = reflection ? 1 : 0;
      if (!reflection) return;

      renderer.getDrawingBufferSize(size);
      const w = Math.max(1, Math.round(size.x * REFLECTION_SCALE));
      const h = Math.max(1, Math.round(size.y * REFLECTION_SCALE));
      if (target.width !== w || target.height !== h) target.setSize(w, h);

      if (!mirror.setup(camera, waterLevel, textureMatrix)) return;
      mesh.visible = false;
      hooks?.before?.();
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, mirror.camera);
      renderer.setRenderTarget(previous);
      hooks?.after?.();
      mesh.visible = true;
    },
  };
}

/**
 * Camera mirrored at a horizontal water plane, with an oblique near plane so nothing
 * below the water is drawn (after three.js examples/jsm/objects/Reflector.js).
 */
class Mirror {
  readonly camera = new THREE.PerspectiveCamera();
  private readonly normal = new THREE.Vector3(0, 1, 0);
  private readonly planePoint = new THREE.Vector3();
  private readonly cameraPos = new THREE.Vector3();
  private readonly rotation = new THREE.Matrix4();
  private readonly lookAt = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly view = new THREE.Vector3();
  private readonly plane = new THREE.Plane();
  private readonly clipPlane = new THREE.Vector4();
  private readonly q = new THREE.Vector4();

  setup(camera: THREE.PerspectiveCamera, level: number, textureMatrix: THREE.Matrix4): boolean {
    this.cameraPos.setFromMatrixPosition(camera.matrixWorld);
    this.planePoint.set(this.cameraPos.x, level, this.cameraPos.z);
    this.view.subVectors(this.planePoint, this.cameraPos);
    if (this.view.dot(this.normal) > 0) return false; // camera below the water
    this.view.reflect(this.normal).negate().add(this.planePoint);

    this.rotation.extractRotation(camera.matrixWorld);
    this.lookAt.set(0, 0, -1).applyMatrix4(this.rotation).add(this.cameraPos);
    this.target.subVectors(this.planePoint, this.lookAt).reflect(this.normal).negate().add(this.planePoint);

    const mc = this.camera;
    mc.position.copy(this.view);
    mc.up.set(0, 1, 0).applyMatrix4(this.rotation).reflect(this.normal);
    mc.lookAt(this.target);
    mc.far = camera.far;
    mc.updateMatrixWorld();
    mc.projectionMatrix.copy(camera.projectionMatrix);

    textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    textureMatrix.multiply(mc.projectionMatrix).multiply(mc.matrixWorldInverse);

    // Oblique near plane at the water surface.
    this.plane.setFromNormalAndCoplanarPoint(this.normal, this.planePoint).applyMatrix4(mc.matrixWorldInverse);
    this.clipPlane.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const e = mc.projectionMatrix.elements;
    this.q.set((Math.sign(this.clipPlane.x) + e[8]) / e[0], (Math.sign(this.clipPlane.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    this.clipPlane.multiplyScalar(2 / this.clipPlane.dot(this.q));
    e[2] = this.clipPlane.x;
    e[6] = this.clipPlane.y;
    e[10] = this.clipPlane.z + 1 - 0.003;
    e[14] = this.clipPlane.w;
    mc.projectionMatrixInverse.copy(mc.projectionMatrix).invert();
    return true;
  }
}

/** Boundary edges of the water mesh (used by one triangle only) as vertex triples: a, b, the triangle's third vertex. */
export function shoreEdges(positions: ArrayLike<number>, indices: ArrayLike<number>): number[] {
  const count = positions.length / 3;
  const inner = new Map<number, number>(); // edge -> third vertex, or -1 once a second triangle uses it
  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = indices[t + k];
      const b = indices[t + ((k + 1) % 3)];
      const key = Math.min(a, b) * count + Math.max(a, b);
      inner.set(key, inner.has(key) ? -1 : indices[t + ((k + 2) % 3)]);
    }
  }
  const out: number[] = [];
  for (const [key, c] of inner) if (c >= 0) out.push(Math.floor(key / count), key % count, c);
  return out;
}

/**
 * Distance of each water vertex to the shore: the nearest boundary edge of the mesh (an edge used by
 * one triangle only), up to SHORE_MAX metres (G6). Positions are x, y, z triples.
 */
export function shoreDistance(positions: ArrayLike<number>, indices: ArrayLike<number>): Float32Array {
  const count = positions.length / 3;
  // Boundary edges in buckets of B metres, by their bounding box.
  const B = 30;
  const buckets = new Map<string, number[]>();
  const edges = shoreEdges(positions, indices);
  for (let e = 0; e < edges.length; e += 3) {
    const a = edges[e];
    const b = edges[e + 1];
    const x0 = Math.floor(Math.min(positions[a * 3], positions[b * 3]) / B);
    const x1 = Math.floor(Math.max(positions[a * 3], positions[b * 3]) / B);
    const z0 = Math.floor(Math.min(positions[a * 3 + 2], positions[b * 3 + 2]) / B);
    const z1 = Math.floor(Math.max(positions[a * 3 + 2], positions[b * 3 + 2]) / B);
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const k = `${x},${z}`;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k)!.push(e);
      }
    }
  }
  const reach = Math.ceil(SHORE_MAX / B);
  const out = new Float32Array(count);
  for (let v = 0; v < count; v++) {
    const px = positions[v * 3];
    const pz = positions[v * 3 + 2];
    const bx = Math.floor(px / B);
    const bz = Math.floor(pz / B);
    let best = SHORE_MAX;
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        for (const e of buckets.get(`${bx + dx},${bz + dz}`) ?? []) {
          const a = edges[e];
          const b = edges[e + 1];
          const ax = positions[a * 3];
          const az = positions[a * 3 + 2];
          const ex = positions[b * 3] - ax;
          const ez = positions[b * 3 + 2] - az;
          const len2 = ex * ex + ez * ez || 1;
          const s = Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / len2));
          best = Math.min(best, Math.hypot(px - ax - s * ex, pz - az - s * ez));
        }
      }
    }
    out[v] = best;
  }
  return out;
}
