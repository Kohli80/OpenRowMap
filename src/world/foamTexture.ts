import * as THREE from 'three';

const SIZE = 256;

/** Distances to the nearest and second nearest of one random point per cell, on a tile of `cells` x `cells`. */
function worley(cells: number, seed: number): (x: number, y: number) => [number, number] {
  let s = seed;
  const random = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 8) / 2 ** 24;
  const px = Array.from({ length: cells * cells * 2 }, random);
  return (x, y) => {
    const cx = Math.floor(x * cells);
    const cy = Math.floor(y * cells);
    let a = 9;
    let b = 9;
    for (let j = cy - 1; j <= cy + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        const o = (((j + cells) % cells) * cells + ((i + cells) % cells)) * 2;
        const d = Math.hypot(i + px[o] - x * cells, j + px[o + 1] - y * cells);
        if (d < a) [a, b] = [d, a];
        else if (d < b) b = d;
      }
    }
    return [a, b];
  };
}

/**
 * Foam as it floats on water: walls of bubbles around open holes, finer walls inside them. The value says how much
 * foam there must be for this spot to be covered, evenly spread over 0 to 255. Repeats without a seam.
 */
export function foamPattern(size = SIZE): Uint8Array {
  const layers = [worley(7, 11), worley(17, 23), worley(41, 37)];
  const share = [0.45, 0.33, 0.22];
  const raw = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Bend the walls, which would otherwise be straight.
      const u = x / size + 0.012 * Math.sin((2 * Math.PI * (3 * y)) / size) + 0.006 * Math.sin((2 * Math.PI * (7 * y + 2 * x)) / size);
      const v = y / size + 0.012 * Math.sin((2 * Math.PI * (2 * x + y)) / size) + 0.006 * Math.sin((2 * Math.PI * (8 * x)) / size);
      const wx = u - Math.floor(u);
      const wy = v - Math.floor(v);
      layers.forEach((f, i) => {
        const [a, b] = f(wx, wy);
        raw[y * size + x] += share[i] * Math.exp(-3.2 * (b - a));
      });
    }
  }
  // Rank instead of value: then a share of `c` of the water is covered at an amount of `c`.
  const order = Array.from(raw.keys()).sort((a, b) => raw[a] - raw[b]);
  const out = new Uint8Array(size * size);
  order.forEach((i, rank) => (out[i] = Math.floor((rank / order.length) * 256)));
  return out;
}

export function foamTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(foamPattern(), SIZE, SIZE, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
