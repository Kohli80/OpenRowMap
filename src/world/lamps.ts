import * as THREE from 'three';
import { fineDetail } from './fineDetail';
import { Mesher, type Vec3 } from './mesher';
import { nightOnly } from './nightLight';
import { waterLevel } from './surfaces';

// Lamps at night (add-night-mode D5): points with a bright core and a halo, no light sources. All of a stretch are
// one draw call; by day nothing of them is drawn. Posts are drawn near the boat only.

/** Colours of lamps, linear. */
export const LAMP = {
  /** Street lamps of Linz: warm, almost orange. */
  street: [1, 0.47, 0.13],
  warm: [1, 0.64, 0.3],
  white: [1, 0.95, 0.86],
  red: [1, 0.05, 0.03],
  green: [0.05, 1, 0.32],
} as const satisfies Record<string, readonly [number, number, number]>;
export type LampColour = keyof typeof LAMP;

/** Lamps are drawn in squares of this size up to this distance, metres. */
const CELL = 400;
export const LAMP_RANGE = 2600;
/** Posts reach this far. */
const POST_RANGE = 260;
const POST = new THREE.Color(0x3a3f42);

const lampScale = { value: 400 };
const lampTime = { value: 0 };

export function setLampTime(time: number): void {
  lampTime.value = time % 600;
}

const uniforms = () => ({ fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, lampScale, lampTime, waterLevel });

/** Points of light: `lampColor` and `lampSize` (metres across the halo) per point, `lampFacing` (x, z, least cosine) where it shines one way only. */
export function lampMaterial(facing = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: uniforms(),
    vertexShader: /* glsl */ `
      uniform float lampScale;
      uniform float fogDensity;
      attribute vec3 lampColor;
      attribute float lampSize;
      ${facing ? 'attribute vec3 lampFacing;' : ''}
      varying vec3 vLamp;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * world;
        // A little towards the eye, or half the halo would sink into the wall or post behind it.
        mv.xyz *= 1.0 - min(0.5 / length(mv.xyz), 0.3);
        gl_Position = projectionMatrix * mv;
        float d = length(mv.xyz);
        float px = lampSize * lampScale * projectionMatrix[1][1] / max(-mv.z, 0.1);
        // Never smaller than a few pixels, or it would flicker; it gets darker instead.
        gl_PointSize = clamp(px, 7.0, 110.0);
        vLamp = lampColor * pow(min(px / 7.0, 1.0), 0.55) * exp(-fogDensity * fogDensity * d * d * 1.4);
        ${facing ? 'vec2 way = normalize((modelMatrix * vec4(lampFacing.x, 0.0, lampFacing.y, 0.0)).xz); vLamp *= smoothstep(lampFacing.z - 0.06, lampFacing.z + 0.06, dot(way, normalize(cameraPosition.xz - world.xz)));' : ''}
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vLamp;
      void main() {
        float r = 2.0 * length(gl_PointCoord - 0.5);
        if (r > 1.0) discard;
        float halo = (1.0 - r) * (1.0 - r);
        float core = 1.0 - smoothstep(0.16, 0.34, r);
        gl_FragColor = vec4(vLamp * (0.42 * halo * halo + 0.16 * halo) + mix(vLamp, vec3(max(vLamp.r, max(vLamp.g, vLamp.b))), 0.12) * core, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
}

/** The same lamps as light on the water: each where the eye sees its mirror image, drawn out towards the viewer. */
function streakMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: uniforms(),
    vertexShader: /* glsl */ `
      uniform float lampScale;
      uniform float fogDensity;
      uniform float waterLevel;
      attribute vec3 lampColor;
      attribute float lampSize;
      varying vec3 vLamp;
      varying float vSeed;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        float eye = max(cameraPosition.y - waterLevel, 0.1);
        float up = max(p.y - waterLevel, 0.1);
        float d = distance(p, cameraPosition);
        vec3 q = mix(cameraPosition, vec3(p.x, waterLevel - up, p.z), eye / (eye + up));
        q.y = waterLevel + 0.12;
        vec4 mv = viewMatrix * vec4(q, 1.0);
        gl_Position = projectionMatrix * mv;
        // Waves draw the light out the more, the steeper one looks down on it.
        float tall = lampScale * projectionMatrix[1][1] * (0.05 + 0.5 * (eye + up) / d);
        gl_PointSize = clamp(tall, 24.0, 220.0);
        vLamp = lampColor * min(lampSize, 2.6) * 0.17 * exp(-fogDensity * fogDensity * d * d * 1.4) * (1.0 - smoothstep(900.0, 1600.0, d));
        vSeed = fract(p.x * 0.137 + p.z * 0.071);
        if (vLamp.r + vLamp.g + vLamp.b < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float lampTime;
      varying vec3 vLamp;
      varying float vSeed;
      void main() {
        vec2 at = gl_PointCoord - 0.5;
        // Broken up and shifted by the waves.
        float wave = sin(at.y * 46.0 + lampTime * 2.1 + vSeed * 40.0) + 0.6 * sin(at.y * 83.0 - lampTime * 3.3 + vSeed * 90.0);
        float x = at.x + 0.016 * wave;
        float light = exp(-x * x * 420.0) * (1.0 - smoothstep(0.1, 0.5, abs(at.y))) * (0.62 + 0.3 * wave);
        if (light < 0.01) discard;
        gl_FragColor = vec4(vLamp * light, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
}

/** Sizes of points follow the height of the picture that is being drawn, the mirror image or the screen. */
const drawn = new THREE.Vector2();
export function followPicture(points: THREE.Points): void {
  points.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    lampScale.value = 0.5 * (target ? target.height : renderer.getDrawingBufferSize(drawn).y);
  };
}

export function lampGeometry(list: ReadonlyArray<{ at: Vec3; colour: LampColour; size: number }>): THREE.BufferGeometry {
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((l) => l.at), 3))
    .setAttribute('lampColor', new THREE.Float32BufferAttribute(list.flatMap((l) => [...LAMP[l.colour]]), 3))
    .setAttribute('lampSize', new THREE.Float32BufferAttribute(list.map((l) => l.size), 1));
}

