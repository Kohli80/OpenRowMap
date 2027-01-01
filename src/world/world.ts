import * as THREE from 'three';
import { buildShade, castShade, installShade, setBounce, setLandShade, shadeUniforms } from './shade';
import { buildRain } from './rain';
import { RIDE_TIMEOUT, fetchBinary, primeAsset } from '../assets/assets';
import { deckAbove } from '../route/bridgesAhead';
import { backwards, type LoadedRoute } from '../route/route';
import type { Heard } from '../sound/mixer';
import { buildBank } from './bank';
import { bladePositions, buildBoat } from './boat';
import { setBankWaterLevel } from './meadow';
import { CURRENT, DRIPS, DRIP_INTERVAL, PUSH_SPEED, RippleField, flowAt, setCurrent, wakeSpeed } from './ripples';
import { buildBuildings, drawBuildings } from './buildings';
import type { Part } from './groundMesh';
import { RiverRange } from './riverRange';
import { SEEN_ASIDE, SEEN_HEIGHT } from '../route/seen';
import { buildParts } from './parts';
import { buildPromenade, buildQuay, promenades } from './quay';
import { bridgeRoads, buildBridgeTraffic } from './bridgeTraffic';
import { buildCrossings } from './crossings';
import { FINE_LAYER } from './fineDetail';
import { setArsLight } from './arsElectronica';
import { buildLandmarks } from './landmarks';
import { attachCameraControls } from './cameraControls';
import { ChaseCamera } from './chaseCamera';
import { decodeRower, type RowerModel } from './rowerFormat';
import { StrokeAnimator } from './strokeAnimator';
import { OrthoStreamer, loadImageTexture } from './orthoStreamer';
import { QUALITY_SETTINGS, reflectionAt, type QualityLevel } from './quality';
import { VehicleLights, lightPoints } from './shipLights';
import { Lamps, homesNear } from './lamps';
import { BASE_FOG, HAZE_CLEAR, HORIZON_COLOR, NIGHT_ROUTES, SUN_DIRECTION, conditions, installHaze, setMoodColours, setSunAzimuth, type LightMood, type Weather } from './atmosphere';
import { buildAnimals } from './animals';
import { buildBirds } from './birds';
import { loadSurfaces, setSurfaceWater } from './surfaces';
import { buildCyclists } from './cyclists';
import { buildFalls } from './falls';
import { buildSky, setSkyTime } from './sky';
import { buildTerrain } from './terrain';
import { asphaltAt, buildStreets } from './streets';
import { buildShips } from './traffic';
import { buildSigns } from './signs';
import { buildWheels } from './wheel';
import { buildTrees, setTreePictures } from './trees';
import { warmUp } from './warmUp';
import { breathe, inPieces } from '../breathe';
import { MirroredBuildings } from './mirrored';
import { buildWater } from './water';
import { decodeWaves, type WaveTables } from './waveTables';

/** How far the camera sees, metres; in the clear air of the fjord further, and how much thinner its haze is. */
const FAR = 9000;
const FJORD_FAR = 16000;
const FJORD_HAZE = { clear: 0.42, mist: 0.85, rain: 0.6 };
/**
 * Distance times density of the haze at which it hides everything; beyond that nothing is drawn. Not among mountains:
 * there, even grey in grey, the ridges stand out against the sky and would appear all at once.
 */
const HAZE_END = 2.766;
/** Trees drawn in the water reflection, metres from the camera (design R7): fewer would leave islands and far banks without theirs. */
const REFLECTED_TREES = 1000;
/** Time for the picture to follow when a menu opens or closes, ms. */
const INSET_MS = 220;

