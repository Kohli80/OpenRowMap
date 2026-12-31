import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { RIPPLE_COUNT, RIPPLE_LIFE, SPLASH_LIFE, type RippleSource } from './ripples';
import { HORIZON_COLOR, SUN_COLOR, SUN_DIRECTION, ZENITH_COLOR } from './atmosphere';
import { shadeUniforms } from './shade';
import type { ReflectionSettings } from './quality';
import { SHIP_COUNT, type ShipPose } from './traffic';
import { foamTexture } from './foamTexture';
import { HULLS, RING_RADIUS, RING_TABLE, RING_TIME, SCULL_SLOWEST, SCULL_SPEEDS, SHIP_TABLES, SPEED_STEP, TABLE_COUNT, TABLE_HEIGHT, TABLE_WIDTH, WAKE_SPREAD, type WaveTables } from './waveTables';

/** River colour seen straight down: dark green-brown, like the Danube (linear RGB). */
const RIVER_COLOR = new THREE.Color(0x2b3f38);
/** Shallow water near the banks: lighter and murkier (G6). */
const SHALLOW_COLOR = new THREE.Color(0x56604a);
/** Metres from the shore over which the water turns shallow; waves calm within SHORE_CALM. */
export const SHORE_TINT = 25;
export const SHORE_CALM = 10;
/** Shore distances are only needed up to here; further vertices get this value. */
export const SHORE_MAX = 60;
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
  setReflection(settings: ReflectionSettings | null): void;
  /** Boat position, unit direction of travel and speed through the water in m/s, for the wake. */
  /** `sway`: metres that the boat is ahead of its mean place within the stroke; its waves run on evenly. */
  setBoat(x: number, z: number, dirX: number, dirZ: number, speed: number, sway: number): void;
  /** Oar sweep in radians (0 = square to the boat), for the shadow of the oars. */
  setOars(sweep: number): void;
  /** The blades while they pull through the water: x, z of both, and how hard (0 = out of the water). */
  setBlades(left: readonly [number, number], right: readonly [number, number], pull: number): void;
  /** Ships under way, at most SHIP_COUNT, for their wakes. */
  setShips(ships: readonly ShipPose[]): void;
  /** How far the water has flowed so far (metres on the local plane), for waves and noise (R12). */
  setFlowOffset(x: number, z: number): void;
  /** The live splash and puddle sources, at most RIPPLE_COUNT, at world time `time`. */
  setRipples(sources: readonly RippleSource[], time: number): void;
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
  uniform mat4 textureMatrix;
  uniform sampler2D cornerNoise;
  uniform float useReflection;
  uniform vec4 boat;        // x, z, direction of travel x, z
  uniform float boatSpeed;  // m/s
  uniform float boatSway;   // metres ahead of its mean place within the stroke
  uniform float wakeWaveSpeed; // boatSpeed averaged over some strokes, for the length of the wake waves
  uniform vec2 flowOffset;  // how far the water has flowed, metres
  uniform float boatTrail; // how much foam the boat still draws along, 0 to 1; fades slowly when it stops
  uniform vec4 ripples[RIPPLES];      // centre x, z, age, strength
  uniform vec4 rippleShapes[RIPPLES]; // shaft x, z, seed, 0 for a splash (catch), 1 for a puddle (finish), 2 for a drip
  uniform int rippleCount;
  uniform vec4 ships[SHIPS];      // x, z, direction of travel x, z
  uniform vec4 shipShapes[SHIPS]; // length, beam, speed through the water in m/s, wave table
  uniform int shipCount;
  uniform float oarSweep;
  uniform vec4 blades;      // x, z of the left and the right blade
  uniform float bladePull;  // 0 to 1
  uniform highp sampler2DArray waves; // slopes worked out beforehand (waveTables.ts)
  uniform vec2 waveScales[TABLES];
  uniform vec3 waveHulls[TABLES];     // reach, half-width at the bow, speed
  uniform sampler2D foamMap;
  uniform highp float rainTime;
  varying vec3 vWorld;
  varying vec4 vReflectCoord;
  varying float vShore;

  // One travelling wave: adds its slope to g. dir is a unit vector, len the wavelength in metres.
  void wave(inout vec2 g, vec2 p, vec2 dir, float len, float steep, float fade) {
    float k = 6.2831853 / len;
    float w = sqrt(9.81 * k); // deep-water dispersion
    g += dir * (steep * fade * cos(dot(dir, p) * k - w * time));
  }

  // Value noise with analytic derivatives (adapted from Inigo Quilez, MIT, see src/hud/sources.ts); returns (value, d/dx, d/dy).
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

  // Slope of the waves behind a hull, from its table: u metres behind the bow, v to the side; du and dv are
  // their screen derivatives. At another speed than the table's the pattern grows with the square of the speed.
  vec2 wakeSlope(int table, float speed, float u, float v, vec2 du, vec2 dv) {
    vec3 hull = waveHulls[table];
    float zoom = hull.z / speed;
    zoom *= zoom;
    float wide = hull.y + WAKE_SPREAD * u * zoom;
    vec2 at = vec2(u * zoom / hull.x, abs(v) * zoom / wide);
    if (u < 0.0 || at.x > 1.0 || at.y > 1.0) return vec2(0.0);
    float side = v < 0.0 ? -1.0 : 1.0;
    vec2 dx = du * zoom / hull.x;
    vec2 dy = (side * dv - at.y * WAKE_SPREAD * du) * zoom / wide;
    vec2 slope = (textureGrad(waves, vec3(at, float(table)), vec2(dx.x, dy.x), vec2(dx.y, dy.y)).rg * 255.0 - 128.0) / 127.0;
    slope *= waveScales[table] / sqrt(1.0 + 20.0 * at.x);
    slope.y *= side;
    return slope * ((1.0 - smoothstep(0.7, 1.0, at.x)) * (1.0 - smoothstep(0.85, 1.0, at.y)));
  }

  // Share of the water covered by foam, in the pattern of floating bubbles; amount 0 to 1. Pattern repeats after size metres.
  float foamCover(vec2 at, float amount, float size, float pixel) {
    if (amount < 0.004) return 0.0;
    float lod = log2(max(pixel * 256.0 / size, 1.0));
    float need = 1.0 - textureLod(foamMap, at / size, lod).r;
    // Far away the pattern averages to a half: there the amount itself is right.
    float soft = 0.1 + 0.12 * lod;
    // The last bubbles grow pale instead of going all at once.
    return smoothstep(-soft, soft, amount - need) * smoothstep(0.0, 0.14, amount);
  }

  // Rings of rain drops: in every cell one after the other, each at a new place. Returns their slope.
  vec2 rainRings(vec2 x, float size, float rate) {
    vec2 c = x / size;
    ivec2 cell = ivec2(floor(c));
    float t = rainTime * rate + texelFetch(cornerNoise, cell & (NOISE_SIZE - 1), 0).x * 7.0;
    int n = int(floor(t));
    t = fract(t);
    vec4 place = texelFetch(cornerNoise, (cell * 3 + ivec2(n * 37, n * 17)) & (NOISE_SIZE - 1), 0);
    vec2 d = (fract(c) - 0.3 - 0.4 * place.xw) * size;
    float r = length(d) + 1e-4;
    float off = (r - (0.02 + 0.27 * t) * size) / 0.03;
    return d / r * (-off * exp(-off * off) * (1.0 - t) * (1.0 - t) * smoothstep(0.0, 0.08, t));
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

  // Shadow of the ships on the water, 0 to 1: the point looks towards the sun up to the height of the deck house.
  float shipShadow(vec2 p) {
    float dark = 0.0;
    vec2 rise = sunDirection.xz / sunDirection.y;
    for (int i = 0; i < SHIPS; i++) {
      if (i >= shipCount) break;
      vec4 shape = shipShapes[i];
      vec2 sr = p - ships[i].xy;
      if (dot(sr, sr) > shape.x * shape.x) continue;
      vec2 dir = ships[i].zw;
      for (int k = 0; k < 4; k++) {
        float t = float(k) / 3.0;
        vec2 at = sr + rise * (t * 0.5 * shape.y);
        // Upper decks are shorter than the hull.
        vec2 over = abs(vec2(dot(at, vec2(-dir.y, dir.x)), dot(at, dir))) - vec2(0.5 * shape.y, 0.5 * shape.x * (1.0 - 0.18 * t));
        dark = max(dark, 1.0 - smoothstep(-0.6, 0.5, max(over.x, over.y)));
      }
    }
    return dark;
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
    // On a fjord the eye reaches much further over the water, so they have to be gone sooner.
    vec3 waveFade = clamp(1.0 - dist / vec3(1200.0, 700.0, 400.0) * OPEN_WATER, 0.0, 1.0);
    float longFade = 1.0 - smoothstep(500.0, 1800.0, dist * OPEN_WATER);
    wave(g, q, vec2(0.96, 0.28), 11.0, 0.018, longFade);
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
    float near3 = clamp(1.0 - dist / 45.0, 0.0, 1.0);
    if (near3 > 0.0) g += noised(q * 4.6 + vec2(time * 0.21, time * 0.17)).yz * 0.028 * near3 * patchy;
    // Calmer water near the banks (G6).
    float calm = mix(0.4, 1.0, smoothstep(0.0, SHORE_CALM, vShore));
    g *= calm;
    // The faded waves are still there, only too small to draw: their slope variance per axis goes into the
    // Fresnel term below. A sine wave has steepness^2 / 4, the noise 0.17 x factor^2.
    float hidden = dot(1.0 - waveFade * waveFade, vec3(6.4e-5, 8.1e-5, 1.0e-4))
      + (1.0 - longFade * longFade) * 8.1e-5
      + (1.0 - near1 * near1) * 3.5e-4 + (1.0 - near2 * near2) * 1.6e-4;
    float roughness = sqrt(hidden) * patchy * calm;

    // Waves and foam of boats and oars; slick = how far the ripples of the river are wiped out.
    vec2 made = vec2(0.0);
    float foam = 0.0;
    float slick = 0.0;
    float aerated = 0.0;
    vec2 px = dFdx(p);
    vec2 py = dFdy(p);
    float pixel = min(length(px), length(py)) + 0.25 * max(length(px), length(py));
    vec2 rel = p - boat.xy;
    float boatDist2 = dot(rel, rel);
    if (boatDist2 < 60.0 * 60.0) {
      vec2 dir = boat.zw;
      vec2 perp = vec2(-dir.y, dir.x);
      float u = BOAT_BOW - dot(rel, dir); // metres behind the bow
      float across = dot(rel, perp);
      float power = smoothstep(0.3, 2.0, boatSpeed);
      if (u > 0.0 && max(power, boatTrail) > 0.01) {
        // Two tables of nearby speeds, each scaled to the present one.
        float step = clamp(log(wakeWaveSpeed / SCULL_SLOWEST) / LOG_STEP, 0.0, float(SCULL_SPEEDS - 1));
        int low = min(int(step), SCULL_SPEEDS - 2);
        vec2 du = -vec2(dot(px, dir), dot(py, dir));
        vec2 dv = vec2(dot(px, perp), dot(py, perp));
        // The waves start at the bow, but behind it they do not jerk with the strokes.
        float uw = u - boatSway * smoothstep(0.0, 8.0, u);
        vec2 slope = mix(wakeSlope(low, wakeWaveSpeed, uw, across, du, dv), wakeSlope(low + 1, wakeWaveSpeed, uw, across, du, dv), step - float(low));
        made += (perp * slope.y - dir * slope.x) * (power * SCULL_WAVES);
        // The hull drags a thin layer of water along: a smooth lane with a few bubbles behind the stern.
        float us = u - 8.2;
        if (us > -0.3 && abs(across) < 2.5) {
          float w = 0.012 + 0.009 * max(us, 0.0);
          float lane = exp(-across * across / w) * exp(-max(us, 0.0) / 25.0) * smoothstep(-0.3, 0.3, us) * boatTrail;
          slick = 0.75 * lane;
          made += (noised(q * 4.0 + 7.0).yz * 0.03 + noised(q * 9.0).yz * 0.02) * lane;
          foam += 0.55 * foamCover(q, 0.28 * lane * (0.4 + noised(q * 0.8).x) * exp(-max(us, 0.0) / 16.0), 0.7, pixel);
        }
      }
      // Rings and puddles of the oars, only near the boat.
      for (int i = 0; i < RIPPLES; i++) {
        if (i >= rippleCount || boatDist2 > 45.0 * 45.0) break;
        vec4 rp = ripples[i];
        vec4 sh = rippleShapes[i];
        float age = rp.z;
        float strength = rp.w * (1.0 - smoothstep(33.0, 45.0, sqrt(boatDist2)));
        vec2 d = p - rp.xy;
        // Drips are the same rings on a smaller scale: lengths by 1/3, times by the root of it.
        float drip = sh.w > 1.5 ? 1.0 : 0.0;
        float reach = drip > 0.5 ? 0.35 + 0.65 * age : age < RING_TIME ? 1.0 + 1.1 * age : 2.6; // later only foam is left
        if (dot(d, d) > reach * reach) continue;
        float puddle = sh.w - 2.0 * drip;
        // The blade leaves a line, not a point.
        float halfLen = 0.2 * (1.0 - drip);
        vec2 dl = d - sh.xy * clamp(dot(d, sh.xy), -halfLen, halfLen);
        float r = max(length(dl), 0.01);
        float zoom = 1.0 + 2.0 * drip;
        vec2 at = vec2(r * zoom / RING_RADIUS, age * sqrt(zoom) / RING_TIME);
        if (at.x < 1.0 && at.y < 1.0) {
          vec2 ring = (textureLod(waves, vec3(at, float(RINGS)), log2(max(pixel * zoom * float(TABLE_W) / RING_RADIUS, 1.0))).rg * 255.0 - 128.0) / 127.0;
          float slope = ring.x * waveScales[RINGS].x / sqrt(1.0 + 4.0 * r * zoom);
          // In the first moment the dent is steep and hidden by the splash.
          slope *= smoothstep(0.0, 0.7, age * sqrt(zoom));
          slope /= 1.0 + 3.0 * abs(slope);
          // The water is never even: rings are stronger in some directions.
          float uneven = 1.0 + 0.4 * sin(dot(dl / r, vec2(4.6, 3.4)) + sh.z * 40.0);
          made += dl / r * (slope * strength * uneven * (1.0 - smoothstep(0.6, 1.0, at.y)));
        }
        float spread = 0.1 + 0.05 * age;
        float r2 = dot(dl, dl);
        if (drip < 0.5 && r2 < 6.0 * spread) {
          float core = exp(-r2 / spread);
          // Foam thins out over many seconds and is gone before its source is.
          float fresh = exp(-age / mix(2.2, 5.0, puddle)) * (1.0 - smoothstep(0.55, 1.0, age / mix(SPLASH_LIFE, RIPPLE_LIFE, puddle)));
          vec2 seedAt = sh.zz * vec2(13.0, 29.0);
          vec2 swirled = d;
          if (puddle > 0.5) {
            // Two whirls turning against each other, shed by the ends of the blade: a smooth hollow each,
            // with the foam wound up around it. The puddle itself is smooth water welling up.
            float size = 0.16 + 0.035 * age;
            slick = max(slick, 0.85 * core * exp(-age / 5.0));
            for (int k = -1; k <= 1; k += 2) {
              float turn = float(k);
              vec2 dv = d - sh.xy * (0.21 + 0.03 * age) * turn;
              float e = exp(-dot(dv, dv) / (size * size));
              made += dv / size * e * (0.5 * strength * exp(-age / 2.0));
              float angle = turn * e * 5.0 * (1.0 - exp(-age * 0.9));
              float ca = cos(angle);
              float sa = sin(angle);
              swirled += mat2(ca, sa, -sa, ca) * dv - dv;
            }
          }
          made += noised(swirled * 6.0 + seedAt).yz * (0.1 * strength * core * exp(-age));
          foam += foamCover(swirled + seedAt, strength * core * fresh * 0.65, 1.3, pixel) * mix(0.8, 0.6, puddle);
        }
      }
      // While a blade pulls, water piles up on its face and falls away behind its back.
      if (bladePull > 0.0 && boatDist2 < 25.0) {
        for (int k = 0; k < 2; k++) {
          vec2 centre = k == 0 ? blades.xy : blades.zw;
          vec2 d = p - centre;
          vec2 shaft = normalize(centre - boat.xy);
          vec2 face = vec2(-shaft.y, shaft.x);
          if (dot(face, dir) > 0.0) face = -face;
          vec2 b = vec2(dot(d, shaft) / 0.3, dot(d, face) / 0.16);
          float e = exp(-dot(b, b)) * bladePull;
          made += e * 0.4 * (face * (1.0 - 2.0 * b.y * b.y) - shaft * (2.0 * b.x * b.y * 0.53));
          foam += 0.8 * foamCover(d + flowOffset * 0.3, 0.7 * exp(-dot(b, b) * 0.7) * bladePull, 1.1, pixel);
        }
      }
    }

    // Ships: waves from their tables, foam at the bow and on steep crests, churned water behind the stern.
    for (int i = 0; i < SHIPS; i++) {
      if (i >= shipCount) break;
      vec2 sr = p - ships[i].xy;
      vec4 shape = shipShapes[i];
      float reach = max(230.0, 1.4 * shape.x);
      if (dot(sr, sr) > reach * reach || shape.z < 0.5) continue;
      vec2 dir = ships[i].zw;
      vec2 perp = vec2(-dir.y, dir.x);
      float u = 0.5 * shape.x - dot(sr, dir); // metres behind the bow
      float ending = 1.0 - smoothstep(0.6, 1.0, length(sr) / reach);
      if (u < -1.0) continue;
      float v = dot(sr, perp);
      float av = abs(v);
      float power = smoothstep(0.5, 2.5, shape.z);
      float ragged = noised(q * 0.35).x;
      vec2 du = -vec2(dot(px, dir), dot(py, dir));
      vec2 dv = vec2(dot(px, perp), dot(py, perp));
      vec2 slope = wakeSlope(int(shape.w), shape.z, u, v, du, dv) * (power * SHIP_WAVES * (0.7 + 0.6 * ragged));
      // Water cannot stand steeper than about 0.4: there the crest breaks.
      float steep = length(slope);
      slope /= 1.0 + steep / 0.45;
      made += perp * slope.y - dir * slope.x;
      float white = smoothstep(0.25, 0.8, steep) * exp(-u / shape.x);
      // Foam where the bow pushes the water aside, then along the hull.
      float edge = (av - 0.5 * shape.y) / (0.12 * shape.y + 0.02 * u);
      white += exp(-edge * edge) * exp(-max(u, 0.0) / (0.35 * shape.x)) * smoothstep(-1.0, 0.5, u) * power * 0.8;
      float us = u - 0.97 * shape.x;
      if (us > 0.0) {
        // The turbulent wake widens ever more slowly and stays smooth and pale long after the foam is gone.
        float half_ = 0.42 * shape.y * pow(1.0 + us / shape.y, 0.25);
        float across = av / half_;
        float band = (1.0 - smoothstep(0.65, 1.15, across + 0.35 * (ragged - 0.5))) * power * ending;
        // Foam lasts for a time, so fast boats draw it out longer.
        float along = us / max(6.0 * shape.y, 6.0 * shape.z);
        slick = max(slick, 0.8 * band * exp(-0.25 * along));
        aerated = max(aerated, band * exp(-0.8 * along));
        // Two strands of foam along the borders last longest.
        white += band * (0.65 * exp(-1.0 * along) + 0.4 * exp(-0.35 * along) * smoothstep(0.35, 0.85, across));
        made += (noised(q * 0.9).yz * 0.05 + noised(q * 2.6).yz * 0.04) * (band * exp(-0.7 * along));
      }
      white *= 0.65 + 0.7 * ragged;
      foam += max(foamCover(q, white, 5.0, pixel), 0.8 * foamCover(q + 3.7, white * 0.9, 1.9, pixel));
    }
    g = g * (1.0 - slick) + made;
    float rainRough = 0.0;
    if (shadeWet > 0.0) {
      // No rain under the bridges.
      vec2 at = vec2(vWorld.x - shadeFrame.x, shadeFrame.y - vWorld.z) * shadeFrame.z;
      float covered = shadeFrame.w * step(0.0, min(min(at.x, at.y), min(1.0 - at.x, 1.0 - at.y))) * smoothstep(1.0, 3.0, textureLod(shadeMap, at, 0.0).b + shadeBase - vWorld.y);
      float wet = shadeWet * (1.0 - covered);
      // Too small to draw further away; there they only make the water duller.
      float seen = 1.0 - smoothstep(0.012, 0.05, pixel);
      if (seen > 0.0) g += (rainRings(q, 0.7, 1.1) + rainRings(q + 0.37, 0.9, 0.9) + rainRings(q * 1.02 + 5.3, 0.55, 1.3)) * (0.55 * wet * seen);
      rainRough = wet * (1.0 - seen);
    }

    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));

    float cosTheta = max(dot(N, V), 0.0);
    // Mean Fresnel reflectance of rough water (Bruneton, Neyret, Holzschuch 2010, eq. 26); Schlick's formula
    // where all waves are drawn. Without it, distant water mirrors like glass.
    roughness = min(sqrt(roughness * roughness + 6e-4 * rainRough), 0.04);
    // The roughness stays below 0.04, where two terms of the series of exp() are enough.
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0 - (13.45 - 18.1 * roughness) * roughness) / (1.0 + 22.7 * roughness * sqrt(roughness));
    vec3 R = reflect(-V, N);

    vec3 skyColor = mix(horizon, zenith, pow(max(R.y, 0.0), 0.55));
    vec3 reflected = skyColor;
    if (useReflection > 0.5) {
      vec2 uv = vReflectCoord.xy / vReflectCoord.w;
      // Where the picture shows what lies in the direction of the tilted mirror image. That is exact for things
      // far away; close ones, such as the rower, move less, so go only part of the way.
      vec4 bent = textureMatrix * vec4(R, 0.0);
      vec2 shift = bent.w > 0.0 ? bent.xy / bent.w - uv : vec2(0.0);
      uv += shift * mix(BEND, 0.6 * BEND, smoothstep(60.0, 500.0, dist)) * min(1.0, 0.25 / (length(shift) + 1e-4));
      // Rough water smears the picture along the line of sight, the more the further away it is.
      float far = smoothstep(15.0, 350.0, dist);
      vec2 smear = vec2(0.0, mix(0.001, 0.005, far));
      float soft = mix(-0.3, 1.0, far);
      reflected = 0.5 * (texture2D(reflection, uv + smear, soft).rgb + texture2D(reflection, uv - smear, soft).rgb);
      if (nightLight > 0.5) {
        // Waves draw lights out into streaks towards the viewer.
        vec2 streak = smear * 3.5 + vec2(0.0, 0.004);
        vec3 drawn = texture2D(reflection, uv + streak, soft + 0.5).rgb + texture2D(reflection, uv - streak, soft + 0.5).rgb
          + texture2D(reflection, uv + 2.4 * streak, soft + 1.0).rgb + texture2D(reflection, uv - 2.4 * streak, soft + 1.0).rgb;
        reflected = 0.45 * reflected + 0.15 * drawn;
      }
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
    // Fine bubbles under the surface scatter light back.
    body = mix(body, vec3(0.16, 0.24, 0.21), 0.55 * aerated);
    // In the shade less light comes back out of the water, and the sun does not glitter.
    vec2 shade = shadeAt(vWorld, vec3(0.0), 0.0);
    shade.x *= 1.0 - shipShadow(p) * (1.0 - 0.7 * shadeOvercast);
    float lit = 0.3 + 0.5 * shade.x + 0.2 * shade.y;
    body *= lit * (1.0 - 0.35 * shadeOvercast) * (1.0 - 0.86 * nightLight);
    vec3 color = mix(body, reflected, fresnel * (1.0 - 0.25 * shallow));
    float glint = pow(max(dot(R, sunDirection), 0.0), 400.0);
    color += sunColor * (glint * 2.5 * shade.x);
    // Foam is white in the light of the sky and the sun.
    vec3 foamColor = 0.3 * (horizon + zenith) * (0.5 + 0.5 * shade.y) + 0.3 * sunColor * shade.x;
    color = mix(color, foamColor, 0.85 * min(foam, 1.0));
    if (boatDist2 < 49.0) {
      vec2 perp = vec2(-boat.w, boat.z);
      vec2 shift = -sunDirection.xz / sunDirection.y;
      // Waves bend the outline a little.
      vec2 b = vec2(dot(rel, perp), dot(rel, boat.zw)) + g * 0.35;
      color *= 1.0 - 0.5 * (1.0 - 0.85 * shadeOvercast) * boatShadow(b, vec2(dot(shift, perp), dot(shift, boat.zw)));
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

/** The wave tables as layers of one texture; smaller versions fade out waves too fine for the distance. */
function waveTexture(tables: WaveTables): THREE.DataArrayTexture {
  const texture = new THREE.DataArrayTexture(new Uint8Array(tables.data), TABLE_WIDTH, TABLE_HEIGHT, TABLE_COUNT);
  texture.format = THREE.RGFormat;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

const KIND_CODES = { catch: 0, finish: 1, drip: 2 } as const;

/** River surface with a wave shader (design R7) on the route's triangulated water polygons. */
export function buildWater(route: LoadedRoute, reflectionSettings: ReflectionSettings | null, tables: WaveTables): Water {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(route.water.positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(route.water.indices, 1));
  geometry.setAttribute('shore', new THREE.BufferAttribute(shoreDistance(route.water.positions, route.water.indices), 1));
  geometry.computeBoundingSphere();

  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    resolveDepthBuffer: false,
    samples: reflectionSettings?.samples ?? 0, // without, thin cables and roof edges fall apart into dots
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
        boatTrail: { value: 0 },
        boatSway: { value: 0 },
        flowOffset: { value: new THREE.Vector2() },
        ripples: { value: [] },
        rippleShapes: { value: [] },
        rippleCount: { value: 0 },
        ships: { value: [] },
        shipShapes: { value: [] },
        shipCount: { value: 0 },
        oarSweep: { value: 0 },
        blades: { value: new THREE.Vector4() },
        bladePull: { value: 0 },
        waves: { value: null },
        waveScales: { value: [] },
        waveHulls: { value: [] },
        foamMap: { value: null },
        rainTime: { value: 0 },
      },
    ]),
    defines: {
      TABLES: TABLE_COUNT, RINGS: RING_TABLE, TABLE_W: TABLE_WIDTH, SCULL_SPEEDS, WAKE_SPREAD, SCULL_SLOWEST,
      LOG_STEP: Math.log(SPEED_STEP), RING_RADIUS: RING_RADIUS.toFixed(1), RING_TIME: RING_TIME.toFixed(1),
      BEND: '0.5', OPEN_WATER: route.meta.banks?.kind === 'rock' ? '3.0' : '1.0', BOAT_BOW: '4.1', SCULL_WAVES: '3.0', SHIP_WAVES: '0.65',
      NOISE_SIZE, RIPPLES: RIPPLE_COUNT, SPLASH_LIFE: SPLASH_LIFE.toFixed(1), RIPPLE_LIFE: RIPPLE_LIFE.toFixed(1), SHIPS: SHIP_COUNT, SHORE_TINT: SHORE_TINT.toFixed(1), SHORE_CALM: SHORE_CALM.toFixed(1),
    },
    vertexShader,
    fragmentShader,
    fog: true,
    // Keep the water in front of riverbed terrain that sits close to the surface near banks.
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  // UniformsUtils.merge clones values; point the shader at the live objects.
  Object.assign(material.uniforms, shadeUniforms);
  material.uniforms.horizon.value = HORIZON_COLOR;
  material.uniforms.zenith.value = ZENITH_COLOR;
  material.uniforms.sunColor.value = SUN_COLOR;
  const ships = Array.from({ length: SHIP_COUNT }, () => new THREE.Vector4());
  const shipShapes = Array.from({ length: SHIP_COUNT }, () => new THREE.Vector4());
  material.uniforms.waves.value = waveTexture(tables);
  material.uniforms.waveScales.value = Array.from({ length: TABLE_COUNT }, (_, i) => new THREE.Vector2(tables.scales[i * 2], tables.scales[i * 2 + 1]));
  material.uniforms.waveHulls.value = Array.from({ length: TABLE_COUNT }, (_, i) => new THREE.Vector3(HULLS[i]?.reach, HULLS[i]?.start, HULLS[i]?.speed));
  material.uniforms.foamMap.value = foamTexture();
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
  let reflection = reflectionSettings;
  /** Frames since the mirror image was drawn. */
  let age = 0;
  let lastTime = 0;
  const size = new THREE.Vector2();

  return {
    mesh,
    setBoat(x, z, dirX, dirZ, speed, sway) {
      material.uniforms.boatSway.value = sway;
      material.uniforms.boat.value.set(x, z, dirX, dirZ);
      material.uniforms.boatSpeed.value = speed;
    },
    setOars(sweep) {
      material.uniforms.oarSweep.value = sweep;
    },
    setBlades(left, right, pull) {
      material.uniforms.blades.value.set(left[0], left[1], right[0], right[1]);
      material.uniforms.bladePull.value = pull;
    },
    setShips(list) {
      // The nearest ones, measured from the side.
      const boat = material.uniforms.boat.value as THREE.Vector4;
      // Moored ships give way: else the foam of a passing one would vanish at once.
      const away = (s: ShipPose) => Math.hypot(s.x - boat.x, s.z - boat.y) - s.length / 2 - (s.waterSpeed > 0 ? 200 : 0);
      const near = list.length > SHIP_COUNT ? [...list].sort((a, b) => away(a) - away(b)) : list;
      const n = Math.min(near.length, SHIP_COUNT);
      for (let i = 0; i < n; i++) {
        const s = near[i];
        ships[i].set(s.x, s.z, s.dirX, s.dirZ);
        shipShapes[i].set(s.length, s.beam, s.waterSpeed, SHIP_TABLES[s.kind]);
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
        shapes[i].set(s.shaftX, s.shaftZ, s.seed, KIND_CODES[s.kind]);
      }
      material.uniforms.rippleCount.value = n;
    },
    setReflection(settings) {
      reflection = settings;
      target.samples = settings?.samples ?? 0;
      // Gives the memory back; the next image starts at its new size.
      target.setSize(1, 1);
      target.dispose();
    },
    update(time, renderer, scene, camera, waterLevel, hooks) {
      material.uniforms.time.value = time;
      material.uniforms.rainTime.value = (performance.now() / 1000) % 600;
      // Follow the speed slowly: otherwise the crests far behind the boat would slide with every stroke.
      const dt = Math.min(0.1, Math.max(0, time - lastTime));
      lastTime = time;
      const u = material.uniforms;
      const moving = THREE.MathUtils.smoothstep(u.boatSpeed.value, 0.3, 2);
      u.boatTrail.value += (moving - u.boatTrail.value) * (1 - Math.exp(-dt / (moving > u.boatTrail.value ? 0.6 : 5)));
      if (u.boatSpeed.value > 1) u.wakeWaveSpeed.value += (u.boatSpeed.value - u.wakeWaveSpeed.value) * (1 - Math.exp(-dt / 8));

      material.uniforms.useReflection.value = reflection ? 1 : 0;
      if (!reflection) return;

      renderer.getDrawingBufferSize(size);
      const w = Math.max(1, Math.round(size.x * reflection.scale));
      const h = Math.max(1, Math.round(size.y * reflection.scale));
      const resized = target.width !== w || target.height !== h;
      // In between, the last image stays in place on the water, because `textureMatrix` stays with it.
      if (++age < reflection.every && !resized) return;
      age = 0;
      if (resized) target.setSize(w, h);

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