/** A post with one or two arms towards (dx, dz) that hold the lamps; returns where these hang. */
export function appendLampPost(m: Mesher, foot: Vec3, top: number, dx: number, dz: number, reach: number, arms: 1 | 2 = 1): Vec3[] {
  const [x, y, z] = foot;
  m.beam([x, y, z], [x, top, z], 0.14, POST);
  return (arms === 2 ? [1, -1] : [1]).map((s): Vec3 => {
    const end: Vec3 = [x + dx * reach * s, top + 0.25, z + dz * reach * s];
    m.beam([x, top - 0.05, z], end, 0.09, POST);
    m.beam([end[0] - dx * 0.35 * s, end[1], end[2] - dz * 0.35 * s], [end[0] + dx * 0.25 * s, end[1], end[2] + dz * 0.25 * s], 0.2, POST);
    return [end[0], end[1] - 0.2, end[2]];
  });
}

/** Tells whether the river, at the height `level`, is within 40 m of a place. */
export function nearWater(groundAt: (x: number, z: number) => number, level: number): (x: number, z: number) => boolean {
  return (x, z) => {
    for (const r of [0, 20, 40]) for (let k = 0; k < (r ? 8 : 1); k++) if (groundAt(x + r * Math.cos(k * 0.785), z + r * Math.sin(k * 0.785)) < level - 0.3) return true;
    return false;
  };
}

/** Tells whether a house stands within about 60 m. */
export function homesNear(buildings: ReadonlyArray<{ rings: Float32Array[] }>): (x: number, z: number) => boolean {
  const SIZE = 40;
  const cells = new Set<string>();
  for (const b of buildings) cells.add(`${Math.floor(b.rings[0][0] / SIZE)}_${Math.floor(b.rings[0][1] / SIZE)}`);
  return (x, z) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (cells.has(`${Math.floor(x / SIZE) + i}_${Math.floor(z / SIZE) + j}`)) return true;
    return false;
  };
}

export interface Lamp {
  at: Vec3;
  colour: LampColour;
  size: number;
  /** Its light can fall on the river. */
  water: boolean;
}

/** Collects all lamps that stand still. */
export class Lamps {
  readonly list: Lamp[] = [];
  /** Where the posts stand. */
  readonly feet: Vec3[] = [];
  private readonly posts = new Map<string, Mesher>();

  /** `wet` says whether the river is near a place, so that its light can fall on the water. */
  constructor(private readonly wet: (x: number, z: number) => boolean = () => true) {}

  add(at: Vec3, colour: LampColour, size: number): void {
    this.list.push({ at, colour, size, water: this.wet(at[0], at[2]) });
  }

  post(foot: Vec3, top: number, dx: number, dz: number, reach: number, arms: 1 | 2, colour: LampColour, size = 2.6): void {
    this.feet.push(foot);
    const key = `${Math.floor(foot[0] / 150)}_${Math.floor(foot[2] / 150)}`;
    const m = this.posts.get(key) ?? this.posts.set(key, new Mesher()).get(key)!;
    for (const at of appendLampPost(m, foot, top, dx, dz, reach, arms)) this.add(at, colour, size);
  }

  /** `onWater` shows the light of the lamps on water that has no mirror image (D8). */
  build(): { group: THREE.Group; onWater: THREE.Group } {
    const group = new THREE.Group();
    group.name = 'lamps';
    const onWater = new THREE.Group();
    group.add(onWater);
    const cells = new Map<string, Lamp[]>();
    for (const l of this.list) {
      const key = `${Math.floor(l.at[0] / CELL)}_${Math.floor(l.at[2] / CELL)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push(l);
    }
    const material = lampMaterial();
    const streaks = streakMaterial();
    const ranged = (into: THREE.Group, points: THREE.Points, range: number) => {
      points.geometry.computeBoundingSphere();
      const { center, radius } = points.geometry.boundingSphere!;
      const lod = new THREE.LOD();
      lod.position.copy(center);
      points.position.copy(center).negate();
      followPicture(points);
      lod.addLevel(points, 0);
      lod.addLevel(new THREE.Object3D(), range + radius);
      into.add(lod);
    };
    for (const list of cells.values()) {
      ranged(group, new THREE.Points(lampGeometry(list), material), LAMP_RANGE);
      const wet = list.filter((l) => l.water);
      if (wet.length === 0) continue;
      const points = new THREE.Points(lampGeometry(wet), streaks);
      // The light on the water is nearer than its lamp, so the box around the lamps says nothing.
      points.frustumCulled = false;
      ranged(onWater, points, 1600);
    }
    const metal = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const m of this.posts.values()) group.add(fineDetail(new THREE.Mesh(m.geometry(), metal), POST_RANGE));
    nightOnly(group);
    return { group, onWater };
  }
}
