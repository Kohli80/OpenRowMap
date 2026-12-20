import './style.css';
import { parseAppParams } from './appParams';
import { createDebugMetrics } from './hud/debugMetrics';
import { loadRoute } from './route/route';
import { MetricsStore } from './rower/rowerSource';
import { SimRowerSource } from './rower/simRower';
import { Session } from './session/session';
import { DistanceSmoother } from './world/distanceSmoother';
import { createWorld } from './world/world';

const ROUTE_ID = 'linz-ottensheim';

const params = parseAppParams(window.location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const showMetrics = createDebugMetrics(document.querySelector<HTMLElement>('#hud')!);

async function start(): Promise<void> {
  showMetrics({}, `Loading route ${ROUTE_ID}...`);
  const route = await loadRoute(ROUTE_ID);
  const world = createWorld(canvas, route);

  const store = new MetricsStore();
  const smoother = new DistanceSmoother();
  // The simulator runs `speed` times faster than real time, so its session clock must too.
  const clockScale = params.sim ? params.speed : 1;
  const session = new Session({ routeLength: route.path.length, now: () => performance.now() * clockScale });
  let note = route.meta.name;

  if (params.at !== undefined) {
    smoother.reset(params.at, performance.now());
    note += `\nview at ${params.at} m (debug)`;
  } else if (params.sim) {
    const source = new SimRowerSource({ speed: params.speed });
    note += `\nsimulated rower, speed x${params.speed}`;
    source.onStateChange((state) => session.setConnected(state === 'connected'));
    source.onMetrics((partial) => {
      session.update(store.merge(partial));
      // Only readings that carry a distance drive the boat; stroke-only packets must not reset the glide.
      if (partial.totalDistance !== undefined) smoother.push(session.distance, performance.now());
    });
    await source.connect();
  } else {
    note += '\nNo rower source yet: open with ?sim=1 to use the simulated rower.';
  }

  // Frame loop, with an fps readout for tuning on the tablet (task 6.6).
  let last = performance.now();
  let frames = 0;
  let fpsSince = last;
  let fps = 0;
  world.renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const strokeRate = session.state === 'rowing' ? store.metrics.strokeRate : 0;
    world.frame(dt * clockScale, smoother.valueAt(now), strokeRate);

    frames++;
    if (now - fpsSince >= 1000) {
      fps = (frames * 1000) / (now - fpsSince);
      frames = 0;
      fpsSince = now;
      const s = session.summary();
      showMetrics(
        store.metrics,
        `${note}\n` +
          `fps            ${fps.toFixed(0)}\n` +
          `session        ${session.state}\n` +
          `distance       ${s.distance.toFixed(0)} m\n` +
          `elapsed        ${s.elapsed.toFixed(0)} s\n` +
          `remaining      ${session.remaining.toFixed(0)} m\n--- rower`,
      );
    }
  });
}

start().catch((err: unknown) => {
  console.error(err);
  showMetrics({}, `Error: ${err instanceof Error ? err.message : String(err)}`);
});
