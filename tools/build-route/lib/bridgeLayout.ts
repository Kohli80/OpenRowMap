import type { Crossing } from '../../../src/route/routeFormat.ts';
import type { Vec2 } from './geo.ts';

/** Known places of piers and pylons of bridges side by side (fix-voest-piers), in metres along and across their axis. */
export interface BridgeLayout {
  /** Two points [lat, lon] on the axis; distances count from the first. */
  axis: [[number, number], [number, number]];
  /** Bridges belong to it from `from` to `to` along the axis and up to `reach` across it. */
  from: number;
  to: number;
  reach: number;
  /** Rows of piers; `outside`: only under decks further than this from the axis. */
  piers: Array<{ at: number; outside?: number }>;
  /** Pylons with one plane of parallel cables: heights over the deck of its top and of the uppermost cable, reach of that cable in both directions. */
  masts: Array<{ name: string; at: number; across: number; height: number; cable: number; towardsStart: number; towardsEnd: number; cables: number; thick: number }>;
  /** Widths by name, where the usual ones do not fit. */
  widths?: Record<string, number>;
}

/** Decks closer together than this rest on the same pier, metres. */
const SHARED = 5;
const DECK_THICKNESS = 1.6;
const round = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;

/** Gives the bridges of a layout exactly its piers and pylons. Returns how many bridges belong to it. */
export function applyLayout(bridges: Crossing[], layout: BridgeLayout, toLocal: (p: { lat: number; lon: number }) => Vec2): number {
  const [a, b] = layout.axis.map(([lat, lon]) => toLocal({ lat, lon }));
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const [ux, uz] = [(b.x - a.x) / len, (b.z - a.z) / len];
  const along = ([x, z]: readonly number[]) => (x - a.x) * ux + (z - a.z) * uz;
  const across = ([x, z]: readonly number[]) => -(x - a.x) * uz + (z - a.z) * ux;
  const inside = (p: readonly number[]) => along(p) > layout.from && along(p) < layout.to && Math.abs(across(p)) < layout.reach;
  const own = bridges.filter((c) => c.points.every(inside));
  for (const c of own) {
    c.piers = [];
    if (c.name && layout.widths?.[c.name]) c.width = layout.widths[c.name];
    const masts = layout.masts.filter((m) => m.name === c.name);
    const v = c.points.reduce((s, p) => s + across(p), 0) / c.points.length;
    const m = masts.sort((p, q) => Math.abs(p.across - v) - Math.abs(q.across - v))[0];
    if (m) {
      c.params = {
        ...(c.params?.light ? { light: c.params.light } : {}),
        mastX: round(a.x + ux * m.at - uz * m.across), mastZ: round(a.z + uz * m.at + ux * m.across), dirX: round(ux, 5), dirZ: round(uz, 5),
        height: m.height, cable: m.cable, towardsStart: m.towardsStart, towardsEnd: m.towardsEnd, cables: m.cables, thick: m.thick,
      };
    }
  }
  for (const row of layout.piers) {
    const hits: Array<{ c: Crossing; v0: number; v1: number; deck: number }> = [];
    for (const c of own) for (let i = 1; i < c.points.length; i++) {
      const [t0, t1] = [along(c.points[i - 1]), along(c.points[i])];
      if (t0 === t1 || (row.at - t0) * (row.at - t1) > 0 || row.at === t1) continue;
      const f = (row.at - t0) / (t1 - t0);
      const v = across(c.points[i - 1]) * (1 - f) + across(c.points[i]) * f;
      if (Math.abs(v) >= (row.outside ?? 0)) hits.push({ c, v0: v - c.width / 2, v1: v + c.width / 2, deck: c.heights[i - 1] * (1 - f) + c.heights[i] * f });
    }
    hits.sort((p, q) => p.v0 - q.v0);
    for (let i = 0; i < hits.length; ) {
      const group = { ...hits[i++] };
      while (i < hits.length && hits[i].v0 - group.v1 < SHARED) {
        const next = hits[i++];
        if (next.c.width > group.c.width) group.c = next.c;
        group.v1 = Math.max(group.v1, next.v1);
        group.deck = Math.min(group.deck, next.deck);
      }
      const v = (group.v0 + group.v1) / 2;
      group.c.piers!.push([round(a.x + ux * row.at - uz * v), round(a.z + uz * row.at + ux * v), round(group.deck - DECK_THICKNESS), round((group.v1 - group.v0) * 0.8, 1), round(Math.atan2(uz, ux), 4)]);
    }
  }
  return own.length;
}
