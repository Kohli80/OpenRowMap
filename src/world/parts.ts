import earcut from 'earcut';
import * as THREE from 'three';
import type { Steps } from '../breathe';
import { minAreaRect } from '../route/footprint';
import type { LoadedRoute } from '../route/route';
import { PART_SURFACES, type BuildingPart, type PartSurface } from '../route/routeFormat';
import { appendBarangaroo } from './barangaroo';
import { buildBelfast, isBelfast } from './belfast';
import { appendBullet, findBullets } from './bullet';
import { addWallGrid } from './facade';
import { hiddenIn, type Hidden } from './hiddenParts';
import { findLofts, loftQuads, orient, roundedNormals, type Loft } from './loft';
import { Mesher, type Ring, type Vec3 } from './mesher';
import { appendSkyline } from './skyline';
import { buildMuseumShips } from './museumShips';
import { appendOperaHouse } from './operaHouse';
import { SHADE_LAYER } from './shade';
import { SURFACE, addSurfaces } from './surfaces';
import { appendShaft, appendWalkieTalkie, isWalkieTalkie } from './walkieTalkie';
import { wingRoof } from './wingRoof';

// Detailed buildings from OSM building parts (add-london-test-route): walls, and the roof shapes of the
// Simple 3D Buildings scheme, merged into one mesh per surface and map tile.

/** Edge of the tiles the parts are merged by, metres, so tiles out of view are skipped. */
const TILE = 640;
/** Name of the tile for a tower whose shadow is thrown by a mesh of its own. */
const OWN_SHADE = 'own shade';
/** Domes over this radius get more steps and, like lead roofs, ribs. */
const BIG_DOME = 8;
/** Glass roofs steeper than this (rise over run) are facades, as on the Shard. */
const STEEP = 1.2;
/** Outlines with at least this many points may be round. */
const ROUND_POINTS = 10;
const ROUND_STEPS = 6;

const toRing = (flat: Float32Array): Ring => {
  const out: Ring = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
};

/** The part of a ring with lo <= d(x, z) <= hi, for a linear d given by its gradient (nx, nz) and offset. */
export function clipStrip(ring: Ring, nx: number, nz: number, lo: number, hi: number): Ring {
  const cut = (pts: Ring, sign: number, limit: number): Ring => {
    const out: Ring = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const da = sign * (a[0] * nx + a[1] * nz - limit);
      const db = sign * (b[0] * nx + b[1] * nz - limit);
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  };
  return cut(cut(ring, 1, lo), -1, hi);
}

/** A roof surface over rings, with a height per point. */
function surface(m: Mesher, rings: Ring[], height: (x: number, z: number) => number, color: THREE.Color): void {
  const flat: number[] = [];
  const holes: number[] = [];
  rings.forEach((ring, i) => {
    if (i > 0) holes.push(flat.length / 2);
    for (const [x, z] of ring) flat.push(x, z);
  });
  const tris = earcut(flat, holes, 2);
  for (let t = 0; t < tris.length; t += 3) {
    const p = [tris[t], tris[t + 1], tris[t + 2]].map((k): Vec3 => [flat[k * 2], height(flat[k * 2], flat[k * 2 + 1]), flat[k * 2 + 1]]);
    m.face(p, [0, 1, 0], color);
  }
}

/** True if the ring runs clockwise seen from above (x east, z south): its outside is then on the left. */
function clockwise(ring: Ring): boolean {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return area > 0;
}

/** Outlines filling less of their rectangle than this have wings. */
const WINGED = 0.8;

/** Whether a building has a courtyard or wings, so its roof cannot be its outline drawn smaller. */
function winged(rings: Ring[]): boolean {
  if (rings.length > 1) return true;
  const r = minAreaRect(rings[0].flat());
  const area = Math.abs(rings[0].reduce((s, [x, z], i) => s + x * rings[0][(i + 1) % rings[0].length][1] - rings[0][(i + 1) % rings[0].length][0] * z, 0)) / 2;
  return area < WINGED * 4 * r.halfLength * r.halfWidth;
}

