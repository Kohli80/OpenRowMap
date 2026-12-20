import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { buildBoat } from './boat';
import { ChaseCamera } from './chaseCamera';
import { StrokeAnimator } from './strokeAnimator';
import { buildTerrain } from './terrain';
import { buildWater } from './water';

const SKY = 0xb7d3e6;
const FOG_NEAR = 400;
const FOG_FAR = 3500;
const MAX_PIXEL_RATIO = 1.5;

export interface World {
  /** Advance and draw one frame. `distance` is the smoothed session distance in metres. */
  frame(dt: number, distance: number, strokeRate: number | undefined): void;
  readonly renderer: THREE.WebGLRenderer;
}

export function createWorld(canvas: HTMLCanvasElement, route: LoadedRoute): World {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, FOG_NEAR, FOG_FAR);

  scene.add(new THREE.HemisphereLight(0xdde9f5, 0x4a5a3a, 1.4));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(-0.5, 1, 0.35); // afternoon sun from the south-west
  scene.add(sun);

  scene.add(buildTerrain(route));
  scene.add(buildWater(route));
  const boat = buildBoat();
  scene.add(boat.group);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, FOG_FAR + 500);
  const chase = new ChaseCamera(camera);
  const strokes = new StrokeAnimator();

  const resize = () => {
    const { innerWidth: w, innerHeight: h } = window;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  let time = 0;
  return {
    renderer,
    frame(dt, distance, strokeRate) {
      time += dt;
      const pose = route.path.poseAt(distance);
      strokes.update(dt, strokeRate);
      boat.setOars(strokes.pose);
      boat.group.position.set(pose.x, pose.y + 0.02 * Math.sin(time * 2.1), pose.z);
      boat.group.rotation.y = pose.heading;
      chase.update(pose, dt);
      renderer.render(scene, camera);
    },
  };
}
