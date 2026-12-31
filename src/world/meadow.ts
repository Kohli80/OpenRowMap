import * as THREE from 'three';
import { SURFACE, SURFACE_GLSL, surfaceUniforms } from './surfaces';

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
 * Walls of a fjord (add-geirangerfjord-route): pale gneiss in tilted slabs with cracks, dark streaks where water seeps
 * down, moss on the ledges; at the waterline golden-brown weed and a pale line above it. Three lookups per axis pair.
 */
const FJORD_ROCK_GLSL = [
  'float rockDist = distance(vMeadowPos, cameraPosition);',
  'float wall = smoothstep(0.9, 0.68, groundN.y) * (1.0 - 0.5 * smoothstep(2500.0, 6000.0, rockDist));',
  'float sheer = smoothstep(0.66, 0.42, groundN.y);',
  'float strand = 1.0 - smoothstep(1.2, 4.0, overWater);',
  'if (max(wall, strand) > 0.0 && vRoof < 0.5) {',
  '  vec2 side = abs(groundN.xz) / max(abs(groundN.x) + abs(groundN.z), 1e-3);',
  '  side = smoothstep(0.25, 0.75, side);',
  '  vec3 sq = sqrt(max(diffuseColor.rgb, 0.0));',
  '  float green = clamp((sq.g - max(sq.r, sq.b)) * 11.0, 0.0, 1.0);',
  // Slabs lie tilted, so the pattern climbs along the wall.
  '  vec2 a = vec2(vMeadowPos.x, vMeadowPos.y + 0.3 * vMeadowPos.x);',
  '  vec2 b = vec2(vMeadowPos.z, vMeadowPos.y - 0.24 * vMeadowPos.z);',
  '  float slabs = texture2D(bankStones, a / vec2(330.0, 130.0)).r * side.y + texture2D(bankStones, b / vec2(330.0, 130.0)).r * side.x;',
  '  float blocks = texture2D(bankStones, a / vec2(74.0, 34.0) + 0.3).r * side.y + texture2D(bankStones, b / vec2(74.0, 34.0) + 0.3).r * side.x;',
  '  float grain = texture2D(meadowNoise, a / vec2(190.0, 60.0)).r * side.y + texture2D(meadowNoise, b / vec2(190.0, 60.0)).r * side.x;',
  '  float seep = texture2D(meadowNoise, vMeadowPos.xy / vec2(560.0, 9000.0)).r * side.y + texture2D(meadowNoise, vMeadowPos.zy / vec2(560.0, 9000.0)).r * side.x;',
  '  float fine = 1.0 - smoothstep(300.0, 1100.0, rockDist);',
  '  vec3 gneiss = mix(vec3(0.275, 0.265, 0.245), diffuseColor.rgb * 1.15, 0.4 * (1.0 - green));',
  '  gneiss *= (0.5 + 0.75 * slabs) * mix(1.0, 0.55 + 0.7 * blocks, 0.35 + 0.65 * fine) * (0.8 + 0.4 * grain);',
  '  gneiss = mix(gneiss, gneiss * vec3(0.36, 0.36, 0.38), smoothstep(0.56, 0.8, seep));',
  // Grass and birches hold on where the wall leans back: on ledges, more of them where the picture is green.
  '  float ledge = texture2D(meadowNoise, a / vec2(2600.0, 520.0) + 0.17).r * side.y + texture2D(meadowNoise, b / vec2(2600.0, 520.0) + 0.17).r * side.x;',
  '  float tuft = texture2D(meadowNoise, a / vec2(700.0, 170.0)).r * side.y + texture2D(meadowNoise, b / vec2(700.0, 170.0)).r * side.x;',
  '  float grown = smoothstep(0.5, 0.66, 0.55 * ledge + 0.45 * tuft + 0.24 * green - 0.2 * sheer + 0.04);',
  '  vec3 turf = mix(vec3(0.07, 0.105, 0.03), diffuseColor.rgb, 0.5 * green) * (0.55 + 0.9 * grain);',
  '  gneiss = mix(gneiss, turf, grown);',
  '  diffuseColor.rgb = mix(diffuseColor.rgb, gneiss, wall * mix(0.95, mix(0.45, 0.95, sheer), green));',
  '  float shoreStones = texture2D(bankStones, (vMeadowPos.xz + vMeadowPos.y * vec2(0.9, 0.7)) / 11.0).r;',
  '  vec3 beach = vec3(0.27, 0.255, 0.225) * (0.35 + 1.0 * shoreStones);',
  '  beach = mix(vec3(0.19, 0.115, 0.045) * (0.4 + 1.0 * shoreStones), beach, smoothstep(0.55, 1.0, overWater + 0.3 * grain));',
  '  diffuseColor.rgb = mix(diffuseColor.rgb, beach, strand * (1.0 - smoothstep(400.0, 1200.0, rockDist) * 0.6));',
  '  diffuseColor.rgb *= mix(0.5, 1.0, smoothstep(0.0, 0.35, overWater));',
  '}',
];

