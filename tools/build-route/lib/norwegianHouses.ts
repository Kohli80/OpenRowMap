// Houses as they stand in western Norway: timber, painted white, red or ochre, dark cabins, slate and turf on the roofs.
import { minAreaRect, ringArea } from '../../../src/route/footprint.ts';
import type { Building, BuildingPart } from '../../../src/route/routeFormat.ts';
import { buildingHeight, buildingKind, chooseRoof, parseColour, placeOnTerrain, storeyCount } from './buildings.ts';
import type { Vec2 } from './geo.ts';
import { makePart } from './parts.ts';

const HOUSES = [0xe9e7df, 0xeae6da, 0xe4e2dc, 0xe9e7df, 0xd6bf90, 0xc6ab78, 0x8c3b2e, 0x9aa7a6, 0xb9b7ae, 0x6d5a49];
const CABINS = [0x5b4636, 0x6a4f3a, 0x4c4038, 0x7c5a3c, 0x8a3a2c, 0x5f554a, 0x7a6a58];
const FARM = [0x8c3528, 0x93402f, 0x7f756a, 0x8a8176, 0xe2dfd6, 0x6f5c4a];
const ROOFS = ['#4c4f53', '#55585b', '#3f4246', '#6a6d6f', '#7a4a3a', '#5b4a42'];
const TURF = '#66783c';

const pick = <T>(list: T[], id: number, salt = 0) => list[((Math.imul(id + salt * 7919, 2654435761) >>> 0) >>> 8) % list.length];
const flat = (r: Vec2[]) => r.flatMap((p) => [p.x, p.z]);

export interface Piece {
  /** Middle, metres along and across the main axis. */
  at: [u: number, v: number];
  size: [along: number, across: number];
  from: number;
  to: number;
  /** 4 (default) for a block, more for a round or many-sided one of diameter `size[0]`. */
  sides?: number;
  roof?: string;
  roofHeight?: number;
  ridge?: 'u' | 'v';
  color: string;
  roofColor?: string;
  look?: 'plain' | 'windows' | 'glass';
}

export interface Sight {
  /** OSM way whose smallest rectangle gives the place and the axis; it is not drawn itself. */
  on?: number;
  /** More ways that these pieces replace. */
  also?: number[];
  /** Or a place, and the compass bearing of the main axis. */
  at?: [lat: number, lon: number];
  bearing?: number;
  /** Turns the axis taken from `on` by 180 degrees. */
  turn?: boolean;
  /** Metres above sea level; by default the lowest ground under the pieces. */
  ground?: number;
  parts: Piece[];
}

export interface FjordSights {
  sights?: Sight[];
  /** Tags that replace the mapped ones, by OSM way. */
  tags?: Record<string, Record<string, string>>;
}

export interface Look {
  /** Drawn from hand-made pieces instead. */
  part: boolean;
  roofColor: string;
  building(rings: Vec2[][], measured: number | undefined, terrainAt: (p: Vec2) => number): Building | undefined;
}

export function fjordBuilding(id: number, mapped: Record<string, string>, outline: Vec2[][], def: FjordSights = {}): Look {
  const tags: Record<string, string> = { ...mapped, ...def.tags?.[`w${id}`] };
  const type = tags.building;
  const cabin = ['cabin', 'hut', 'service', 'shed'].includes(type);
  const farm = ['barn', 'farm_auxiliary', 'boathouse', 'garage', 'garages', 'warehouse'].includes(type);
  const roofColor = tags['roof:colour'] ?? (tags['roof:material'] === 'grass' ? TURF : cabin && pick([0, 1, 2], id, 5) === 0 ? TURF : pick(ROOFS, id, 1));
  return {
    part: !!def.sights?.some((s) => s.on === id || s.also?.includes(id)),
    roofColor,
    building(rings, measured, terrainAt) {
      const outer = flat(outline[0]);
      const r = minAreaRect(outer);
      const area = ringArea(outer);
      if (area < 5) return undefined;
      const full = area / (4 * r.halfLength * r.halfWidth) > 0.72;
      const height = measured ?? (tags.height || tags['building:levels'] ? buildingHeight(tags) : cabin ? 4.2 : farm ? 5.5 : Math.min(9, 5 + area / 60));
      const choice = chooseRoof({ ...tags, ...(tags['roof:shape'] || !full || area > 900 ? {} : { 'roof:shape': 'gabled' }), height: String(height) }, outer, height);
      const { base, top } = placeOnTerrain(rings[0], choice.height, terrainAt);
      const kind = buildingKind(tags);
      return {
        base, top,
        kind: kind === 'other' ? 'house' : kind === 'industrial' ? 'small' : kind,
        levels: storeyCount(tags, choice.height - choice.roofHeight),
        roof: choice.roof,
        roofHeight: Math.round(choice.roofHeight * 10) / 10,
        color: parseColour(tags['building:colour']) ?? pick(cabin ? CABINS : farm ? FARM : HOUSES, id),
        rings: rings.map((ring) => new Float32Array(ring.flatMap((p) => [Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100]))),
      };
    },
  };
}

