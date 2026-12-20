import * as THREE from 'three';
import './style.css';
import { parseAppParams } from './appParams';
import { createDebugMetrics } from './hud/debugMetrics';
import { MetricsStore } from './rower/rowerSource';
import { loadRoute } from './route/route';
import { SimRowerSource } from './rower/simRower';
import { Session } from './session/session';

// Bootstrap only: a renderer and an empty scene so the toolchain can be checked.
// The world, HUD and rower sources are added by later tasks (see openspec change add-danube-rowing-mvp).

const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc7e0);

const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 5000);
camera.position.set(0, 5, 10);
camera.lookAt(0, 0, 0);

function resize(): void {
  const { innerWidth: w, innerHeight: h } = window;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

renderer.setAnimationLoop(() => renderer.render(scene, camera));

// Rower data. Only the simulator exists so far; Bluetooth follows in task 3.4.
const params = parseAppParams(window.location.search);
const showMetrics = createDebugMetrics(document.querySelector<HTMLElement>('#hud')!);

const ROUTE_ID = 'linz-ottensheim';

async function start(): Promise<void> {
  showMetrics({}, `Loading route ${ROUTE_ID}...`);
  const route = await loadRoute(ROUTE_ID);

  if (!params.sim) {
    showMetrics({}, `${route.meta.name} (${(route.path.length / 1000).toFixed(2)} km)\nNo rower source yet: open with ?sim=1 to use the simulated rower.`);
    return;
  }

  const store = new MetricsStore();
  const source = new SimRowerSource({ speed: params.speed });
  // The simulator runs `speed` times faster than real time, so its session clock must too.
  const session = new Session({ routeLength: route.path.length, now: () => performance.now() * params.speed });
  const note = `${route.meta.name}\nsimulated rower, speed x${params.speed}`;
  const render = () => {
    const s = session.summary();
    const pose = route.path.poseAt(s.distance);
    const sessionLines =
      `session        ${session.state}\n` +
      `distance       ${s.distance.toFixed(0)} m\n` +
      `elapsed        ${s.elapsed.toFixed(0)} s\n` +
      `remaining      ${session.remaining.toFixed(0)} m\n` +
      `position       x ${pose.x.toFixed(0)} z ${pose.z.toFixed(0)} y ${pose.y.toFixed(1)} heading ${((pose.heading * 180) / Math.PI).toFixed(0)}°`;
    showMetrics(store.metrics, `${note}\n${sessionLines}\n--- rower`);
  };
  source.onStateChange((state) => session.setConnected(state === 'connected'));
  source.onMetrics((partial) => {
    session.update(store.merge(partial));
    render();
  });
  session.onFinish(render);
  render();
  await source.connect();
}

start().catch((err: unknown) => {
  console.error(err);
  showMetrics({}, `Error: ${err instanceof Error ? err.message : String(err)}`);
});
