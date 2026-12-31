import type { BridgeLayout } from './bridgeLayout.ts';
// Landmark buildings, church towers and bridge styles (add-linz-landmarks L2, L3, L6).
import { minAreaRect } from '../../../src/route/footprint.ts';
import {
  BRIDGE_STYLES,
  CHURCH_MODELS,
  LANDMARK_KINDS,
  SPIRES,
  type BridgeStyle,
  type ChurchModel,
  type Crossing,
  type LandmarkKind,
  type Spire,
  type Tower,
} from '../../../src/route/routeFormat.ts';
import type { Vec2 } from './geo.ts';

/** `tools/build-route/routes/<id>.landmarks.json`, hand-written per route. */
/** A tower at its measured place; the height counts from the ground beside it. */
export interface ListedTower {
  at: [number, number];
  size: number;
  height: number;
  spire: Spire;
  sides?: number;
  spacing?: number;
  roofHeight?: number;
  color?: string;
  roofColor?: string;
  plain?: boolean;
}

export interface LandmarkList {
  buildings: Array<{
    /** OSM element: "w<id>" for a way, "r<id>" for a relation. */
    osm: string;
    kind: Exclude<LandmarkKind, 'church'>;
    /** Wall height above the ground; default from the OSM tags. */
    height?: number;
    roofHeight?: number;
    /** Wall colour as "#rrggbb". */
    color?: string;
    roofColor?: string;
    towers?: ListedTower[];
    /** Corners of the high main block, [lat, lon]. */
    main?: Array<[number, number]>;
    params?: Record<string, number>;
  }>;
  /** Overrides for churches by OSM element (`light`: floodlit at night), and further buildings to draw as churches. `tower: 0` means no tower, `front: "east"` puts it at the east end. */
  churches: Record<
    string,
    { tower?: number; spire?: Spire; twin?: boolean; size?: number; front?: 'east'; color?: string; roofColor?: string; model?: ChurchModel; height?: number; roofHeight?: number; towers?: ListedTower[]; light?: 1 }
  >;
  /** Buildings to leave out: pieces of a landmark mapped a second time. */
  drop?: string[];
  /** Areas without plants, corners as [lat, lon]: overhanging walls and ramps that the laser scan shows like trees. */
  bare?: Array<Array<[number, number]>>;
  bridges: Array<{
    /** Exact crossing name, or every crossing within `radius` metres of `near` ([lat, lon]). */
    name?: string;
    near?: [number, number];
    radius?: number;
    style: BridgeStyle;
    /** Split the matched crossings into one structure per chain of connected ways. */
    split?: boolean;
    params?: Record<string, number>;
  }>;
  /** Known places of piers and pylons (fix-voest-piers). */
  layouts?: BridgeLayout[];
}

/** Checks the hand-written list, so a typo fails the build instead of drawing nothing. */
export function validateLandmarkList(list: LandmarkList): void {
  for (const b of list.buildings) {
    if (!/^[wr]\d+$/.test(b.osm)) throw new Error(`landmarks: bad OSM element "${b.osm}"`);
    if (!(LANDMARK_KINDS as readonly string[]).includes(b.kind) || (b.kind as string) === 'church') throw new Error(`landmarks: bad kind "${b.kind}" for ${b.osm}`);
    checkColours(b.osm, b);
  }
  for (const [osm, c] of Object.entries(list.churches)) {
    if (!/^[wr]\d+$/.test(osm)) throw new Error(`landmarks: bad OSM element "${osm}"`);
    if (c.spire && !(SPIRES as readonly string[]).includes(c.spire)) throw new Error(`landmarks: bad spire "${c.spire}" for ${osm}`);
    if (c.model && !(CHURCH_MODELS as readonly string[]).includes(c.model)) throw new Error(`landmarks: bad model "${c.model}" for ${osm}`);
    checkColours(osm, c);
  }
  for (const b of list.bridges) {
    if (!(BRIDGE_STYLES as readonly string[]).includes(b.style)) throw new Error(`landmarks: bad bridge style "${b.style}"`);
    if (!b.name && !b.near) throw new Error('landmarks: a bridge needs a name or a near point');
  }
}

function checkColours(osm: string, e: { color?: string; roofColor?: string; towers?: ListedTower[] }): void {
  for (const c of [e.color, e.roofColor, ...(e.towers ?? []).flatMap((t) => [t.color, t.roofColor])]) if (c) hexColour(c);
  for (const t of e.towers ?? []) if (!(SPIRES as readonly string[]).includes(t.spire)) throw new Error(`landmarks: bad spire "${t.spire}" for ${osm}`);
}

