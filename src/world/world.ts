import * as THREE from 'three';
import type { LoadedRoute } from '../route/route';
import { buildBoat } from './boat';
import { ChaseCamera } from './chaseCamera';
import { StrokeAnimator } from './strokeAnimator';
import { OrthoStreamer, loadImageTexture } from './orthoStreamer';
import { QUALITY_SETTINGS, type QualityLevel } from './quality';
import { buildTerrain } from './terrain';
import { buildWater } from './water';

const SKY = 0xb7d3e6;
/** Exponential haze: about 9 % at 1 km, 43 % at 2.5 km, 76 % at 4 km, hiding the terrain edge. */
const FOG_DENSITY = 0.0003;
const FAR = 9000;

export interface World {
  /** Advance and draw one frame. `distance` is the smoothed session distance in metres. */
  frame(dt: number, distance: number, strokeRate: number | undefined): void;
  readonly renderer: THREE.WebGLRenderer;
  /** Debug text: quality level, detail textures held, draw calls. */
  stats(): string;
}

export interface WorldOptions {
  /** URL of the route directory, ending in a slash. */
  dir: string;
  quality: QualityLevel;
}

export async function createWorld(canvas: HTMLCanvasElement, route: LoadedRoute, options: WorldOptions): Promise<World> {
  const quality = QUALITY_SETTINGS[options.quality];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.maxPixelRatio));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.FogExp2(SKY, FOG_DENSITY);

  scene.add(new THREE.HemisphereLight(0xdde9f5, 0x4a5a3a, 1.4));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(-0.5, 1, 0.35); // afternoon sun from the south-west
  scene.add(sun);

  const baseTexture = await loadImageTexture(options.dir + route.meta.ortho.base.file, renderer).catch((err: unknown) => {
    console.warn(err);
    return null;
  });
  const terrain = buildTerrain(route, baseTexture);
  scene.add(terrain.group);
  const streamer = new OrthoStreamer(options.dir, route.meta.ortho, terrain.chunks, renderer, baseTexture, quality.detailTextures);
  scene.add(buildWater(route));
  const boat = buildBoat();
  scene.add(boat.group);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, FAR);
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
    stats: () =>
      [`quality        ${options.quality}`, `detail tex     ${streamer.count}/${quality.detailTextures}`, `draw calls     ${renderer.info.render.calls}`].join('\n'),
    frame(dt, distance, strokeRate) {
      time += dt;
      const pose = route.path.poseAt(distance);
      strokes.update(dt, strokeRate);
      boat.setOars(strokes.pose);
      boat.group.position.set(pose.x, pose.y + 0.02 * Math.sin(time * 2.1), pose.z);
      boat.group.rotation.y = pose.heading;
      chase.update(pose, dt);
      streamer.update(pose.x, pose.z, performance.now());
      renderer.render(scene, camera);
    },
  };
}
