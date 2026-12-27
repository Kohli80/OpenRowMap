import * as THREE from 'three';
import type { Mesher } from './mesher';
import { Fitter, appendHull, type Hull } from './shipModels';

// A harbour ferry of Sydney (add-sydney-route) after the boats of the First Fleet class: a short, broad catamaran with a
// dark green hull, two cream decks and the wheelhouse on top. Waterline at y = 0, bow at +z, no real name.

const C = (hex: number) => new THREE.Color(hex);
const GREEN = C(0x1f4a38);
const CREAM = C(0xefe3bd);
const GOLD = C(0xd8a53a);
const DECK = C(0x7f8783);
const GLASS = C(0x1f2a33);
const DARK = C(0x24272a);
const STEEL = C(0xb9bebe);
const ROOF = C(0xe8e6da);

export function appendHarbourFerry(m: Mesher, L: number, B: number): void {
  const f = new Fitter(m);
  const h = L / 2;
  const hull: Hull = {
    length: L, beam: B, stern: 0.05, bow: 0.22, transom: 0.95, stem: 0.55, round: 2.4, flare: 0.35,
    deck: (t) => 2 + (t > 0.7 ? 0.7 * ((t - 0.7) / 0.3) ** 1.5 : 0),
    bands: [[0.12, C(0x7d2f27)], [0.8, GREEN], [0.87, GOLD], [1, GREEN]],
  };
  appendHull(m, hull, DECK);
  // Lower and upper saloon.
  const [a, b] = [-h + 3.2, h - 4.4];
  f.cabin((a + b) / 2, b - a, B - 1, 1.95, 4.5, CREAM, DECK, 0.5, 0);
  f.panes(a + 0.9, b - 1.1, 9, 0.32, B - 1, 2.95, 4);
  f.front(b - 0.17, 1, B - 3, 5, 2.95, 4, 0.206);
  f.cabin((a + b) / 2, b - a + 1.6, B - 0.6, 4.5, 4.75, GREEN, DECK);
  f.cabin((a + b) / 2 + 0.6, b - a - 4.4, B - 2.4, 4.75, 7.1, CREAM, ROOF, 0.5, 0);
  f.panes(a + 4.9, b - 3.5, 7, 0.3, B - 2.4, 5.65, 6.65);
  f.cabin((a + b) / 2 - 0.3, b - a - 1.2, B - 1.6, 7.1, 7.32, GREEN, ROOF);
  // Wheelhouse, funnels and mast.
  const w = b - 3.4;
  f.cabin(w, 3.2, 4, 7.32, 9.5, CREAM, ROOF, 0.4, 0);
  f.front(w + 1.42, 1, 3, 3, 8.3, 9.2, 0.165);
  f.panes(w - 1.1, w + 0.65, 2, 0.24, 4, 8.3, 9.15);
  f.cabin(w, 3.8, 4.6, 9.5, 9.66, GREEN, ROOF);
  for (const s of [-1, 1]) {
    f.box(a + 3.2, 1.7, 0.9, 7.3, 9.3, GREEN, s * 2.4);
    f.box(a + 3.2, 1.72, 0.92, 8.5, 8.8, GOLD, s * 2.4);
    f.box(a + 3.2, 1.3, 0.6, 9.3, 9.5, DARK, s * 2.4);
  }
  f.pole(0, w - 0.4, 9.66, 13, 0.07, STEEL);
  f.box(w - 0.4, 0.12, 1.7, 11.8, 11.9, STEEL);
  // Open decks at both ends: railings, benches and people.
  const coats = [0xb23a35, 0xe8e4da, 0x3f6d8c, 0xd9b54a, 0x5a7a52, 0x2f3d55];
  const side = B / 2 - 0.5;
  for (const s of [-1, 1]) {
    f.rail([[s * side, 4.75, a + 1.7], [s * side, 4.75, a - 0.6], [0, 4.75, a - 0.6]], 1.05, 1.1);
    f.rail([[s * side, 4.75, b - 1.4], [s * side, 4.75, b + 0.6], [0, 4.75, b + 0.6]], 1.05, 1.1);
    f.rail([[s * (B / 2 - 0.55), 2, a - 0.1], [s * (B / 2 - 0.75), 2, -h + 0.4], [0, 2, -h + 0.4]], 1.05, 1.1);
    f.door(B / 2 - 1.2, a + 4.1, 4.75, GREEN);
    f.person(s * 2.7, 4.75, b - 0.4, s * 0.4, false, coats[s + 1], 0x2c3444, 0x3a2a1e);
    f.person(s * 1.2, 4.75, b - 0.3, -s * 0.3, false, coats[s + 2], 0x3d3a38, 0x6b4a2c);
    f.person(s * 2.1, 4.75, a + 0.4, Math.PI - s * 0.6, false, coats[s + 4], 0x2c3444, 0x3a2a1e);
    f.person(s * 1.5, 2, a - 1.6, Math.PI + s * 0.5, false, coats[s + 3], 0x3d3a38, 0x3a2a1e);
    f.buoy(s * (B / 2 - 1.19), 6.1, b - 3, s);
  }
  f.box(b - 0.27, 0.6, 1.2, 1.95, 4.1, GLASS);
}
