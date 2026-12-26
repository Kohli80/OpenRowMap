// Draws the pictures of trees, shrubs and reeds and writes them to public/textures/trees.bin (raw RGBA; the build packs it).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTreeAtlas } from '../../src/world/treeAtlas.ts';

const out = join(dirname(fileURLToPath(import.meta.url)), '../../public/textures/trees.bin');
const { data, width, height } = buildTreeAtlas();
writeFileSync(out, data);
console.log(`${out}: ${width} x ${height}, ${data.length} bytes`);
