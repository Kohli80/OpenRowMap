// Works out the wave patterns of the hulls and of a blade splash and writes public/models/waves.bin.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWaveTables, encodeWaves } from '../../src/world/waveTables.ts';

const out = join(dirname(fileURLToPath(import.meta.url)), '../../public/models/waves.bin');
const tables = buildWaveTables();
const data = encodeWaves(tables);
writeFileSync(out, data);
console.log(`${data.length} bytes; steepest per table:`, Array.from(tables.scales, (s) => s.toFixed(3)).join(' '));
