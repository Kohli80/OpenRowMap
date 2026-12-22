import * as THREE from 'three';

/** Meadow detail (add-realistic-vegetation V7): strength, noise scales and the distance over which it fades out. */
export const MEADOW = { strength: 0.25, fine: 1.2, coarse: 4, fadeStart: 20, fadeEnd: 160 } as const;

const NOISE_SIZE = 64;

let noiseTexture: THREE.DataTexture | undefined;

/**
 * A tileable value-noise texture: random values on a 64 x 64 grid, smoothed by the linear filter.
 * Two lookups of it replace computed noise, which cost about 15 % of the frame time at high resolution.
 */
export function meadowNoiseTexture(): THREE.DataTexture {
  if (noiseTexture) return noiseTexture;
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  let s = 12345;
  for (let i = 0; i < NOISE_SIZE * NOISE_SIZE; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const v = s >>> 24;
    data.set([v, v, v, 255], i * 4);
  }
  noiseTexture = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
  noiseTexture.wrapS = noiseTexture.wrapT = THREE.RepeatWrapping;
  noiseTexture.magFilter = THREE.LinearFilter;
  noiseTexture.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTexture.generateMipmaps = true;
  noiseTexture.needsUpdate = true;
  return noiseTexture;
}

const STONE_SIZE = 256;
/** Metres covered by one repeat of the stone texture, and stones along it. */
const STONE_TILE = 7;
const STONES = 14;
let stoneTexture: THREE.DataTexture | undefined;

/** A tileable picture of piled stones (cells with dark gaps and rounded shading) in the red channel. */
export function bankStoneTexture(): THREE.DataTexture {
  if (stoneTexture) return stoneTexture;
  let s = 777;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const cells = Array.from({ length: STONES * STONES }, () => [rnd(), rnd(), 0.6 + 0.4 * rnd()]);
  const data = new Uint8Array(STONE_SIZE * STONE_SIZE * 4);
  for (let j = 0; j < STONE_SIZE; j++) {
    for (let i = 0; i < STONE_SIZE; i++) {
      const u = (i / STONE_SIZE) * STONES;
      const v = (j / STONE_SIZE) * STONES;
      let d1 = 9;
      let d2 = 9;
      let tone = 1;
      let slope = 0;
      for (let y = Math.floor(v) - 1; y <= Math.floor(v) + 1; y++) {
        for (let x = Math.floor(u) - 1; x <= Math.floor(u) + 1; x++) {
          const c = cells[((y + STONES) % STONES) * STONES + ((x + STONES) % STONES)];
          const dx = x + c[0] - u;
          const dy = y + c[1] - v;
          const d = Math.hypot(dx, dy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            tone = c[2];
            slope = dx + dy; // lit from one side
          } else if (d < d2) d2 = d;
        }
      }
      const gap = Math.min(1, (d2 - d1) / 0.22);
      const value = tone * (0.35 + 0.65 * gap) * (1 + 0.28 * slope) + (rnd() - 0.5) * 0.08;
      const b = Math.round(Math.min(1, Math.max(0, value)) * 255);
      data.set([b, b, b, 255], (j * STONE_SIZE + i) * 4);
    }
  }
  stoneTexture = new THREE.DataTexture(data, STONE_SIZE, STONE_SIZE, THREE.RGBAFormat);
  stoneTexture.wrapS = stoneTexture.wrapT = THREE.RepeatWrapping;
  stoneTexture.magFilter = THREE.LinearFilter;
  stoneTexture.minFilter = THREE.LinearMipmapLinearFilter;
  stoneTexture.generateMipmaps = true;
  stoneTexture.anisotropy = 4;
  stoneTexture.needsUpdate = true;
  return stoneTexture;
}

const waterLevel = { value: -1e4 };
/** Water level at the boat, for the stones and the wet strip on the banks. */
export function setBankWaterLevel(y: number): void {
  waterLevel.value = y;
}