/** Puts listed towers in place, in line with the building; `base` is the height the building's own heights count from. */
export function placeListedTowers(
  towers: ListedTower[],
  outer: ArrayLike<number>,
  base: number,
  toLocal: (p: { lat: number; lon: number }) => Vec2,
  terrainAt: (p: Vec2) => number,
): Tower[] {
  const r = minAreaRect(outer);
  return towers.map(({ at, color, roofColor, height, spacing, ...rest }) => {
    const p = toLocal({ lat: at[0], lon: at[1] });
    // u points from the tower into the building.
    const s = (r.cx - p.x) * r.ux + (r.cz - p.z) * r.uz < 0 ? -1 : 1;
    return {
      x: round(p.x, 2),
      z: round(p.z, 2),
      ux: round(r.ux * s, 4),
      uz: round(r.uz * s, 4),
      ...rest,
      height: round(terrainAt(p) + height - base, 1),
      ...(spacing ? { twin: true, spacing } : {}),
      ...(color ? { color: hexColour(color) } : {}),
      ...(roofColor ? { roofColor: hexColour(roofColor) } : {}),
    };
  });
}

/** Building values that make a church landmark with a tower. */
export const CHURCH_BUILDINGS = new Set(['church', 'cathedral', 'chapel']);

/** Spire by OSM id when the list does not say: 50 % needle, 30 % onion, 20 % pyramid. */
export function defaultSpire(osmId: number): Spire {
  const h = (Math.imul(osmId, 2654435761) >>> 0) % 10;
  return h < 5 ? 'needle' : h < 8 ? 'onion' : 'pyramid';
}

/** Church wall height (eaves) from the footprint length, when OSM has no height. */
export function churchWallHeight(building: string, length: number): number {
  if (building === 'chapel') return clamp(length * 0.35, 4, 8);
  return clamp(length * 0.35, 8, building === 'cathedral' ? 25 : 18);
}

/** Tower height (tip above ground) from the footprint length (L3). */
export function towerHeight(building: string, length: number): number {
  if (building === 'chapel') return clamp(length * 1.2, 8, 18);
  const church = clamp(length * 1.4, 25, 60);
  return building === 'cathedral' ? church * 1.6 : church;
}

/**
 * Places a church tower at the west end of the footprint's minimum-area rectangle, centred across
 * its width (churches face east). Returns undefined when the override asks for no tower.
 */
export function placeTower(
  outer: ArrayLike<number>,
  building: string,
  osmId: number,
  override: LandmarkList['churches'][string] = {},
): Tower | undefined {
  if (override.tower === 0) return undefined;
  const r = minAreaRect(outer);
  const length = r.halfLength * 2;
  const width = r.halfWidth * 2;
  // u points from the west end into the nave.
  let [ux, uz] = [r.ux, r.uz];
  if (ux < 0 || (ux === 0 && uz < 0)) [ux, uz] = [-ux, -uz];
  if (override.front === 'east') [ux, uz] = [-ux, -uz];
  const twin = override.twin ?? false;
  const size = override.size ?? (twin ? Math.min(width * 0.3, 9) : Math.min(width * 0.45, 12, length * 0.4));
  const end = { x: r.cx - ux * r.halfLength, z: r.cz - uz * r.halfLength };
  const x = end.x + (ux * size) / 2;
  const z = end.z + (uz * size) / 2;
  const tower: Tower = {
    x: round(x, 2),
    z: round(z, 2),
    ux: round(ux, 4),
    uz: round(uz, 4),
    size: round(size, 2),
    height: round(override.tower ?? towerHeight(building, length), 1),
    spire: override.spire ?? defaultSpire(osmId),
  };
  if (twin) {
    tower.twin = true;
    tower.spacing = round(Math.max(size * 1.4, width - size), 2);
  }
  return tower;
}

/** Applies the list's bridge entries to the crossings: style, params and group (L6). */
export function styleCrossings(crossings: Crossing[], list: LandmarkList, toLocal: (p: { lat: number; lon: number }) => Vec2): number {
  let styled = 0;
  list.bridges.forEach((b, index) => {
    const centre = b.near ? toLocal({ lat: b.near[0], lon: b.near[1] }) : undefined;
    const radius = b.radius ?? 200;
    const matched = crossings.filter((c) => {
      if (c.style) return false;
      if (b.name) return c.name === b.name;
      return c.points.some(([x, z]) => Math.hypot(x - centre!.x, z - centre!.z) <= radius);
    });
    const groups = b.split ? connectedChains(matched) : [matched];
    groups.forEach((g, gi) => {
      for (const c of g) {
        c.style = b.style;
        c.group = `${index}.${gi}`;
        if (b.params) c.params = { ...b.params };
        styled++;
      }
    });
  });
  return styled;
}

/** Splits crossings into chains whose ways meet at an end point (within 3 m). */
export function connectedChains(crossings: Crossing[]): Crossing[][] {
  const parent = crossings.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const ends = (c: Crossing) => [c.points[0], c.points[c.points.length - 1]];
  for (let i = 0; i < crossings.length; i++) {
    for (let j = i + 1; j < crossings.length; j++) {
      const touch = ends(crossings[i]).some(([ax, az]) => ends(crossings[j]).some(([bx, bz]) => Math.hypot(ax - bx, az - bz) < 3));
      if (touch) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, Crossing[]>();
  crossings.forEach((c, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), c]);
  });
  return [...groups.values()];
}

/** "#rrggbb" to a 24-bit number. */
export function hexColour(value: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  if (!m) throw new Error(`landmarks: bad colour "${value}"`);
  return parseInt(m[1], 16);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