/**
 * Adds fine brightness variation to green parts of the terrain photo close to the camera, so meadows
 * do not look like a blurred photo when the boat passes close to the bank. Far terrain is unchanged.
 */
export function addMeadowDetail(material: THREE.MeshLambertMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.meadowNoise = { value: meadowNoiseTexture() };
    shader.uniforms.bankStones = { value: bankStoneTexture() };
    shader.uniforms.bankWater = waterLevel;
    Object.assign(shader.uniforms, surfaceUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float roof;\n#ifdef FJORD_ROCK\nattribute vec3 roofTint;\nvarying vec3 vRoofTint;\n#endif\nvarying vec3 vMeadowPos;\nvarying vec3 vMeadowNormal;\nvarying float vRoof;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMeadowPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvMeadowNormal = normal;\nvRoof = roof;\n#ifdef FJORD_ROCK\nvRoofTint = roofTint;\n#endif');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n#ifdef FJORD_ROCK\nvarying vec3 vRoofTint;\n#endif\nvarying vec3 vMeadowPos;\nvarying vec3 vMeadowNormal;\nvarying float vRoof;\nuniform sampler2D meadowNoise;\nuniform sampler2D bankStones;\nuniform float bankWater;' + SURFACE_GLSL)
      .replace(
        '#include <map_fragment>',
        [
          '#include <map_fragment>',
          // The satellite picture is too coarse for roofs. Turf roofs keep the look of grass.
          'bool turf = false;',
          '#ifdef FJORD_ROCK',
          'if (vRoof > 0.5) { diffuseColor.rgb = vRoofTint; turf = vRoofTint.g > vRoofTint.r * 1.25; }',
          '#endif',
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
          // Pitched roofs: rows of tiles running down the slope, over the photo of the roof.
          'vec3 roofN = normalize(vMeadowNormal);',
          'if (vRoof > 0.5 && !turf && roofN.y < 0.97) {',
          '  vec2 down = normalize(roofN.xz);',
          '  vec2 across = vec2(-down.y, down.x);',
          '  vec3 roofX = dFdx(vMeadowPos);',
          '  vec3 roofY = dFdy(vMeadowPos);',
          '  vec2 st = vec2(dot(vMeadowPos.xz, across), dot(vMeadowPos.xz, down) / max(roofN.y, 0.3));',
          `  vec3 tile = surfaceAt(${SURFACE.tiles}.0, st, vec2(dot(roofX.xz, across), dot(roofX.xz, down) / max(roofN.y, 0.3)), vec2(dot(roofY.xz, across), dot(roofY.xz, down) / max(roofN.y, 0.3)));`,
          '  diffuseColor.rgb *= mix(1.0, tile.z, 0.8) * (1.0 + 0.35 * tile.x);',
          '}',
          // Steep ground: the photo, taken from above, is stretched there. Rock with grass and earth
          // instead, projected from the side (one lookup per axis, blended by the normal). Not on roofs.
          'vec3 groundN = normalize(vMeadowNormal);',
          'float steep = smoothstep(0.95, 0.83, groundN.y) * (1.0 - smoothstep(700.0, 1200.0, distance(vMeadowPos, cameraPosition)));',
          'float overWater = vMeadowPos.y - bankWater;',
          // Low embankments are gentler, but bare in the photo as well; flat towpaths and roads stay.
          'steep = max(steep, 0.9 * smoothstep(0.996, 0.975, groundN.y) * (1.0 - smoothstep(12.0, 20.0, overWater)) * (1.0 - smoothstep(700.0, 1200.0, distance(vMeadowPos, cameraPosition))));',
          '#ifdef FJORD_ROCK',
          ...FJORD_ROCK_GLSL,
          '#else',
          'if (steep > 0.0 && vRoof < 0.5) {',
          '  vec3 w3 = groundN * groundN;',
          '  vec3 p3 = vMeadowPos / 19.0;',
          '  float rough = texture2D(bankStones, p3.xz).r * w3.y + texture2D(bankStones, p3.xy).r * w3.z + texture2D(bankStones, p3.zy).r * w3.x;',
          '  vec3 m3 = vMeadowPos / 420.0;',
          '  float cover = texture2D(meadowNoise, m3.xz).r * w3.y + texture2D(meadowNoise, m3.xy).r * w3.z + texture2D(meadowNoise, m3.zy).r * w3.x;',
          '  cover = cover * 0.6 + 0.4 * texture2D(meadowNoise, (vMeadowPos.xz + vMeadowPos.y) / 110.0).r;',
          '  vec3 sq = sqrt(max(diffuseColor.rgb, 0.0));',
          '  float pale = 1.0 - clamp((sq.g - max(sq.r, sq.b)) * 14.0, 0.0, 1.0);',
          '  vec3 cliff = mix(vec3(0.21, 0.19, 0.155), diffuseColor.rgb, 0.15) * (0.3 + 1.1 * rough);',
          // Grass and herbs: soft noise at two scales, no stone pattern.
          '  vec2 gp = vMeadowPos.xz + vMeadowPos.y * vec2(0.7, 0.9);',
          '  float tufts = texture2D(meadowNoise, gp / 23.0).r * 0.5 + texture2D(meadowNoise, gp / 97.0 + 0.21).r * 0.5;',
          '  vec3 grown = mix(vec3(0.075, 0.115, 0.033), vec3(0.13, 0.14, 0.05), cover * 0.6) * (0.55 + 0.9 * tufts);',
          '  vec3 ground = mix(cliff, grown, smoothstep(0.36, 0.56, cover + 0.1 * groundN.y));',
          '  diffuseColor.rgb = mix(diffuseColor.rgb, ground, steep * mix(0.35, 0.95, pale));',
          '}',
          // Banks: up to a few metres above the water the bare photo becomes riprap; stones lie in the
          // slope, so the height is part of the texture coordinate. Wet and dark at the waterline.
          'float bank = (1.0 - smoothstep(2.5, 5.0, overWater)) * (1.0 - smoothstep(350.0, 700.0, distance(vMeadowPos, cameraPosition)));',
          'if (bank > 0.0 && overWater > -3.0 && vRoof < 0.5) {',
          '  vec3 p2 = sqrt(max(diffuseColor.rgb, 0.0));',
          '  float bare = 1.0 - clamp((p2.g - max(p2.r, p2.b)) * 14.0, 0.0, 1.0);',
          `  vec2 st = (vMeadowPos.xz + vMeadowPos.y * vec2(0.9, 0.7)) / ${STONE_TILE.toFixed(1)};`,
          '  float stones = texture2D(bankStones, st).r * 0.65 + texture2D(bankStones, st * 0.23 + 0.4).r * 0.35;',
          // Moss and grass in patches, so long banks are not one even strip.
          '  float moss = smoothstep(0.42, 0.62, texture2D(meadowNoise, vMeadowPos.xz / 700.0).r * 0.6 + texture2D(meadowNoise, vMeadowPos.xz / 170.0).r * 0.4) * smoothstep(0.6, 1.8, overWater);',
          '  vec3 rock = mix(vec3(0.27, 0.26, 0.235), diffuseColor.rgb, 0.25) * (0.25 + 1.25 * stones);',
          '  rock = mix(rock, vec3(0.10, 0.15, 0.045) * (0.6 + 0.8 * stones), moss * 0.85);',
          '  diffuseColor.rgb = mix(diffuseColor.rgb, rock, bank * mix(0.25, 0.9, bare));',
          '  diffuseColor.rgb *= mix(0.42, 1.0, smoothstep(0.1, 0.7, overWater));',
          '}',
          '#endif',
          // After sunset the shadows of midday in the photo recede and its colours fade (add-night-mode D6).
          'if (nightLight > 0.0) {',
          '  float duskLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
          '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(duskLum), 0.35) * pow(max(duskLum, 0.012) / 0.12, -0.45);',
          '}',
        ].join('\n'),
      );
  };
}
