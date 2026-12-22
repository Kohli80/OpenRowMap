import * as THREE from 'three';
import { meadowNoiseTexture } from './meadow';
import { sunDirection } from './sun';

/** Sun position (design R8, G1): shared with the route build through `sun.ts`. */
const sun = sunDirection();
export const SUN_DIRECTION = new THREE.Vector3(sun.x, sun.y, sun.z).normalize();

/** Sky colours; the haze uses the horizon colour so distant hills fade into the sky. */
export const HORIZON_COLOR = new THREE.Color(0xc6d8e6);
export const ZENITH_COLOR = new THREE.Color(0x3f78c2);
export const SUN_COLOR = new THREE.Color(0xfff2dc);
/** Warm haze above the horizon towards the sun (G7). */
const SUN_HAZE_COLOR = new THREE.Color(0xf4e6cc);

const RADIUS = 8000;
/** Cloud layer (G7): height of the plane above the camera, metres, and how fast it drifts, m/s. */
export const CLOUD_HEIGHT = 1500;
const CLOUD_DRIFT = new THREE.Vector2(6, -2.5);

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
      sunDirection: { value: SUN_DIRECTION },
      noise: { value: meadowNoiseTexture() },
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
      uniform vec3 sunDirection;
      uniform sampler2D noise;
      uniform vec2 cloudOffset;
      varying vec3 vDir;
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

        // Clouds on a plane CLOUD_HEIGHT above the camera, along the view ray.
        if (dir.y > 0.01) {
          vec2 p = cameraPosition.xz + dir.xz * (CLOUD_HEIGHT / dir.y) + cloudOffset;
          // Texels of about 400, 150 and 55 m: cumulus of a few hundred metres to a kilometre.
          float n = texture2D(noise, p / 26000.0).r * 0.55
                  + texture2D(noise, p / 9500.0 + vec2(0.37, 0.71)).r * 0.3
                  + texture2D(noise, p / 3500.0 + vec2(0.13, 0.29)).r * 0.15;
          float cover = smoothstep(0.56, 0.74, n);
          // Thin out towards the horizon, where the layer would crowd into a band.
          cover *= smoothstep(0.02, 0.2, dir.y);
          // Bright tops towards the sun, grey bases where the cloud is thick.
          float thick = smoothstep(0.64, 0.85, n);
          vec3 cloud = mix(vec3(1.0, 0.99, 0.97), vec3(0.72, 0.76, 0.82), thick * 0.7);
          cloud += sunColor * pow(s, 8.0) * 0.25;
          color = mix(color, cloud, cover * 0.9);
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
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

/** Lets the clouds drift with time (seconds). */
export function setSkyTime(sky: THREE.Mesh, time: number): void {
  (sky.material as THREE.ShaderMaterial).uniforms.cloudOffset.value.copy(CLOUD_DRIFT).multiplyScalar(time);
}
