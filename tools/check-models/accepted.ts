import type { Fault } from './inspect';

/** Findings that are no faults, each with the reason. Keep this list short: a fault is to be corrected in the model. */
export const ACCEPTED: Array<{ model: RegExp; kind: Fault['kind']; colour?: string; why: string }> = [
  { model: /^london bridge Tower Bridge$/, kind: 'loose', colour: '#7c98a7', why: 'the footbridges high up are held by the towers, which come from the building parts' },
  { model: /^Geiranger 4$/, kind: 'loose', colour: '#c8cccd', why: 'the posts of the railing stand on the deck of the building beside it' },
  { model: /^Geiranger 7$/, kind: 'flicker', colour: '#bf892e', why: 'two flat roofs 0.4 m apart, seen only from high above, where no camera comes' },
  { model: /^St Paul.s Cathedral$/, kind: 'flicker', colour: '#e2e2e2', why: 'seen only from high above, where no camera comes' },
];
