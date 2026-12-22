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

/**
 * Adds fine brightness variation to green parts of the terrain photo close to the camera, so meadows
 * do not look like a blurred photo when the boat passes close to the bank. Far terrain is unchanged.
 */
export function addMeadowDetail(material: THREE.MeshLambertMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.meadowNoise = { value: meadowNoiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMeadowPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMeadowPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMeadowPos;\nuniform sampler2D meadowNoise;')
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
          // Stones and gravel on the bare banks; the height is mixed in, so steep banks are not streaky.
          '  vec2 stone = vMeadowPos.xz + vMeadowPos.y * vec2(1.3, 0.9);',
          `  float s = texture2D(meadowNoise, stone / ${(0.45 * NOISE_SIZE).toFixed(2)}).r * 0.6 + texture2D(meadowNoise, stone / ${(1.7 * NOISE_SIZE).toFixed(2)} + 0.61).r * 0.4;`,
          '  diffuseColor.rgb *= 1.0 + (s - 0.55) * 1.1 * (1.0 - green) * meadowFade;',
          '}',
        ].join('\n'),
      );
  };
}
