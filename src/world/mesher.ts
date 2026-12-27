import earcut from 'earcut';
import * as THREE from 'three';
import { SURFACE, surfaceOf } from './surfaces';

export type Vec3 = [number, number, number];
export type Ring = Array<[number, number]>;

/** True if (x, z) lies inside the ring (even-odd rule). */
export function insideRing(x: number, z: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

/**
 * Collects flat-shaded, vertex-coloured faces for one merged mesh (add-linz-landmarks L5, L6).
 * Every face gets its own vertices, so normals stay sharp at the edges.
 */
export class Mesher {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  /** Per vertex: metres along the wall and height, for the facade patterns (addWallGrid). */
  readonly grid: number[] = [];
  /** Surface of the faces added from now on; -1 leaves it to their colour. */
  surface = -1;
  private readonly surfaces: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  /**
   * A convex polygon (3 or more points, in order), wound so its front faces along `facing`. `normals` per point
   * make it look curved; `grid` places the facade pattern, by default measured from the world origin.
   */
  face(pts: Vec3[], facing: Vec3, color: THREE.Color, normals?: Vec3[], grid?: Array<[number, number]>): void {
    const [a, b, c] = pts;
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const flip = nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
    if (flip) [nx, ny, nz] = [-nx, -ny, -nz];
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    const v0 = this.vertexCount;
    const across = Math.hypot(nx, nz) || 1;
    pts.forEach((p, i) => {
      this.positions.push(p[0], p[1], p[2]);
      if (normals) this.normals.push(...normals[i]);
      else this.normals.push(nx / len, ny / len, nz / len);
      this.colors.push(color.r, color.g, color.b);
      this.surfaces.push(this.surface);
      if (grid) this.grid.push(...grid[i]);
      else this.grid.push((-nz * p[0] + nx * p[2]) / across, p[1]);
    });
    for (let k = 1; k + 1 < pts.length; k++) {
      if (flip) this.indices.push(v0, v0 + k + 1, v0 + k);
      else this.indices.push(v0, v0 + k, v0 + k + 1);
    }
  }

  /** Vertical walls from y0 to y1 along every edge of the rings, facing out of the solid. */
  walls(rings: Ring[], y0: number, y1: number, color: THREE.Color): void {
    rings.forEach((ring, ri) => {
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[(i + 1) % ring.length];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) continue;
        let nx = (bz - az) / len;
        let nz = -(bx - ax) / len;
        const into = insideRing((ax + bx) / 2 + nx * 0.05, (az + bz) / 2 + nz * 0.05, ring);
        if (ri === 0 ? into : !into) [nx, nz] = [-nx, -nz];
        this.face([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [nx, 0, nz], color);
      }
    });
  }

  /** A horizontal cap over the rings (first outer, the rest holes) at height y, facing up or down. */
  cap(rings: Ring[], y: number, color: THREE.Color, up = true): void {
    const flat: number[] = [];
    const holes: number[] = [];
    rings.forEach((ring, i) => {
      if (i > 0) holes.push(flat.length / 2);
      for (const [x, z] of ring) flat.push(x, z);
    });
    const tris = earcut(flat, holes, 2);
    for (let t = 0; t < tris.length; t += 3) {
      const p = [tris[t], tris[t + 1], tris[t + 2]].map((k): Vec3 => [flat[k * 2], y, flat[k * 2 + 1]]);
      this.face(p, [0, up ? 1 : -1, 0], color);
    }
  }

  /** A prism: walls plus top cap (and bottom cap if `bottom`). */
  prism(rings: Ring[], y0: number, y1: number, wall: THREE.Color, top: THREE.Color, bottom = false): void {
    this.walls(rings, y0, y1, wall);
    this.cap(rings, y1, top, true);
    if (bottom) this.cap(rings, y0, wall, false);
  }

  /**
   * A box given by its centre on the ground plane, its axis (unit ux, uz), length along the axis,
   * width across, and bottom and top heights.
   */
  box(cx: number, cz: number, ux: number, uz: number, length: number, width: number, y0: number, y1: number, color: THREE.Color): void {
    const hl = length / 2;
    const hw = width / 2;
    const corner = (u: number, v: number): [number, number] => [cx + u * ux - v * uz, cz + u * uz + v * ux];
    this.prism([[corner(-hl, -hw), corner(hl, -hw), corner(hl, hw), corner(-hl, hw)]], y0, y1, color, color, true);
  }

  /** A straight beam of square section `size` between two points in 3D; without `ends` where both are hidden in something. */
  beam(a: Vec3, b: Vec3, size: number, color: THREE.Color, ends = true): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    if (len < 1e-3) return;
    d.divideScalar(len);
    // Two unit vectors across the beam.
    const ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const s = new THREE.Vector3().crossVectors(d, ref).normalize().multiplyScalar(size / 2);
    const t = new THREE.Vector3().crossVectors(d, s).normalize().multiplyScalar(size / 2);
    const at = (p: Vec3, u: number, v: number): Vec3 => [p[0] + s.x * u + t.x * v, p[1] + s.y * u + t.y * v, p[2] + s.z * u + t.z * v];
    const sides: Array<[number, number, number, number]> = [
      [1, 1, 1, -1],
      [1, -1, -1, -1],
      [-1, -1, -1, 1],
      [-1, 1, 1, 1],
    ];
    for (const [u1, v1, u2, v2] of sides) {
      const mid = [(u1 + u2) / 2, (v1 + v2) / 2];
      const facing: Vec3 = [s.x * mid[0] + t.x * mid[1], s.y * mid[0] + t.y * mid[1], s.z * mid[0] + t.z * mid[1]];
      this.face([at(a, u1, v1), at(b, u1, v1), at(b, u2, v2), at(a, u2, v2)], facing, color);
    }
    if (!ends) return;
    this.face([at(a, 1, 1), at(a, 1, -1), at(a, -1, -1), at(a, -1, 1)], [-d.x, -d.y, -d.z], color);
    this.face([at(b, 1, 1), at(b, 1, -1), at(b, -1, -1), at(b, -1, 1)], [d.x, d.y, d.z], color);
  }

  /**
   * A solid of revolution around a vertical axis at (cx, cz): `profile` is [height above y0, radius]
   * from bottom to top, `segments` facets around, shaded as a round body if `smooth`. Used for onion domes and spires.
   */
  lathe(cx: number, cz: number, y0: number, profile: Array<[number, number]>, segments: number, color: THREE.Color, angle = 0, smooth = false): void {
    // Slope of the profile at each point, as an outward and an upward part.
    const slopes = profile.map((_, i): [number, number] => {
      const [a, b] = [profile[Math.max(0, i - 1)], profile[Math.min(profile.length - 1, i + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (a[1] - b[1]) / l];
    });
    for (let k = 0; k < segments; k++) {
      const a0 = angle + (k / segments) * Math.PI * 2;
      const a1 = angle + ((k + 1) / segments) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      for (let i = 0; i + 1 < profile.length; i++) {
        const [h0, r0] = profile[i];
        const [h1, r1] = profile[i + 1];
        const p = (h: number, r: number, a: number): Vec3 => [cx + Math.cos(a) * r, y0 + h, cz + Math.sin(a) * r];
        // Outward facing, tilted by the slope of the profile.
        const facing: Vec3 = [Math.cos(am) * (h1 - h0), r0 - r1, Math.sin(am) * (h1 - h0)];
        if (Math.abs(facing[0]) + Math.abs(facing[1]) + Math.abs(facing[2]) < 1e-9) continue;
        const pts: Vec3[] = r0 < 1e-6 ? [p(h0, 0, am), p(h1, r1, a1), p(h1, r1, a0)] : r1 < 1e-6 ? [p(h0, r0, a0), p(h0, r0, a1), p(h1, 0, am)] : [p(h0, r0, a0), p(h0, r0, a1), p(h1, r1, a1), p(h1, r1, a0)];
        if (!smooth) {
          this.face(pts, facing, color);
          continue;
        }
        const n = (k2: number, a: number): Vec3 => [Math.cos(a) * slopes[k2][0], slopes[k2][1], Math.sin(a) * slopes[k2][0]];
        this.face(pts, facing, color, r0 < 1e-6 ? [n(i, am), n(i + 1, a1), n(i + 1, a0)] : r1 < 1e-6 ? [n(i, a0), n(i, a1), n(i + 1, am)] : [n(i, a0), n(i, a1), n(i + 1, a1), n(i + 1, a0)]);
      }
    }
  }

  /**
   * `withGrid` for materials with a facade pattern (addWallGrid). Each face gets a surface by its colour (surfaceOf);
   * `masonry` is that of its light walls, `deck` for ships.
   */
  geometry(withGrid = false, masonry: number = SURFACE.concrete, deck = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    const surfaces = new Uint8Array(this.vertexCount);
    let guess = -1;
    for (let v = 0; v < surfaces.length; v++) {
      const [r, g2, b] = [this.colors[v * 3], this.colors[v * 3 + 1], this.colors[v * 3 + 2]];
      const same = v > 0 && r === this.colors[v * 3 - 3] && g2 === this.colors[v * 3 - 2] && b === this.colors[v * 3 - 1];
      if (!same) guess = surfaceOf({ r, g: g2, b }, masonry, deck);
      surfaces[v] = this.surfaces[v] < 0 ? guess : this.surfaces[v];
    }
    g.setAttribute('surface', new THREE.BufferAttribute(surfaces, 1));
    if (withGrid) g.setAttribute('wallGrid', new THREE.Float32BufferAttribute(this.grid, 2));
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return g;
  }
}
