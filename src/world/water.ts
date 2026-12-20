import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { HORIZON_COLOR, SUN_COLOR, SUN_DIRECTION, ZENITH_COLOR } from './sky';

/** River colour seen straight down: dark green-brown, like the Danube (linear RGB). */
const RIVER_COLOR = new THREE.Color(0x2b3f38);
/** Reflection target size relative to the drawing buffer (design R7). */
const REFLECTION_SCALE = 0.5;
/** Ripple sources kept at once: 4 strokes x 2 blades x catch and finish (design R11). */
export const RIPPLE_COUNT = 16;
/** Seconds a ripple ring stays visible. */
const RIPPLE_LIFE = 6;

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
  /** Boat position, unit direction of travel and speed in m/s, for the wake. */
  setBoat(x: number, z: number, dirX: number, dirZ: number, speed: number): void;
  /** A ring ripple starting now at (x, z); strength 1 for a blade entering the water. */
  addRipple(x: number, z: number, strength: number): void;
  /** Render passes the water adds per frame (0 or 1), for the debug overlay. */
  readonly extraPasses: number;
}

const vertexShader = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform mat4 textureMatrix;
  varying vec3 vWorld;
  varying vec4 vReflectCoord;
  void main() {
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
  uniform vec3 horizon;
  uniform vec3 zenith;
  uniform vec3 sunColor;
  uniform vec3 sunDirection;
  uniform sampler2D reflection;
  uniform float useReflection;
  uniform vec4 boat;        // x, z, direction of travel x, z
  uniform float boatSpeed;  // m/s
  uniform vec4 ripples[RIPPLES]; // x, z, start time, strength; live ones first
  uniform int rippleCount;
  varying vec3 vWorld;
  varying vec4 vReflectCoord;

  // One travelling wave: adds its slope to g. dir is a unit vector, len the wavelength in metres.
  void wave(inout vec2 g, vec2 p, vec2 dir, float len, float steep, float fade) {
    float k = 6.2831853 / len;
    float w = sqrt(9.81 * k); // deep-water dispersion
    g += dir * (steep * fade * cos(dot(dir, p) * k - w * time));
  }

  // Value noise with analytic derivatives (after Inigo Quilez); returns (value, d/dx, d/dy).
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  vec3 noised(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    vec2 u = f * f * (3.0 - 2.0 * f);
    vec2 du = 6.0 * f * (1.0 - f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
                du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
  }

  void main() {
    vec3 toEye = cameraPosition - vWorld;
    float dist = length(toEye);
    vec3 V = toEye / dist;
    vec2 p = vWorld.xz;

    // Patches of rougher and calmer water, drifting slowly.
    float patchy = 0.55 + 0.9 * noised(p * 0.012 + vec2(time * 0.01, 0.0)).x;

    // Short waves fade out with distance, where they would only shimmer.
    vec2 g = vec2(0.0);
    wave(g, p, vec2(0.96, 0.28), 11.0, 0.018, 1.0);
    wave(g, p, vec2(-0.55, 0.83), 6.7, 0.016, clamp(1.0 - dist / 1200.0, 0.0, 1.0));
    wave(g, p, vec2(0.62, -0.78), 3.9, 0.018, clamp(1.0 - dist / 700.0, 0.0, 1.0));
    wave(g, p, vec2(-0.93, -0.37), 2.3, 0.02, clamp(1.0 - dist / 400.0, 0.0, 1.0));
    g *= patchy;
    // Irregular ripples: two octaves of scrolling noise.
    float near1 = clamp(1.0 - dist / 300.0, 0.0, 1.0);
    float near2 = clamp(1.0 - dist / 120.0, 0.0, 1.0);
    g += noised(p * 0.55 + vec2(time * 0.35, time * 0.12)).yz * 0.045 * near1 * patchy;
    g += noised(p * 1.7 - vec2(time * 0.5, -time * 0.3)).yz * 0.03 * near2 * patchy;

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
        // Kelvin wedge: arms at 19.5 degrees, short divergent waves just inside each arm.
        float s = abs(across) - 0.354 * u; // distance to the arm, negative inside the wedge
        if (s > -7.0 && s < 0.8) {
          float packet = exp(s / 2.2) * smoothstep(0.8, 0.0, s);
          float env = exp(-u / 60.0) * smoothstep(0.0, 2.0, u);
          float slope = 0.9 * speedF * env * packet * cos(6.2831853 * s / 1.4);
          g += (sign(across) * perp + 0.354 * dir) * slope;
        }
        // Foam trail behind the stern, widening and fading.
        float us = u - 7.5;
        if (us > -1.0 && us < 40.0 && abs(across) < 2.5) {
          float w = 0.12 + 0.03 * max(us, 0.0);
          foam += 0.15 * speedF * exp(-across * across / w) * exp(-max(us, 0.0) / 10.0) * smoothstep(-1.0, 0.0, us);
        }
      }
      // Expanding rings from where the blades entered and left the water.
      for (int i = 0; i < RIPPLES; i++) {
        if (i >= rippleCount || boatDist2 > 40.0 * 40.0) break;
        vec4 rp = ripples[i];
        float age = max(time - rp.z, 0.0);
        vec2 d = p - rp.xy;
        float r2 = dot(d, d);
        if (r2 > 110.0) continue; // beyond the widest ring (about 10 m)
        float r = sqrt(r2);
        float x = r - (0.2 + 0.85 * age);
        float width = 0.3 + 0.22 * age;
        float ring = exp(-x * x / (2.0 * width * width)) * exp(-age * 0.4) * (1.0 - age / 6.0);
        g += (d / max(r, 0.01)) * (rp.w * 0.9 * ring * cos(x * 6.2831853 / 0.6) / sqrt(1.0 + r));
        // The puddle itself: a short bright swirl where the blade was.
        foam += rp.w * 0.4 * exp(-r * r / 0.4) * exp(-age * 2.0);
      }
    }
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));

    float cosTheta = max(dot(N, V), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);
    vec3 R = reflect(-V, N);

    vec3 skyColor = mix(horizon, zenith, pow(max(R.y, 0.0), 0.55));
    vec3 reflected = skyColor;
    if (useReflection > 0.5) {
      vec2 uv = vReflectCoord.xy / vReflectCoord.w + N.xz * 0.03;
      reflected = texture2D(reflection, uv).rgb;
    }

    vec3 color = mix(riverColor, reflected, fresnel);
    float glint = pow(max(dot(R, sunDirection), 0.0), 400.0);
    color += sunColor * glint * 2.5;
    color = mix(color, vec3(0.78, 0.82, 0.82), clamp(foam, 0.0, 0.35));

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/** River surface with a wave shader (design R7) on the route's triangulated water polygons. */
export function buildWater(route: LoadedRoute, reflectionOn: boolean): Water {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(route.water.positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(route.water.indices, 1));
  geometry.computeBoundingSphere();

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  target.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const textureMatrix = new THREE.Matrix4();

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        time: { value: 0 },
        riverColor: { value: RIVER_COLOR },
        horizon: { value: HORIZON_COLOR },
        zenith: { value: ZENITH_COLOR },
        sunColor: { value: SUN_COLOR },
        sunDirection: { value: SUN_DIRECTION },
        reflection: { value: null },
        useReflection: { value: 0 },
        textureMatrix: { value: textureMatrix },
        boat: { value: new THREE.Vector4(0, 0, 0, 1) },
        boatSpeed: { value: 0 },
        ripples: { value: [] },
        rippleCount: { value: 0 },
      },
    ]),
    defines: { RIPPLES: RIPPLE_COUNT },
    vertexShader,
    fragmentShader,
    fog: true,
    // Keep the water in front of riverbed terrain that sits close to the surface near banks.
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  // UniformsUtils.merge clones values; point the shader at the live objects.
  material.uniforms.reflection.value = target.texture;
  material.uniforms.textureMatrix.value = textureMatrix;
  // Ring buffer of ripple sources: x, z, start time, strength (0 = unused). Each frame the live ones are
  // copied to the front of the uniform array, so the shader loops only over those.
  const sources = Array.from({ length: RIPPLE_COUNT }, () => new THREE.Vector4(0, 0, -1000, 0));
  const active = Array.from({ length: RIPPLE_COUNT }, () => new THREE.Vector4());
  material.uniforms.ripples.value = active;
  let nextRipple = 0;

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'water';
  mesh.matrixAutoUpdate = false;

  const mirror = new Mirror();
  let reflection = reflectionOn;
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
    addRipple(x, z, strength) {
      sources[nextRipple].set(x, z, material.uniforms.time.value, strength);
      nextRipple = (nextRipple + 1) % RIPPLE_COUNT;
    },
    setReflection(on) {
      reflection = on;
      if (!on) target.setSize(1, 1);
    },
    update(time, renderer, scene, camera, waterLevel, hooks) {
      material.uniforms.time.value = time;
      let n = 0;
      for (const s of sources) {
        if (s.w > 0 && time - s.z < RIPPLE_LIFE) active[n++].copy(s);
      }
      material.uniforms.rippleCount.value = n;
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
