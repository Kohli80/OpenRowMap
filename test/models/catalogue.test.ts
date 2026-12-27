import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { catalogue } from '../../tools/check-models/catalogue';
import { inspect, type Model } from '../../tools/check-models/inspect';
import * as THREE from 'three';
import { Mesher, type Vec3 } from '../../src/world/mesher';

/** Files whose Meshers are animals, people and small things beside the way, not in the catalogue. */
const OTHER_FILES = ['animalModels.ts', 'birds.ts', 'cyclists.ts', 'signs.ts', 'quay.ts', 'mesher.ts', 'facade.ts', 'bridgeTraffic.ts'];

describe('catalogue of the models', () => {
  it('reaches every function that draws with a Mesher; add new models to tools/check-models/catalogue.ts', { timeout: 120_000 }, () => {
    const seen = new Set<string>();
    const face = Mesher.prototype.face;
    const { stackTraceLimit, prepareStackTrace } = Error;
    Error.stackTraceLimit = 14;
    // Only the names: looking up lines in the source would take a minute.
    Error.prepareStackTrace = (_, calls) => calls.map((c) => c.getFunctionName());
    const spy = vi.spyOn(Mesher.prototype, 'face').mockImplementation(function (this: Mesher, ...args) {
      for (const name of new Error().stack as unknown as Array<string | null>) if (name) seen.add(name.replace(/^.*\./, ''));
      face.apply(this, args);
    });
    try {
      for (const e of catalogue()) e.build();
    } finally {
      spy.mockRestore();
      Object.assign(Error, { stackTraceLimit, prepareStackTrace });
    }
    const missing: string[] = [];
    for (const file of readdirSync('src/world')) {
      if (!file.endsWith('.ts') || OTHER_FILES.includes(file)) continue;
      const text = readFileSync(`src/world/${file}`, 'utf8');
      for (const m of text.matchAll(/^(?:export )?(?:function\*? (\w+)|const (\w+) = )\(([^{]*?)\)(?::([^{=]*))?/gm)) {
        const name = m[1] ?? m[2];
        // One that hands a Mesher back only prepares it for others, one that hands a function back only reads it.
        if (m[4]?.trim().startsWith('(')) continue;
        if (/:\s*Mesher\b/.test(m[3]) && m[4]?.trim() !== 'Mesher' && !seen.has(name)) missing.push(`${file}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('has no model twice', () => {
    const names = catalogue().map((e) => e.name);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
});

describe('the check itself', () => {
  const RED = new THREE.Color(0xff0000);
  const BLUE = new THREE.Color(0x0000ff);
  const model = (draw: (m: Mesher) => void): Model => {
    const m = new Mesher();
    m.box(0, 0, 1, 0, 6, 4, 0, 3, RED);
    draw(m);
    return { name: 'box', meshes: [m], ground: 0, from: 20 };
  };
  const kinds = (draw: (m: Mesher) => void) => [...new Set(inspect(model(draw), true).map((f) => f.kind))];

  it('is content with a sound model', () => {
    expect(kinds((m) => m.box(0, 0, 1, 0, 1, 1, 2.9, 5, BLUE))).toEqual([]);
  });

  it('finds a hole', () => {
    // A tower without a roof.
    expect(kinds((m) => m.walls([[[-1, -1], [1, -1], [1, 1], [-1, 1]]], 3, 5, BLUE))).toEqual(['hole']);
  });

  it('finds a part that hangs free', () => {
    expect(kinds((m) => m.box(0, 0, 1, 0, 1, 1, 3.4, 5, BLUE))).toEqual(['loose']);
  });

  it('finds two colours in one plane', () => {
    const at = (z: number): Vec3[] => [[-1, 1, z], [1, 1, z], [1, 2, z], [-1, 2, z]];
    expect(kinds((m) => m.face(at(2.0001), [0, 0, 1], BLUE))).toEqual(['flicker']);
    expect(kinds((m) => m.face(at(2.03), [0, 0, 1], BLUE))).toEqual([]);
  });

  it('finds corners that are no numbers', () => {
    expect(kinds((m) => m.positions.splice(0, 1, NaN))).toContain('broken');
  });
});
