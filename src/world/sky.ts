import * as THREE from 'three';

/**
 * Sun position (design R8). The orthophotos have shadows falling to the north-west,
 * so the sun stands in the south-east: azimuth 150° from north, 50° above the horizon.
 * Local axes: x east, y up, z south.
 */
const AZIMUTH = (150 * Math.PI) / 180;
const ELEVATION = (50 * Math.PI) / 180;
export const SUN_DIRECTION = new THREE.Vector3(
  Math.sin(AZIMUTH) * Math.cos(ELEVATION),
  Math.sin(ELEVATION),
  -Math.cos(AZIMUTH) * Math.cos(ELEVATION),
).normalize();

/** Sky colours; the haze uses the horizon colour so distant hills fade into the sky. */
export const HORIZON_COLOR = new THREE.Color(0xc6d8e6);
export const ZENITH_COLOR = new THREE.Color(0x4f86c6);
export const SUN_COLOR = new THREE.Color(0xfff2dc);

const RADIUS = 8000;

/** A sky dome with a horizon-to-zenith gradient, a sun disc and a glow around it. Follows the camera. */
export function buildSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      horizon: { value: HORIZON_COLOR },
      zenith: { value: ZENITH_COLOR },
      sunColor: { value: SUN_COLOR },
      sunDirection: { value: SUN_DIRECTION },
    },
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
      uniform vec3 sunDirection;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = max(dir.y, 0.0);
        vec3 color = mix(horizon, zenith, pow(h, 0.55));
        float s = max(dot(dir, sunDirection), 0.0);
        color += sunColor * (pow(s, 1200.0) * 3.0 + pow(s, 60.0) * 0.35 + pow(s, 6.0) * 0.12);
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
