import * as THREE from 'three';
import type { Pose } from '../route/route';

const DISTANCE_BEHIND = 14;
const HEIGHT = 5;
const LOOK_AHEAD = 12;
/** Seconds for the camera to catch up with a change of heading (bends). */
const TURN_TIME = 1.2;

/** Camera behind and above the boat that follows the route heading with a lag. */
export class ChaseCamera {
  private heading: number | undefined;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  update(pose: Pose, dt: number): void {
    if (this.heading === undefined) this.heading = pose.heading;
    // Shortest-angle lerp towards the boat heading.
    let diff = pose.heading - this.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.heading += diff * (1 - Math.exp(-dt / TURN_TIME));

    const dx = Math.sin(this.heading);
    const dz = Math.cos(this.heading);
    this.camera.position.set(pose.x - dx * DISTANCE_BEHIND, pose.y + HEIGHT, pose.z - dz * DISTANCE_BEHIND);
    this.camera.lookAt(pose.x + dx * LOOK_AHEAD, pose.y + 1, pose.z + dz * LOOK_AHEAD);
  }
}
