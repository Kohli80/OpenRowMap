import { describe, expect, it } from 'vitest';
import { catalogue, type Entry } from '../../tools/check-models/catalogue';
import { ACCEPTED } from '../../tools/check-models/accepted';
import { inspect } from '../../tools/check-models/inspect';

/** Every model of a family is looked at from many sides: no holes, no loose parts, no flickering faces. */
export function checkFamily(family: Entry['family']): void {
  describe(`models: ${family}`, () => {
    it.each(catalogue().filter((e) => e.family === family))('$name', { timeout: 60_000 }, (entry) => {
      const accepted = ACCEPTED.filter((a) => a.model.test(entry.name));
      const faults = inspect(entry.build(), true).filter((f) => !accepted.some((a) => a.kind === f.kind && (!a.colour || a.colour === f.colour)));
      const text = faults.slice(0, 8).map((f) => `${f.kind} at ${f.at.map((v) => v.toFixed(2)).join(', ')} (${f.colour}, ${f.note})`);
      // Pictures of the faults: npm run check:models -- "<name>"
      expect(text, `${faults.length} faults in ${entry.name}`).toEqual([]);
    });
  });
}
