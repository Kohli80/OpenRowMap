// Streets along both banks for the traffic on them (add-riverside-streets).
import { dist, type Vec2 } from './geo.ts';
import type { RoadWay } from './bridgeDecks.ts';

export interface StreetWay extends RoadWay {
  /** 2: main road, 1: through street, 0: side street. */
  rank: 0 | 1 | 2;
  lanes?: number;
}

export interface StreetLine {
  points: Vec2[];
  rank: 0 | 1 | 2;
  oneway: boolean;
  lanes?: number;
}

/** Turns sharper than this end a line (cosine). */
const STRAIGHT = 0.7;

/** Joins ways of the same rank that meet end to end and go straight on, so traffic does not stop at every joint. */
export function joinStreets(ways: StreetWay[]): StreetLine[] {
  interface Piece extends StreetLine { nodes: number[] }
  const pieces = new Set<Piece>(ways.map((w) => ({ points: w.points, nodes: w.nodes, rank: w.rank, oneway: w.oneway, lanes: w.lanes })));
  const ends = new Map<number, Set<Piece>>();
  const list = (n: number) => ends.get(n) ?? ends.set(n, new Set()).get(n)!;
  const enter = (p: Piece) => [p.nodes[0], p.nodes[p.nodes.length - 1]].forEach((n) => list(n).add(p));
  const leave = (p: Piece) => [p.nodes[0], p.nodes[p.nodes.length - 1]].forEach((n) => list(n).delete(p));
  for (const p of pieces) enter(p);
  /** Direction of a piece at node n, pointing away from it. */
  const away = (p: Piece, n: number): Vec2 => {
    const [a, b] = p.nodes[0] === n ? [p.points[0], p.points[1]] : [p.points[p.points.length - 1], p.points[p.points.length - 2]];
    const d = dist(a, b) || 1;
    return { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
  };
  for (const n of [...ends.keys()]) {
    for (;;) {
      const here = [...list(n)].filter((p) => p.nodes[0] !== p.nodes[p.nodes.length - 1]);
      let best: { a: Piece; b: Piece; turn: number } | undefined;
      for (const a of here) for (const b of here) {
        if (a === b || a.rank !== b.rank || a.oneway !== b.oneway) continue;
        // a arrives, b leaves; one-way pieces only in their direction.
        if (a.oneway && (a.nodes[a.nodes.length - 1] !== n || b.nodes[0] !== n)) continue;
        const [u, v] = [away(a, n), away(b, n)];
        const turn = -(u.x * v.x + u.z * v.z);
        if (turn > (best?.turn ?? STRAIGHT)) best = { a, b, turn };
      }
      if (!best) break;
      const { a, b } = best;
      leave(a);
      leave(b);
      pieces.delete(a);
      pieces.delete(b);
      const flipA = a.nodes[a.nodes.length - 1] !== n;
      const flipB = b.nodes[0] !== n;
      const turnRound = <T>(v: T[], flip: boolean) => (flip ? [...v].reverse() : v);
      const joined: Piece = {
        points: [...turnRound(a.points, flipA), ...turnRound(b.points, flipB).slice(1)],
        nodes: [...turnRound(a.nodes, flipA), ...turnRound(b.nodes, flipB).slice(1)],
        rank: a.rank, oneway: a.oneway, lanes: a.lanes === undefined ? b.lanes : Math.min(a.lanes, b.lanes ?? a.lanes),
      };
      pieces.add(joined);
      enter(joined);
    }
  }
  return [...pieces].map(({ points, rank, oneway, lanes }) => ({ points, rank, oneway, lanes }));
}

/** The parts of a line whose points all pass `keep`, at least `shortest` metres long. */
export function cutStreet(line: StreetLine, keep: (p: Vec2) => boolean, shortest: number): StreetLine[] {
  const out: StreetLine[] = [];
  let run: Vec2[] = [];
  const flush = () => {
    let length = 0;
    for (let i = 1; i < run.length; i++) length += dist(run[i - 1], run[i]);
    if (length >= shortest) out.push({ ...line, points: run });
    run = [];
  };
  for (const p of line.points) {
    if (keep(p)) run.push(p);
    else flush();
  }
  flush();
  return out;
}

/** Leaves out points less than `tolerance` metres off the line between their neighbours (Douglas and Peucker). */
export function simplify(points: Vec2[], tolerance: number): Vec2[] {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  const d = dist(a, b);
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const off = d < 1e-6 ? dist(a, p) : Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / d;
    if (off > worst) [worst, at] = [off, i];
  }
  if (worst <= tolerance) return [a, b];
  return [...simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(points.slice(at), tolerance)];
}