/** Appends one part. `walls` takes the walls, `plain` the roof and the underside; `hidden`: what others cover. */
export function appendPart(part: BuildingPart, walls: Mesher, plain: Mesher, hidden?: Hidden): void {
  if (hidden?.twice) return;
  const p = hidden?.lift ? { ...part, top: part.top + hidden.lift } : part;
  const rings = p.rings.map(toRing);
  const outer = rings[0];
  const wall = new THREE.Color(p.wallColor);
  const roof = new THREE.Color(p.roofColor);
  const eave = Math.max(p.bottom, p.top - p.roofHeight);
  const rise = p.top - eave;

  // Roofs whose height depends only on the distance along one direction: a list of heights at positions.
  let nx = 0;
  let nz = 0;
  let profile: Array<[number, number]> | undefined;
  if (rise > 0.05 && (p.roof === 'skillion' || p.roof === 'gabled' || p.roof === 'round')) {
    if (p.direction >= 0) {
      nx = Math.sin((p.direction * Math.PI) / 180);
      nz = -Math.cos((p.direction * Math.PI) / 180);
    } else {
      const r = minAreaRect(p.rings[0]);
      // Across the longer side.
      [nx, nz] = [-r.uz, r.ux];
    }
    const d = outer.map(([x, z]) => x * nx + z * nz);
    const lo = Math.min(...d);
    const hi = Math.max(...d);
    if (hi - lo > 0.05) {
      if (p.roof === 'skillion') profile = [[lo, p.top], [hi, eave]];
      else if (p.roof === 'gabled') profile = [[lo, eave], [(lo + hi) / 2, p.top], [hi, eave]];
      else profile = Array.from({ length: ROUND_STEPS + 1 }, (_, i): [number, number] => {
        const a = (i / ROUND_STEPS) * Math.PI;
        return [(lo + hi) / 2 - ((hi - lo) / 2) * Math.cos(a), eave + rise * Math.sin(a)];
      });
    }
  }
  /** The roof is a leaning glass wall. */
  const steep = p.surface === 'glass' && profile?.length === 2 && rise > STEEP * (profile[1][0] - profile[0][0]);
  const heightAt = (x: number, z: number): number => {
    if (!profile) return eave;
    const d = x * nx + z * nz;
    let i = 1;
    while (i < profile.length - 1 && d > profile[i][0]) i++;
    const [d0, h0] = profile[i - 1];
    const [d1, h1] = profile[i];
    return h0 + (h1 - h0) * Math.min(1, Math.max(0, (d - d0) / (d1 - d0 || 1)));
  };

  // Walls, split where the roof profile bends.
  // These count heights from the ground, which is 1.5 m above the bottom of walls that stand on it.
  const foot = p.surface === 'classic' || p.surface === 'palace' || p.surface === 'strata' ? p.bottom + 1.5 : 0;
  rings.forEach((input, ri) => {
    const round = ri === 0 && input.length >= ROUND_POINTS;
    const ring = round ? orient(input) : input;
    /** Stretches of the wall along an edge that start at different heights. */
    const pieces = (i: number): Array<{ to: number; start: number }> => {
      if (!hidden) return [{ to: 1, start: p.bottom }];
      if (ring === input) return hidden.walls[ri][i];
      const back = hidden.walls[ri][(2 * ring.length - 2 - i) % ring.length];
      return back.map((_, k) => ({ to: k === back.length - 1 ? 1 : 1 - back[back.length - 2 - k].to, start: back[back.length - 1 - k].start }));
    };
    const flip = clockwise(ring) === (ri === 0);
    // Round walls: shaded without edges, with the pattern running around them.
    const rounded = round
      ? roundedNormals(ring.map(([ax, az], i): Vec3 => {
          const [bx, bz] = ring[(i + 1) % ring.length];
          const l = Math.hypot(bx - ax, bz - az) || 1;
          return [(bz - az) / l, 0, -(bx - ax) / l];
        }))
      : undefined;
    let run = 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      const before = run;
      run += len;
      if (len < 1e-3) continue;
      const out: Vec3 = flip ? [(bz - az) / len, 0, -(bx - ax) / len] : [-(bz - az) / len, 0, (bx - ax) / len];
      const along = pieces(i);
      const cuts = [0, ...along.map((q) => q.to)];
      if (profile && profile.length > 2) {
        const da = ax * nx + az * nz;
        const db = bx * nx + bz * nz;
        for (const [d] of profile.slice(1, -1)) {
          const t = (d - da) / (db - da || 1e-9);
          if (t > 1e-4 && t < 1 - 1e-4) cuts.push(t);
        }
      }
      cuts.sort((a, b) => a - b);
      for (let k = 1; k < cuts.length; k++) {
        const P = (t: number): [number, number] => [ax + (bx - ax) * t, az + (bz - az) * t];
        const [x0, z0] = P(cuts[k - 1]);
        const [x1, z1] = P(cuts[k]);
        const [h0, h1] = [heightAt(x0, z0), heightAt(x1, z1)];
        const { start } = along.find((q) => q.to >= cuts[k] - 1e-9)!;
        if (Math.max(h0, h1) - start < 0.002) continue;
        const from = Math.min(h0, h1) < start ? p.bottom : start;
        const pts: Vec3[] = [[x0, from, z0], [x1, from, z1]];
        if (h1 > from + 1e-3) pts.push([x1, h1, z1]);
        if (h0 > from + 1e-3) pts.push([x0, h0, z0]);
        if (pts.length < 3) continue;
        const share = (q: Vec3) => Math.hypot(q[0] - ax, q[2] - az) / len;
        const grid = pts.map((q): [number, number] => [rounded ? before + share(q) * len : -out[2] * q[0] + out[0] * q[2], q[1] - foot]);
        walls.face(pts, out, wall, rounded && pts.map((q) => rounded[i][share(q) < 0.5 ? 0 : 1]), grid);
      }
    }
  });

  let cx = 0;
  let cz = 0;
  for (const [x, z] of outer) {
    cx += x / outer.length;
    cz += z / outer.length;
  }
  const scaled = (f: number): Ring => outer.map(([x, z]) => [cx + (x - cx) * f, cz + (z - cz) * f]);
  /** Sloping faces between the outline scaled by f0 at y0 and by f1 at y1. */
  const skirt = (f0: number, y0: number, f1: number, y1: number) => {
    const a = scaled(f0);
    const b = scaled(f1);
    const side = clockwise(outer) ? 1 : -1;
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      const facing: Vec3 = [side * (a[j][1] - a[i][1]), 0, -side * (a[j][0] - a[i][0])];
      const pts: Vec3[] = [[a[i][0], y0, a[i][1]], [a[j][0], y0, a[j][1]]];
      if (f1 < 1e-3) pts.push([cx, y1, cz]);
      else pts.push([b[j][0], y1, b[j][1]], [b[i][0], y1, b[i][1]]);
      plain.face(pts, facing, roof);
    }
  };
  if (profile) {
    for (let k = 1; k < profile.length; k++) {
      if (profile.length === 2) surface(steep ? walls : plain, rings, heightAt, steep ? wall : roof);
      else {
        const strip = clipStrip(outer, nx, nz, profile[k - 1][0], profile[k][0]);
        if (strip.length >= 3) surface(plain, [strip], heightAt, roof);
      }
    }
  } else if (rise > 0.05 && p.roof === 'pyramidal') skirt(1, eave, 0, p.top);
  else if (rise > 0.05 && p.roof === 'dome') {
    const radius = Math.max(...outer.map(([x, z]) => Math.hypot(x - cx, z - cz)));
    const big = radius > BIG_DOME && outer.length >= ROUND_POINTS;
    const steps = big ? 12 : 6;
    // Glass domes are glass, without the ribs of a lead roof.
    const glazed = p.surface === 'glass';
    // Smooth like an ellipsoid if the outline is round, else in flat strips.
    const at = (i: number, a: number): Vec3 => [cx + (outer[i][0] - cx) * Math.cos(a), eave + rise * Math.sin(a), cz + (outer[i][1] - cz) * Math.cos(a)];
    const normal = (i: number, a: number): Vec3 => {
      const [dx, dz] = [outer[i][0] - cx, outer[i][1] - cz];
      const r = Math.hypot(dx, dz) || 1;
      const v: Vec3 = [((dx / r) * Math.cos(a)) / r, Math.sin(a) / rise, ((dz / r) * Math.cos(a)) / r];
      const l = Math.hypot(...v);
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    for (let k = 0; k < steps; k++) {
      const [a0, a1] = [(k / steps) * (Math.PI / 2), ((k + 1) / steps) * (Math.PI / 2)];
      for (let i = 0; i < outer.length; i++) {
        const j = (i + 1) % outer.length;
        const pts = k === steps - 1 ? [at(i, a0), at(j, a0), at(i, a1)] : [at(i, a0), at(j, a0), at(j, a1), at(i, a1)];
        const facing: Vec3 = [normal(i, a0)[0] + normal(j, a0)[0], normal(i, a0)[1] + 0.01, normal(i, a0)[2] + normal(j, a0)[2]];
        const smooth = k === steps - 1 ? [normal(i, a0), normal(j, a0), normal(i, a1)] : [normal(i, a0), normal(j, a0), normal(j, a1), normal(i, a1)];
        const around = (q: Vec3, n: number): [number, number] => [(n / outer.length) * 2 * Math.PI * radius, q[1]];
        const grid = pts.map((q, n) => around(q, n === 1 || (n === 2 && pts.length === 4) ? i + 1 : i));
        (glazed ? walls : plain).face(pts, facing, glazed ? wall : roof, outer.length >= ROUND_POINTS ? smooth : undefined, glazed ? grid : undefined);
        if (big && !glazed && k < steps - 1) plain.beam(at(i, a0), at(i, a1), 0.45, roof);
      }
    }
  } else if (rise > 0.05 && (p.roof === 'mansard' || p.roof === 'hipped') && winged(rings)) {
    wingRoof(plain, rings, eave, rise, roof, p.roof === 'mansard' ? 2.2 : 0.9);
  } else if (rise > 0.05 && (p.roof === 'mansard' || p.roof === 'hipped')) {
    // About 45 degrees, also on large blocks.
    const f = Math.max(p.roof === 'mansard' ? 0.8 : 0.45, 1 - (rise * 1.1) / Math.max(1, minAreaRect(p.rings[0]).halfWidth));
    skirt(1, eave, f, p.top);
    plain.cap([scaled(f)], p.top, roof);
  } else if (!hidden?.top) plain.cap(rings, eave, roof);
  if (hidden?.underside) plain.cap(rings, p.bottom, wall, false);
}

