import * as THREE from 'three';
import { HORIZON_COLOR } from './atmosphere';
import { FINE_LAYER } from './fineDetail';
import type { QualityLevel } from './quality';
import { shadeUniforms } from './shade';

// Falling rain (add-weather): streaks in a box that goes along with the camera. Every drop falls through the world by
// the clock alone and comes back in on the other side of the box, so nothing is worked out per frame but the time.

/** Size of the box around the camera, metres. */
export const RAIN_BOX = [44, 24, 44] as const;
/** Fall of a middling drop with a light wind, m/s. */
const FALL = [1.3, -8.2, 0.7] as const;
export const RAIN_DROPS: Record<QualityLevel, number> = { low: 1800, basic: 3500, medium: 3500, high: 5500 };

export interface Rain {
  mesh: THREE.Mesh;
  setQuality(level: QualityLevel): void;
  /** `now` in milliseconds: rain falls at its own pace, also when the simulation runs faster. */
  update(now: number): void;
}

export function buildRain(level: QualityLevel): Rain {
  const geometry = new THREE.InstancedBufferGeometry();
  // x: side of the streak, y: 0 at its lower end, 1 at the upper one.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  let s = 77;
  const random = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const seeds = Float32Array.from({ length: RAIN_DROPS.high * 4 }, random);
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = RAIN_DROPS[level];
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, sky: { value: HORIZON_COLOR } },
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float time;
      uniform sampler2D shadeMap;
      uniform vec4 shadeFrame;
      uniform float shadeBase;
      varying float vAlpha;
      varying float vSide;
      const vec3 box = vec3(${RAIN_BOX.map((v) => v.toFixed(1)).join(', ')});
      void main() {
        vec3 fall = vec3(${FALL.map((v) => v.toFixed(2)).join(', ')}) * (0.85 + 0.3 * seed.w);
        vec3 p = cameraPosition + mod(seed.xyz * box + fall * time - cameraPosition, box) - 0.5 * box;
        // Under decks, roofs and crowns it is dry: the picture of the world from above knows the highest surface.
        vec2 at = vec2(p.x - shadeFrame.x, shadeFrame.y - p.z) * shadeFrame.z;
        float inside = step(0.0, min(min(at.x, at.y), min(1.0 - at.x, 1.0 - at.y))) * shadeFrame.w;
        float top = textureLod(shadeMap, at, 0.0).b + shadeBase;
        float wet = 1.0 - inside * step(p.y + 0.3, top);
        float dist = distance(p, cameraPosition);
        vec3 side = normalize(cross(fall, p - cameraPosition));
        // As long as the drop falls while a picture is taken, and never thinner than about a pixel.
        p += -fall * 0.032 * position.y + side * position.x * max(0.004, dist * 0.00095);
        vAlpha = 0.5 * wet * smoothstep(0.8, 3.0, dist) * (1.0 - smoothstep(12.0, 22.0, dist)) * (0.3 + 0.7 * position.y);
        vSide = position.x;
        gl_Position = wet > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 sky;
      varying float vAlpha;
      varying float vSide;
      void main() {
        gl_FragColor = vec4(min(sky * 1.5 + 0.08, vec3(1.0)), vAlpha * (1.0 - vSide * vSide));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  Object.assign(material.uniforms, { shadeMap: shadeUniforms.shadeMap, shadeFrame: shadeUniforms.shadeFrame, shadeBase: shadeUniforms.shadeBase });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'rain';
  mesh.frustumCulled = false;
  mesh.visible = false;
  // Not in the water's mirror.
  mesh.layers.set(FINE_LAYER);
  return {
    mesh,
    setQuality(next) {
      geometry.instanceCount = RAIN_DROPS[next];
    },
    update(now) {
      // Starts again every ten minutes, so the numbers stay exact.
      material.uniforms.time.value = (now / 1000) % 600;
    },
  };
}
