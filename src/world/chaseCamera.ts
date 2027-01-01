import * as THREE from 'three';
import type { Pose } from '../route/route';

const DISTANCE_BEHIND = 14;
const HEIGHT = 5;
const LOOK_AHEAD = 12;
/** Seconds for the camera to catch up with a change of heading (bends). */
const TURN_TIME = 1.2;
/** Seconds for the camera to reach the place the user has chosen. */
const MOVE_TIME = 0.12;

/** Distance from the boat and angle above the water of the usual place. */
const USUAL = { yaw: 0, pitch: Math.atan2(HEIGHT, DISTANCE_BEHIND), distance: Math.hypot(DISTANCE_BEHIND, HEIGHT) };
const PITCH = [0.03, 1.45] as const;
const DISTANCE = [4, 70] as const;
/** The camera stays this far above water and ground, metres. */
const CLEARANCE = 0.7;

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Camera behind and above the boat that follows the route heading with a lag. The user can turn it around the boat,
 * raise it and move it nearer or further away.
 */
export class ChaseCamera {
  private heading: number | undefined;
  private readonly usual: typeof USUAL;
  private readonly now: typeof USUAL;
  private readonly wanted: typeof USUAL;

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly groundAt: (x: number, z: number) => number = () => -Infinity,
    /** How far the usual view is turned around the boat, radians, positive: to the left. */
    yaw = 0,
  ) {
    this.usual = { ...USUAL, yaw };
    this.now = { ...this.usual };
    this.wanted = { ...this.usual };
  }

  /** Turns the camera around the boat (radians, positive: the view turns left) and up. */
  orbit(yaw: number, pitch: number): void {
    this.wanted.yaw += yaw;
    this.wanted.pitch = clamp(this.wanted.pitch + pitch, PITCH);
  }

  /** Multiplies the distance from the boat. */
  zoom(factor: number): void {
    this.wanted.distance = clamp(this.wanted.distance * factor, DISTANCE);
  }

  /** Back to the usual place, the short way round. */
  reset(): void {
    this.now.yaw = wrap(this.now.yaw);
    Object.assign(this.wanted, this.usual);
  }

  update(pose: Pose, dt: number): void {
    if (this.heading === undefined) this.heading = pose.heading;
    // Shortest-angle lerp towards the boat heading.
    this.heading += wrap(pose.heading - this.heading) * (1 - Math.exp(-dt / TURN_TIME));
    const move = 1 - Math.exp(-dt / MOVE_TIME);
    for (const k of ['yaw', 'pitch', 'distance'] as const) this.now[k] += (this.wanted[k] - this.now[k]) * move;

    const { yaw, pitch, distance } = this.now;
    const dx = Math.sin(this.heading + yaw);
    const dz = Math.cos(this.heading + yaw);
    const behind = distance * Math.cos(pitch);
    const x = pose.x - dx * behind;
    const z = pose.z - dz * behind;
    const y = Math.max(pose.y + distance * Math.sin(pitch), pose.y + CLEARANCE, this.groundAt(x, z) + CLEARANCE);
    // From near or from above one looks at the boat itself rather than ahead of it.
    const ahead = LOOK_AHEAD * Math.min(1, behind / DISTANCE_BEHIND);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(pose.x + dx * ahead, pose.y + 1, pose.z + dz * ahead);
  }
}