/** Appends a pile of slices as one smooth skin with a lid. */
export function appendLoft(loft: Loft, walls: Mesher, plain: Mesher): void {
  const top = loft.parts[loft.parts.length - 1];
  const color = new THREE.Color(loft.parts[0].wallColor);
  for (const q of loftQuads(loft)) walls.face(q.points, q.normals[0], color, q.normals, q.grid);
  plain.cap([loft.rings[loft.rings.length - 1]], top.top, new THREE.Color(top.roofColor));
}

export interface Parts {
  group: THREE.Group;
  triangles: number;
}

/** Builds the detailed buildings as merged meshes, one per surface and tile. */
export function* buildParts(route: Pick<LoadedRoute, 'parts'> & { meta?: Pick<LoadedRoute['meta'], 'models'> }): Steps<Parts> {
  const group = new THREE.Group();
  group.name = 'parts';
  if (route.parts.length === 0 && !route.meta?.models) return { group, triangles: 0 };
  let triangles = 0;
  const materials = {} as Record<PartSurface, THREE.Material>;
  for (const kind of PART_SURFACES) {
    const m = kind === 'glass' ? new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0x8899aa }) : new THREE.MeshLambertMaterial({ vertexColors: true });
    if (kind !== 'plain') addWallGrid(m, kind);
    if (kind !== 'glass') addSurfaces(m);
    materials[kind] = m;
  }
  const tiles = new Map<string, Record<PartSurface, Mesher>>();
  const tileNamed = (key: string) => {
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { plain: new Mesher(), glass: new Mesher(), windows: new Mesher(), gothic: new Mesher(), classic: new Mesher(), palace: new Mesher(), strata: new Mesher() }));
    return t;
  };
  const tileOf = (p: BuildingPart, key = `${Math.floor(p.rings[0][0] / TILE)}_${Math.floor(p.rings[0][1] / TILE)}`) => tileNamed(key);
  const tower = route.parts.filter(isWalkieTalkie);
  const parts = route.parts.filter((p) => !isBelfast(p) && !isWalkieTalkie(p));
  yield;
  const bullets = findBullets(parts);
  yield;
  const joined = new Set(bullets.flatMap((b) => b.parts));
  const lofts = findLofts(parts.filter((p) => !joined.has(p)));
  for (const l of lofts) for (const p of [...l.parts, ...l.fillers]) joined.add(p);
  yield;
  for (const b of bullets) {
    appendBullet(b, tileOf(b.parts[0]).glass, tileOf(b.parts[0]).plain);
    yield;
  }
  for (const l of lofts) {
    appendLoft(l, tileOf(l.parts[0])[l.parts[0].surface], tileOf(l.parts[0]).plain);
    yield;
  }
  const single = parts.filter((p) => !joined.has(p));
  const hidden = hiddenIn(single);
  yield;
  for (const p of single) {
    appendPart(p, tileOf(p)[p.surface], tileOf(p).plain, hidden(p));
    yield;
  }
  if (tower.length) {
    const own = tileOf(tower[0], OWN_SHADE);
    appendWalkieTalkie(own.glass, own.plain);
    const shaft = new Mesher();
    appendShaft(shaft);
    const mesh = new THREE.Mesh(shaft.geometry(false, SURFACE.stone), materials.plain);
    mesh.matrixAutoUpdate = false;
    mesh.layers.set(SHADE_LAYER);
    group.add(mesh);
    yield;
  }
  if (route.meta?.models?.includes('operaHouse')) {
    const glass = new Mesher();
    appendOperaHouse(tileNamed('opera house').plain, glass);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    addWallGrid(material, 'mullions');
    const mesh = new THREE.Mesh(glass.geometry(true), material);
    mesh.matrixAutoUpdate = false;
    mesh.userData.tile = 'opera house';
    group.add(mesh);
    triangles += glass.indices.length / 3;
    yield;
  }
  if (route.meta?.models?.includes('barangaroo')) {
    const { plain, glass } = tileNamed('barangaroo');
    appendBarangaroo(glass, plain);
    yield;
  }
  if (route.meta?.models?.includes('skyline')) {
    const { plain, glass, windows } = tileNamed('skyline');
    appendSkyline(glass, windows, plain);
    yield;
  }
  if (route.parts.some(isBelfast)) {
    const ship = buildBelfast();
    group.add(ship);
    triangles += ship.geometry.index!.count / 3;
  }
  if (route.meta?.models?.includes('museumShips')) {
    for (const ship of buildMuseumShips()) {
      group.add(ship);
      triangles += ship.geometry.index!.count / 3;
    }
    yield;
  }
  for (const [key, t] of tiles) {
    for (const kind of PART_SURFACES) {
      yield;
      if (t[kind].indices.length === 0) continue;
      const mesh = new THREE.Mesh(t[kind].geometry(kind !== 'plain', SURFACE.stone), materials[kind]);
      mesh.matrixAutoUpdate = false;
      mesh.userData.tile = key;
      mesh.userData.noShade = key === OWN_SHADE;
      group.add(mesh);
      triangles += t[kind].indices.length / 3;
    }
  }
  return { group, triangles };
}