/**
 * Adds fine brightness variation to green parts of the terrain photo close to the camera, so meadows
 * do not look like a blurred photo when the boat passes close to the bank. Far terrain is unchanged.
 */
export function addMeadowDetail(material: THREE.MeshLambertMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.meadowNoise = { value: meadowNoiseTexture() };
    shader.uniforms.bankStones = { value: bankStoneTexture() };
    shader.uniforms.bankWater = waterLevel;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMeadowPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMeadowPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMeadowPos;\nuniform sampler2D meadowNoise;\nuniform sampler2D bankStones;\nuniform float bankWater;')
      .replace(
        '#include <map_fragment>',
        [
          '#include <map_fragment>',
          // Shaded slopes are almost black in the photo; lift them to a dark forest green.
          'float photoLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
          'diffuseColor.rgb += vec3(0.045, 0.062, 0.02) * exp(-photoLum * 16.0);',
          `float meadowFade = 1.0 - smoothstep(${MEADOW.fadeStart.toFixed(1)}, ${MEADOW.fadeEnd.toFixed(1)}, distance(vMeadowPos, cameraPosition));`,
          'if (meadowFade > 0.0) {',
          // Greenness of the photo colour, judged in (approximate) sRGB.
          '  vec3 photo = sqrt(max(diffuseColor.rgb, 0.0));',
          '  float green = clamp((photo.g - max(photo.r, photo.b)) * 12.0, 0.0, 1.0);',
          // One noise cell per `fine` (and `coarse`) metres.
          `  float n = texture2D(meadowNoise, vMeadowPos.xz / ${(MEADOW.fine * NOISE_SIZE).toFixed(2)}).r * 0.55`,
          `    + texture2D(meadowNoise, vMeadowPos.xz / ${(MEADOW.coarse * NOISE_SIZE).toFixed(2)} + 0.37).r * 0.45;`,
          `  diffuseColor.rgb *= 1.0 + (n - 0.5) * 2.0 * ${MEADOW.strength.toFixed(3)} * green * meadowFade;`,
          '}',
          // Banks: up to a few metres above the water the bare photo becomes riprap; stones lie in the
          // slope, so the height is part of the texture coordinate. Wet and dark at the waterline.
          'float overWater = vMeadowPos.y - bankWater;',
          'float bank = (1.0 - smoothstep(4.0, 8.0, overWater)) * (1.0 - smoothstep(350.0, 700.0, distance(vMeadowPos, cameraPosition)));',
          'if (bank > 0.0 && overWater > -3.0) {',
          '  vec3 p2 = sqrt(max(diffuseColor.rgb, 0.0));',
          '  float bare = 1.0 - clamp((p2.g - max(p2.r, p2.b)) * 14.0, 0.0, 1.0);',
          `  vec2 st = (vMeadowPos.xz + vMeadowPos.y * vec2(0.9, 0.7)) / ${STONE_TILE.toFixed(1)};`,
          '  float stones = texture2D(bankStones, st).r * 0.65 + texture2D(bankStones, st * 0.23 + 0.4).r * 0.35;',
          // Moss and grass in patches, so long banks are not one even strip.
          '  float moss = smoothstep(0.42, 0.62, texture2D(meadowNoise, vMeadowPos.xz / 700.0).r * 0.6 + texture2D(meadowNoise, vMeadowPos.xz / 170.0).r * 0.4) * smoothstep(0.6, 1.8, overWater);',
          '  vec3 rock = mix(vec3(0.36, 0.35, 0.32), diffuseColor.rgb, 0.35) * (0.25 + 1.25 * stones);',
          '  rock = mix(rock, vec3(0.10, 0.15, 0.045) * (0.6 + 0.8 * stones), moss * 0.85);',
          '  diffuseColor.rgb = mix(diffuseColor.rgb, rock, bank * mix(0.25, 0.9, bare));',
          '  diffuseColor.rgb *= mix(0.42, 1.0, smoothstep(0.1, 0.7, overWater));',
          '}',
        ].join('\n'),
      );
  };
}