/** The sights made of single pieces. */
export function fjordParts(def: FjordSights, shapes: Map<number, { rings: Vec2[][] }>, terrainAt: (p: Vec2) => number, local: (p: [number, number]) => Vec2): BuildingPart[] {
  const out: BuildingPart[] = [];
  for (const s of def.sights ?? []) {
    let [cx, cz, ux, uz] = [0, 0, 1, 0];
    if (s.on !== undefined) {
      const shape = shapes.get(s.on);
      if (!shape) throw new Error(`way ${s.on} not found`);
      const r = minAreaRect(flat(shape.rings[0]));
      [cx, cz, ux, uz] = s.turn ? [r.cx, r.cz, -r.ux, -r.uz] : [r.cx, r.cz, r.ux, r.uz];
    } else if (s.at) {
      const p = local(s.at);
      const b = ((s.bearing ?? 0) * Math.PI) / 180;
      [cx, cz, ux, uz] = [p.x, p.z, Math.sin(b), -Math.cos(b)];
    }
    const place = (u: number, v: number): Vec2 => ({ x: cx + u * ux - v * uz, z: cz + u * uz + v * ux });
    const rings = s.parts.map((p) => {
      const n = p.sides ?? 4;
      const [hu, hv] = [p.size[0] / 2, p.size[1] / 2];
      return n === 4
        ? [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([u, v]) => place(p.at[0] + u, p.at[1] + v))
        : Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * 2 * Math.PI).map((a) => place(p.at[0] + (Math.cos(a) * hu) / Math.cos(Math.PI / n), p.at[1] + (Math.sin(a) * hv) / Math.cos(Math.PI / n)));
    });
    const under = rings.filter((_, i) => s.parts[i].from <= 0).flat().map(terrainAt);
    const ground = s.ground ?? Math.min(...under) + 0.35 * (Math.max(...under) - Math.min(...under));
    s.parts.forEach((p, i) => {
      const [nx, nz] = p.ridge === 'v' ? [ux, uz] : [-uz, ux];
      const part = makePart(
        {
          height: String(p.to),
          ...(p.from > 0 ? { min_height: String(p.from) } : {}),
          'building:colour': p.color,
          'roof:colour': p.roofColor ?? p.color,
          ...(p.roof ? { 'roof:shape': p.roof, 'roof:height': String(p.roofHeight ?? 3), ...((p.sides ?? 4) === 4 && p.roof !== 'pyramidal' && p.roof !== 'hipped' ? { 'roof:direction': String((Math.atan2(nx, -nz) * 180) / Math.PI + 360) } : {}) } : {}),
          ...(p.look === 'glass' ? { 'building:material': 'glass' } : {}),
        },
        [rings[i]],
        { parent: {}, ground, footing: Math.min(ground - 1.5, ...under) - 1, look: p.look === 'windows' || p.look === 'glass' ? 'auto' : 'plain' },
      );
      // The colours were taken from photographs, so they stay as they are.
      const colours = { wallColor: parseColour(p.color) ?? 0xffffff, roofColor: parseColour(p.roofColor ?? p.color) ?? 0xffffff };
      if (part) out.push({ ...part, ...colours, ...(p.look === 'glass' ? { surface: 'glass' as const } : {}) });
    });
  }
  return out;
}