export interface World {
  /** Advance and draw one frame. `distance` is the smoothed session distance in metres; `beat` where the rower is in the stroke, if known. */
  frame(dt: number, distance: number, strokeRate: number | undefined, beat?: number): void;
  readonly renderer: THREE.WebGLRenderer;
  /** What there was to hear in the last frame; the same object each time. */
  readonly heard: Heard;
  /** Debug text: quality level, detail textures held, draw calls. */
  stats(): string;
  /** Switch the quality level at runtime (design R9). */
  setQuality(level: QualityLevel): void;
  /** Draw fewer pixels: a factor on the pixel ratio of the quality level. Call before `frame`, as it clears the canvas. */
  setResolution(scale: number): void;
  /** Switch the light mood and the weather at runtime. */
  setMood(mood: LightMood, weather: Weather): void;
  /** A menu covers this many pixels at the left edge; the boat moves into the middle of the rest. */
  setInset(px: number, atOnce?: boolean): void;
  /** Where a place (metres on the local plane) was on the screen in the last frame, in pixels; undefined behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number } | undefined;
}

const ROWER_FILE = `${import.meta.env.BASE_URL}models/rower.bin`;
const WAVES_FILE = `${import.meta.env.BASE_URL}models/waves.bin`;
const SURFACES_FILE = `${import.meta.env.BASE_URL}textures/surfaces.avif`;
const TREES_FILE = `${import.meta.env.BASE_URL}textures/trees.bin`;

/** Starts the downloads that every route needs; call before the route is loaded, so they do not wait for it. */
export function primeWorld(): void {
  for (const file of [ROWER_FILE, WAVES_FILE, SURFACES_FILE, TREES_FILE]) primeAsset(file);
}

/** Loads the pictures of trees and reeds. Without them only the shadows of the trees would show, so a failed download is repeated while the world already runs. */
async function loadTreePictures(attempts = 5): Promise<void> {
  try {
    setTreePictures(await fetchBinary(TREES_FILE));
  } catch (err) {
    console.warn(err);
    if (attempts > 1) setTimeout(() => void loadTreePictures(attempts - 1), 8000);
  }
}

/** Loads the rower's body. */
async function loadRower(): Promise<RowerModel> {
  return decodeRower(await fetchBinary(ROWER_FILE));
}

/** Loads the wave patterns of hulls and blades. */
async function loadWaves(): Promise<WaveTables> {
  return decodeWaves(await fetchBinary(WAVES_FILE));
}

export interface WorldOptions {
  /** URL of the route directory, ending in a slash. */
  dir: string;
  quality: QualityLevel;
  mood: LightMood;
  weather: Weather;
  /** The boat rows the route from its end to its start. */
  reversed?: boolean;
  /** How far the usual view is turned around the boat, radians, positive: to the left. */
  viewTurn?: number;
  /** Debug: fixed camera at the boat position plus (x, y, z), looking at the boat plus (tx, ty, tz). */
  view?: [number, number, number, number, number, number];
  /** Double tap or double click on the picture. */
  onDoubleTap?(): void;
}

export async function createWorld(canvas: HTMLCanvasElement, route: LoadedRoute, options: WorldOptions): Promise<World> {
  const rowerModel = loadRower();
  const waveTables = loadWaves();
  const surfaces = loadSurfaces(SURFACES_FILE).catch((err: unknown) => console.warn(err));
  const treePictures = loadTreePictures();
  const fjord = route.meta.banks?.kind === 'rock';
  HAZE_CLEAR.value = BASE_FOG * (fjord ? FJORD_HAZE.clear : 1);
  setCurrent(fjord ? 0 : 0.8);
  let level = options.quality;
  let quality = QUALITY_SETTINGS[level];
  let reflection = reflectionAt(level, options.mood === 'night');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  let resolution = 1;
  const applyPixelRatio = () => renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.maxPixelRatio) * resolution);
  applyPixelRatio();

  const scene = new THREE.Scene();
  scene.background = HORIZON_COLOR;
  setSunAzimuth(route.meta.sunAzimuth);
  installHaze();
  installShade();
  const fog = new THREE.FogExp2(HORIZON_COLOR, BASE_FOG);
  scene.fog = fog;
  const sky = buildSky();
  scene.add(sky);

  // Filmic light (design G5): Neutral tone mapping, which keeps the photo colours
  // (ACES crushed the dark slopes to black); exposure 1 keeps the terrain's mean brightness.
  // Sky and haze stay un-tonemapped (fog is applied after tone mapping), so the horizon still matches.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  // Light from the sky's sun (design R8): less sky light, more sun, so sunlit and shaded sides
  // differ by about 2 : 1 instead of 1.4 : 1.
  const skyLight = new THREE.HemisphereLight();
  scene.add(skyLight);
  const sun = new THREE.DirectionalLight();
  // Boat, rower and near ships also throw sharp shadows on themselves and each other. Still things: shade.ts.
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(quality.shadowBox > 50 ? 2048 : 1024);
  // Points look a little off their surface, by more than the shadow map's texels, or a surface would speckle itself.
  sun.shadow.normalBias = Math.max(0.03, (1.7 * quality.shadowBox) / sun.shadow.mapSize.x);
  sun.shadow.radius = 2;
  Object.assign(sun.shadow.camera, { left: -quality.shadowBox / 2, right: quality.shadowBox / 2, top: quality.shadowBox / 2, bottom: -quality.shadowBox / 2, near: 1, far: 260 });
  // Also of parts that the camera of the mirror image leaves out: it may draw the shadows first.
  sun.shadow.camera.layers.enable(FINE_LAYER);
  scene.add(sun, sun.target);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // Colours of sky, haze and light; the direction stays, because the shadows in the photo fit only this one.
  const rain = buildRain(level);
  scene.add(rain.mesh);
  let overcast = 0;
  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, FAR);
  const setMood = (mood: LightMood, weather: Weather) => {
    const m = conditions(mood, weather);
    setMoodColours(mood, weather);
    overcast = m.overcast;
    shadeUniforms.shadeOvercast.value = m.overcast;
    shadeUniforms.shadeWet.value = m.rain;
    rain.mesh.visible = m.rain > 0;
    fog.color.copy(HORIZON_COLOR);
    fog.density = m.fog * (fjord ? FJORD_HAZE[weather] : 1);
    camera.far = fjord ? FJORD_FAR : Math.min(FAR, HAZE_END / fog.density);
    camera.updateProjectionMatrix();
    skyLight.color.set(m.skyLight);
    skyLight.groundColor.set(m.groundLight);
    skyLight.intensity = m.skyIntensity;
    sun.color.set(m.sun);
    sun.intensity = m.sunIntensity;
    setBounce(m.bounce);
    setArsLight(mood, m.overcast);
  };
  setMood(options.mood, options.weather);

  const baseTexture = await loadImageTexture(options.dir + route.meta.ortho.base.file, renderer).catch((err: unknown) => {
    console.warn(err);
    return null;
  });
  // The start screen is open while the world is built, so the work comes in pieces (breathe.ts).
  await breathe();
  const terrain = await inPieces(buildTerrain(route, baseTexture));
  await breathe();
  if (fjord) setLandShade(route.heights, route.meta.terrain.width, route.meta.terrain.height, route.meta.terrain.cellSize, route.meta.terrain.minX, route.meta.terrain.minZ);
  scene.add(terrain.group);
  await breathe();
  const buildings = await inPieces(buildBuildings(route, terrain));
  scene.add(buildings);
  await breathe();
  // Only where bridges and sights have their light for the night.
  const lamps = (NIGHT_ROUTES as readonly string[]).includes(route.meta.id) ? new Lamps() : undefined;
  const crossings = buildCrossings(route, terrain.heightAt, lamps);
  scene.add(crossings);
  await breathe();
  const parts = await inPieces(buildParts(route));
  scene.add(parts.group);
  await breathe();
  const mirroredBuildings = new MirroredBuildings([buildings, parts.group]);
  const signs = buildSigns(route);
  if (signs) scene.add(signs);
  const wheels = buildWheels(route);
  if (wheels) scene.add(wheels);
  await breathe();
  const landmarks = await inPieces(buildLandmarks(route));
  scene.add(landmarks.group);
  await breathe();
  const trees = buildTrees(route, terrain.heightAt, quality.treeRange, (file) => fetchBinary(options.dir + file, RIDE_TIMEOUT));
  scene.add(trees.group);
  await breathe();
  const streamer = new OrthoStreamer(options.dir, route.meta.ortho, terrain.chunks, renderer, terrain.setPicture, quality.detailTextures);
  const water = buildWater(route, reflection, await waveTables);
  let night = options.mood === 'night';
  const mirrorLights = () => {
    const wanted = reflectionAt(level, night);
    if (wanted === reflection) return;
    reflection = wanted;
    water.setReflection(wanted);
  };
  scene.add(water.mesh);
  await breathe();
  // In a city, walls instead of stones and reeds.
  const quay = route.meta.banks?.kind === 'quay' ? route.meta.banks : undefined;
  const bank = quay ? undefined : buildBank(route, terrain.heightAt);
  if (bank) scene.add(bank.group);
  const walls = quay && buildQuay(route, quay.top, terrain.heightAt);
  if (walls) scene.add(walls);
  if (quay) scene.add(buildPromenade(promenades(route.water, 0.3), quay.top));
  await breathe();
  const traffic = buildBridgeTraffic(route.crossings, quay ? (route.meta.vehicles ?? true) : false, quay ? promenades(route.water, 3) : [], quay?.top, route.streets, lamps && new VehicleLights());
  await breathe();
  scene.add(buildStreets(route.streets, terrain.heightAt, bridgeRoads(route.crossings), lamps, lamps && homesNear(route.buildings)));
  if (lamps) scene.add(lamps.build());
  scene.add(traffic.group);
  await breathe();
  const boat = buildBoat(await rowerModel);
  scene.add(boat.group);
  // A small white light at the stern, as rowing boats carry it.
  if (lamps) boat.group.add(lightPoints([{ at: [0, 0.28, -3.95], colour: 'white', size: 0.32, facing: [0, 1, -2] }]));
  await breathe();
  const ships = buildShips(route, terrain.heightAt, lamps !== undefined);
  const birds = buildBirds(route);
  await breathe();
  const asphalt = asphaltAt(route.streets);
  const cyclists = buildCyclists(route.cyclePaths, (x, z) => {
    const ground = terrain.heightAt(x, z);
    const road = asphalt(x, z);
    // Onto the asphalt, but not up a wall.
    return road !== undefined && road > ground && road < ground + 1 ? road : ground;
  });
  const animals = buildAnimals(route, quay ? promenades(route.water, 4.6) : route.cyclePaths, quay ? () => quay.top : terrain.heightAt);
  await breathe();
  const falls = buildFalls(route, terrain.heightAt);
  scene.add(falls.group, ships.group, birds.group, cyclists.group, animals.group);
  await breathe();
  for (const g of [boat.group, ships.group]) {
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
    });
  }

  // These never move, so their places need not be worked out again for every picture. The scene itself would ask for it.
  scene.matrixAutoUpdate = false;
  for (const group of scene.children) {
    if (!['terrain', 'buildings', 'crossings', 'parts', 'quay', 'promenade', 'streets'].includes(group.name)) continue;
    group.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
  }

  // What hides much and costs little comes first, then the water, last the ground (terrain.ts) and the sky.
  const before = (group: THREE.Object3D, renderOrder: number) =>
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && !(o.material as THREE.Material).transparent) o.renderOrder = renderOrder;
    });
  before(boat.group, -3);
  before(ships.group, -2);
  water.mesh.renderOrder = -1;

  const places: Array<[number, number]> = [];
  for (let d = 0; d <= route.path.length; d += 50) {
    const p = route.path.poseAt(d);
    places.push([p.x, p.z]);
  }
  const alongRiver = new RiverRange([water.mesh, ...(walls ? [walls] : []), ...crossings.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh)], places);
  /** What the camera can see now: near the water much less than from high above. */
  let part: Part = 'all';
  const draw = (next: Part) => {
    terrain.setPart(next);
    drawBuildings(buildings, next);
  };
  await breathe();

  for (const o of scene.children) if (['terrain', 'buildings', 'crossings', 'parts', 'landmarks', 'quay'].includes(o.name)) castShade(o);
  await breathe();
  const shade = buildShade(renderer, scene, trees.crowns, Math.floor(route.path.poseAt(0).y), quality.shadePixels, {
    // Seen from above, and shadows also come from what the camera does not see.
    before: () => {
      draw('all');
      alongRiver.showAll();
    },
    after: () => draw(part),
  });

  await breathe();
  await Promise.all([surfaces, treePictures]);

  const chase = new ChaseCamera(camera, terrain.heightAt, options.viewTurn);
  if (!options.view) attachCameraControls(canvas, chase, options.onDoubleTap);
  const strokes = new StrokeAnimator();

  /** Pixels that a menu covers at the left edge: where the picture is on its way to, and now. */
  let wantedInset = 0;
  let inset = 0;
  let insetAt = 0;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const aim = () => {
    const { innerWidth: w, innerHeight: h } = window;
    camera.aspect = w / h;
    // Half of what a menu covers on the left moves the boat into the middle of the rest.
    if (inset > 0) camera.setViewOffset(w, h, -inset / 2, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    aim();
  };
  window.addEventListener('resize', resize);
  resize();

  camera.layers.enable(FINE_LAYER);
  await warmUp(renderer, scene, camera, reflection ? water.mesh : null);

  // The world itself does not depend on the direction; only the boat takes the way back.
  const reversed = options.reversed ?? false;
  const way = reversed ? backwards(route.path) : route.path;
  const projected = new THREE.Vector3();
  let time = 0;
  let shadowsDrawn = false;
  const frustum = new THREE.Frustum();
  const viewMatrix = new THREE.Matrix4();
  // Counted by pass, because the debug display would otherwise show only the last one.
  renderer.info.autoReset = false;
  const passes = { shade: '', mirror: '', main: '' };
  let counted = { calls: 0, triangles: 0 };
  const countPass = (name: keyof typeof passes) => {
    const { calls, triangles } = renderer.info.render;
    passes[name] = `${calls - counted.calls} calls, ${triangles - counted.triangles} triangles`;
    counted = { calls, triangles };
  };
  // Boat speed for the wake, smoothed from the distance (design R11).
  let lastDistance: number | undefined;
  let speed = 0;
  // River current (design R12): how far the water has flowed, and the splashes and puddles it carries.
  let flowX = 0;
  let flowZ = 0;
  const ripples = new RippleField();
  // Drops falling off the blades on their way back: how many are still to come, and when the next one falls.
  let drips = 0;
  let nextDrip = 0;
  const covered = deckAbove(route.crossings);
  const heard: Heard = { catch: false, finish: false, speed: 0, boat: { x: 0, z: 0 }, ear: { x: 0, z: 0, rightX: 1, rightZ: 0 }, gulls: birds.gulls, ships: [], covered: false };
  return {
    renderer,
    heard,
    setMood(mood, weather) {
      setMood(mood, weather);
      night = mood === 'night';
      mirrorLights();
    },
    setQuality(next) {
      if (next === level) return;
      level = next;
      quality = QUALITY_SETTINGS[next];
      applyPixelRatio();
      streamer.setLimit(quality.detailTextures);
      trees.setRange(quality.treeRange);
      rain.setQuality(next);
      mirrorLights();
    },
    setResolution(scale) {
      if (scale === resolution) return;
      resolution = scale;
      applyPixelRatio();
    },
    setInset(px, atOnce = false) {
      if (inset === wantedInset) insetAt = performance.now();
      wantedInset = px;
      if (!atOnce) return;
      inset = px;
      aim();
    },
    project(x, y, z) {
      projected.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      if (projected.z > -camera.near) return undefined;
      projected.applyMatrix4(camera.projectionMatrix);
      return { x: ((projected.x + 1) / 2) * window.innerWidth, y: ((1 - projected.y) / 2) * window.innerHeight };
    },
    stats: () =>
      [`resolution     ${canvas.width} × ${canvas.height} px (${Math.round(resolution * 100)} %)`, `screen         ${window.innerWidth} × ${window.innerHeight}, pixel ratio ${+window.devicePixelRatio.toFixed(2)}`, `quality        ${level}`, `detail tex     ${streamer.count}/${quality.detailTextures}`, `draw calls     ${renderer.info.render.calls}`, `triangles      ${renderer.info.render.triangles}`, `  shade        ${passes.shade}`, `  mirror       ${passes.mirror}`, `  main         ${passes.main}`, `trees          ${trees.count}`, `terrain fine   ${terrain.fineChunks}`, `landmark tris  ${landmarks.triangles + parts.triangles}`].join('\n'),
    frame(dt, distance, strokeRate, beat) {
      time += dt;
      if (inset !== wantedInset) {
        // In real time, also while the simulation runs faster.
        const now = performance.now();
        const left = wantedInset - inset;
        inset = calm.matches || Math.abs(left) < 1 ? wantedInset : inset + left * (1 - Math.exp(-Math.min(50, now - insetAt) / INSET_MS));
        insetAt = now;
        aim();
      }
      // Speed through the water: the boat rows against the current (R12), the other way round with it.
      const events = strokes.update(dt, strokeRate, Math.max(0, speed + (reversed ? -CURRENT : CURRENT)), beat);
      // The boat moves in jerks with its strokes; the camera follows at the steady speed.
      const steady = way.poseAt(distance);
      const pose = way.poseAt(distance + strokes.hull.surge);
      boat.setOars(strokes.pose);
      water.setOars(strokes.pose.sweep);
      if (dt > 0) {
        const raw = lastDistance === undefined ? 0 : Math.max(0, (distance - lastDistance) / dt);
        speed += (Math.min(raw, 8) - speed) * Math.min(1, dt * 2);
      }
      lastDistance = distance;
      const dirX = Math.sin(pose.heading);
      const dirZ = Math.cos(pose.heading);
      water.setBoat(pose.x, pose.z, dirX, dirZ, wakeSpeed(speed, reversed), strokes.hull.sway);
      const [fx, fz] = flowAt(reversed ? pose.heading + Math.PI : pose.heading);
      flowX += fx * dt;
      flowZ += fz * dt;
      water.setFlowOffset(flowX, flowZ);
      ripples.update(time, dt, fx, fz);
      const blades = bladePositions(strokes.pose.sweep, pose.x, pose.z, pose.heading);
      water.setBlades(blades[0], blades[1], strokes.pull);
      if (events.catch) drips = 0;
      if (events.finish) {
        drips = DRIPS;
        nextDrip = time + DRIP_INTERVAL;
      }
      if (drips > 0 && time >= nextDrip) {
        drips--;
        nextDrip = time + DRIP_INTERVAL;
        for (const [x, z] of blades) ripples.add({ kind: 'drip', x, z, start: time, strength: 0.35, shaftX: 1, shaftZ: 0, pushX: 0, pushZ: 0 });
      }
      if (events.catch || events.finish) {
        for (const [bx, bz] of blades) {
          // The shaft runs from the boat to the blade; at the finish the blade threw the water back.
          const sx = bx - pose.x;
          const sz = bz - pose.z;
          const len = Math.hypot(sx, sz) || 1;
          const push = events.finish ? PUSH_SPEED : 0;
          ripples.add({
            kind: events.finish ? 'finish' : 'catch',
            x: bx,
            z: bz,
            start: time,
            strength: events.finish ? 0.8 : 0.45,
            shaftX: sx / len,
            shaftZ: sz / len,
            pushX: -dirX * push,
            pushZ: -dirZ * push,
          });
        }
      }
      const underWay = ships.update(dt, reversed ? route.path.length - distance : distance, time, reversed ? -1 : 1);
      animals.update(pose.x, pose.z, dirX, dirZ, dt, time, underWay, (x, z, strength) => ripples.add({ kind: 'catch', x, z, start: time, strength, shaftX: 1, shaftZ: 0, pushX: 0, pushZ: 0 }));
      water.setRipples(ripples.live(time), time);
      water.setShips(underWay);
      birds.update(pose.x, pose.z, pose.y, pose.dirX, pose.dirZ, dt, time);
      cyclists.update(pose.x, pose.z, time);
      landmarks.update(time, pose.x, pose.z);
      falls.update(time);
      bank?.update(pose.x, pose.z, time);
      // Far below, so the ground shows no riprap in a city.
      setBankWaterLevel(quay ? -1e4 : pose.y);
      setSurfaceWater(pose.y, time);
      trees.setTime(time);
      boat.group.position.set(pose.x, pose.y + 0.02 * Math.sin(time * 2.1) + strokes.hull.heave, pose.z);
      boat.group.rotation.set(-strokes.hull.pitch, pose.heading, 0, 'YXZ');
      const view = options.view;
      if (view) {
        camera.position.set(steady.x + view[0], steady.y + view[1], steady.z + view[2]);
        camera.lookAt(steady.x + view[3], steady.y + view[4], steady.z + view[5]);
      } else chase.update(steady, dt);
      sky.position.copy(camera.position);
      setSkyTime(sky, time);
      rain.update(performance.now());
      camera.updateMatrixWorld();
      heard.catch = events.catch;
      heard.finish = events.finish;
      heard.speed = wakeSpeed(speed, reversed);
      heard.boat.x = pose.x;
      heard.boat.z = pose.z;
      const right = camera.matrixWorld.elements;
      const flat = Math.hypot(right[0], right[2]) || 1;
      Object.assign(heard.ear, { x: camera.position.x, z: camera.position.z, rightX: right[0] / flat, rightZ: right[2] / flat });
      heard.ships = underWay;
      heard.covered = covered(pose.x, pose.z);
      traffic.update(pose.x, pose.z, time, frustum.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)));
      const low = camera.position.y - pose.y <= SEEN_HEIGHT && Math.hypot(camera.position.x - pose.x, camera.position.z - pose.z) <= SEEN_ASIDE;
      part = low ? 'low' : 'high';
      draw(part);
      renderer.info.reset();
      counted = { calls: 0, triangles: 0 };
      // The box of sharp shadows lies ahead of the boat; a small one only holds the boat.
      const ahead = quality.shadowBox > 50 ? quality.shadowBox * 0.3 : 0;
      sun.target.position.set(pose.x + dirX * ahead, pose.y, pose.z + dirZ * ahead);
      sun.position.copy(SUN_DIRECTION).multiplyScalar(130).add(sun.target.position);
      renderer.shadowMap.needsUpdate = !shadowsDrawn || (level !== 'low' && overcast < 1);
      shadowsDrawn = true;
      sun.shadow.intensity = level === 'low' ? 0 : 1 - overcast;
      // Everything stands where it belongs now: work the places out once, not again for each picture (mirror, main).
      scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
      shade.update(pose.x, pose.z, dirX, dirZ, trees.growth);
      countPass('shade');
      alongRiver.update(camera, pose.y);
      water.update(time, renderer, scene, camera, pose.y, {
        before: () => {
          trees.setMaxDistance(REFLECTED_TREES);
          terrain.setMirrored(true);
          bank?.setMirrored(true);
          // From a high camera one sees further round the houses in the mirror as well.
          draw(part === 'low' ? 'mirror' : part);
          mirroredBuildings.hide(camera.position.x, camera.position.z, pose.y, reflection?.leastHeight ?? 0);
        },
        after: () => {
          trees.setMaxDistance(Infinity);
          terrain.setMirrored(false);
          bank?.setMirrored(false);
          mirroredBuildings.restore();
          draw(part);
        },
      });
      countPass('mirror');
      streamer.update(camera.position.x, camera.position.z, performance.now());
      trees.update(camera.position.x, camera.position.z, pose.y);
      terrain.update(camera.position.x, camera.position.z);
      renderer.render(scene, camera);
      countPass('main');
    },
  };
}
