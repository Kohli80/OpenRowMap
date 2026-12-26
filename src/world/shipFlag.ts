import * as THREE from 'three';
import { SURFACE } from './surfaces';

// The flag at the stern of a ship, waving in the wind (repair-excursion-ship). The cloth keeps its length: each strip
// from the staff to the free end only turns, by waves that run outwards and grow on the way.

/** Foot of a staff that leans aft, and its size: 1 is a staff of 2.6 m. */
export interface FlagStaff {
  y: number;
  z: number;
  size: number;
}

type Point = [number, number, number];

/** A point of the staff: 0 is its foot, 1 its top. */
export const staffAt = ({ y, z, size }: FlagStaff, up: number): Point => [0, y + 2.6 * size * up, z - 0.6 * size * up];

/** Length and height of the cloth for size 1, metres. */
const LONG = 1.4;
const HIGH = 0.9;
/** Where the cloth is tied to the staff, as shares of it. */
const TOP = 0.96;
const BOTTOM = TOP - HIGH / Math.hypot(2.6, 0.6);
/** Strips from the staff to the free end, and rows: two for each of the three stripes. */
const STRIPS = 16;
const ROWS = 6;
/** Half the distance between the two sides of the cloth, metres. */
const THICK = 0.008;

/** The cloth at a time in seconds: points [strip][row] from the staff outwards and from the top down, in the ship's coordinates. */
export function flagCloth(staff: FlagStaff, time: number): Point[][] {
  const step = (LONG * staff.size) / STRIPS;
  // Gusts: the wind comes from the front and turns and slackens a little.
  const gust = 0.5 + 0.3 * Math.sin(time * 0.71) + 0.2 * Math.sin(time * 1.93 + 1);
  const swing = 0.16 * Math.sin(time * 0.53) + 0.09 * Math.sin(time * 1.37 + 2);
  const rows = Array.from({ length: ROWS + 1 }, (_, r) => {
    const down = r / ROWS;
    let [x, y, z] = staffAt(staff, TOP + (BOTTOM - TOP) * down);
    const line: Point[] = [[x, y, z]];
    for (let i = 0; i < STRIPS; i++) {
      const u = (i + 0.5) / STRIPS;
      const turn = swing + (0.2 + 0.65 * u) * Math.sin(7.5 * u - 8.5 * time + 0.9 * down) + 0.16 * u * Math.sin(13 * u - 12.7 * time - 1.4 * down);
      // The free end hangs lower, most when the wind slackens.
      const sag = (0.3 - 0.2 * gust) * u + 0.05 * u * Math.sin(5 * u - 6.1 * time);
      x += step * Math.cos(sag) * Math.sin(turn);
      y -= step * Math.sin(sag);
      z -= step * Math.cos(sag) * Math.cos(turn);
      line.push([x, y, z]);
    }
    return line;
  });
  return Array.from({ length: STRIPS + 1 }, (_, i) => rows.map((line) => line[i]));
}

const RED = new THREE.Color(0xb8242a);
const WHITE = new THREE.Color(0xeceae4);

export interface Flag {
  mesh: THREE.Mesh;
  /** Moves the cloth; time in seconds. */
  update(time: number): void;
}

/** Flag of Austria as a part of its ship, drawn with the ship's material. */
export function buildFlag(staff: FlagStaff, material: THREE.Material): Flag {
  // Two rows of points per stripe, so that the colours meet sharply; both sides of the cloth.
  const lines = [0, 1, 2].flatMap((stripe) => [0, 1, 2].map((k) => ({ row: stripe * 2 + k, color: stripe === 1 ? WHITE : RED })));
  const count = (STRIPS + 1) * lines.length;
  const position = new THREE.BufferAttribute(new Float32Array(count * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const colors: number[] = [];
  const index: number[] = [];
  for (const side of [0, 1]) for (let i = 0; i <= STRIPS; i++) lines.forEach(({ color }, l) => {
    colors.push(color.r, color.g, color.b);
    if (i === STRIPS || l % 3 === 2) return;
    const a = side * count + i * lines.length + l;
    const [b, c, d] = [a + lines.length, a + lines.length + 1, a + 1];
    if (side === 0) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('surface', new THREE.BufferAttribute(new Uint8Array(count * 2).fill(SURFACE.cloth), 1));
  geometry.setIndex(index);
  // Wherever the wind blows it, the cloth stays within its length of the staff.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(...staffAt(staff, (TOP + BOTTOM) / 2)), (LONG + HIGH / 2) * staff.size + 0.1);

  const [along, down, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const update = (time: number) => {
    const p = flagCloth(staff, time);
    for (let i = 0; i <= STRIPS; i++) lines.forEach(({ row }, l) => {
      const [i0, i1, r0, r1] = [Math.max(0, i - 1), Math.min(STRIPS, i + 1), Math.max(0, row - 1), Math.min(ROWS, row + 1)];
      along.set(...p[i1][row]).sub(n.set(...p[i0][row]));
      down.set(...p[i][r1]).sub(n.set(...p[i][r0]));
      n.crossVectors(along, down).normalize();
      const [x, y, z] = p[i][row];
      const v = i * lines.length + l;
      // Towards the front of the triangles of side 0, and the other way for side 1.
      for (const [at, s] of [[v, 1], [count + v, -1]]) {
        normal.setXYZ(at, s * n.x, s * n.y, s * n.z);
        position.setXYZ(at, x + s * n.x * THICK, y + s * n.y * THICK, z + s * n.z * THICK);
      }
    });
    position.needsUpdate = normal.needsUpdate = true;
  };
  update(0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'flag';
  return { mesh, update };
}
