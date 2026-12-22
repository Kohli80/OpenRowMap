import * as THREE from 'three';
import { CLOUD_LIT_COLOR, CLOUD_SHADE_COLOR, HORIZON_COLOR, SUN_COLOR, SUN_DIRECTION, SUN_HAZE_COLOR, ZENITH_COLOR } from './atmosphere';

const RADIUS = 8000;
/** Cloud layer (G7): height above the camera, metres, and how fast it drifts, m/s. */
export const CLOUD_HEIGHT = 1500;
const CLOUD_DRIFT = new THREE.Vector2(6, -2.5);

/** Tileable noise like the meadow's, but with independent values per channel: one lookup gives a whole vector. */
function cloudNoiseTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  let s = 12345;
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    data[i] = s >>> 24;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * A sky dome with a horizon-to-zenith gradient, warmer haze towards the sun, a sun disc with glow, and
 * a layer of clouds (G7). Follows the camera; the water's reflection pass draws it too, so it mirrors the clouds.
 */
export function buildSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      horizon: { value: HORIZON_COLOR },
      zenith: { value: ZENITH_COLOR },
      sunColor: { value: SUN_COLOR },
      sunHaze: { value: SUN_HAZE_COLOR },
      cloudLit: { value: CLOUD_LIT_COLOR },
      cloudShade: { value: CLOUD_SHADE_COLOR },
      sunDirection: { value: SUN_DIRECTION },
      noise: { value: cloudNoiseTexture() },
      cloudOffset: { value: new THREE.Vector2() },
    },
    defines: { CLOUD_HEIGHT: CLOUD_HEIGHT.toFixed(1) },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // on the far plane
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform vec3 sunColor;
      uniform vec3 sunHaze;
      uniform vec3 cloudLit;
      uniform vec3 cloudShade;
      uniform vec3 sunDirection;
      uniform sampler2D noise;
      uniform vec2 cloudOffset;
      varying vec3 vDir;

      // The noise texture with rounded instead of linear steps between its texels, one per unit of p.
      vec2 smoothNoise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = p - i;
        f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return texture2D(noise, (i + f + 0.5) / 64.0).rg;
      }
      float smoothNoise(vec2 p) {
        return smoothNoise2(p).r;
      }

      // Cloud density at p (metres on the layer), without the finest detail.
      float billow(vec2 p) {
        return smoothNoise(p / 1150.0) * 0.52 + smoothNoise(p / 470.0 + 17.3) * 0.27 + smoothNoise(p / 200.0 + 5.1) * 0.13;
      }

      void main() {
        vec3 dir = normalize(vDir);
        float h = max(dir.y, 0.0);
        vec3 color = mix(horizon, zenith, pow(h, 0.55));
        // Warmer, brighter haze low in the sky towards the sun; exactly the horizon colour at the horizon,
        // where the fog meets it.
        vec2 across = normalize(dir.xz + 1e-5);
        float toSun = max(dot(across, normalize(sunDirection.xz)), 0.0);
        color = mix(color, sunHaze, pow(toSun, 3.0) * smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(0.06, 0.45, h)) * 0.45);
        float s = max(dot(dir, sunDirection), 0.0);
        color += sunColor * (pow(s, 1200.0) * 3.0 + pow(s, 60.0) * 0.35 + pow(s, 6.0) * 0.12);

        // Clouds on a layer CLOUD_HEIGHT above the camera. The layer bends down a little with distance, so
        // clouds low in the sky are not squeezed into streaks.
        if (dir.y > 0.01) {
          vec2 p = cameraPosition.xz + dir.xz * (CLOUD_HEIGHT / (dir.y + 0.09)) + cloudOffset;
          // Curl the outlines.
          p += (smoothNoise2(p / 330.0) - 0.5) * 210.0;
          float base = billow(p);
          // Clear sky needs no fine detail.
          float fine = base > 0.43 ? smoothNoise(p / 88.0) * 0.6 + smoothNoise(p / 37.0 + 9.0) * 0.4 : 0.0;
          float n = base + fine * 0.11;
          float cover = smoothstep(0.545, 0.70, n);
          // Fade out towards the horizon, where the layer would crowd into a band.
          cover *= smoothstep(0.015, 0.14, dir.y);
          if (cover > 0.0) {
            // Shade where more cloud lies towards the sun, and in the thick middle seen from below.
            float ahead = billow(p + normalize(sunDirection.xz) * 150.0);
            float lit = clamp(0.62 + (base - ahead) * 4.5 - smoothstep(0.62, 0.84, n) * 0.5 + (fine - 0.5) * 0.35, 0.0, 1.0);
            vec3 cloud = mix(cloudShade, cloudLit, lit);
            // Thin edges glow towards the sun.
            cloud += sunColor * pow(s, 8.0) * 0.3 * (1.0 - cover * 0.6);
            // Far clouds take on the haze.
            cloud = mix(horizon, cloud, smoothstep(0.0, 0.3, dir.y) * 0.75 + 0.25);
            color = mix(color, cloud, cover * 0.94);
          }
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 32, 16), material);
  mesh.name = 'sky';
  // Drawn last: land and water cover most of the picture, and the clouds are only computed where they show.
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  return mesh;
}

/** Lets the clouds drift with time (seconds). */
export function setSkyTime(sky: THREE.Mesh, time: number): void {
  (sky.material as THREE.ShaderMaterial).uniforms.cloudOffset.value.copy(CLOUD_DRIFT).multiplyScalar(time);
}
