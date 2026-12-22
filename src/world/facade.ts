import * as THREE from 'three';

// Wall material with windows, shaded bases and inside corners (add-realistic-buildings D4, D5).
// A Lambert material with vertex colours, extended in its shaders, so lighting and fog stay
// the same as on the rest of the world. Kind codes follow BUILDING_KINDS in routeFormat.ts:
// 0 residential, 1 house, 2 commercial, 3 industrial, 4 small, 5 religious, 6 other.

const vertexHead = /* glsl */ `
attribute vec2 wallUV;
attribute vec4 wallFacade;
attribute vec2 wallCorner;
varying vec2 vWallUV;
varying vec4 vFacade;
varying vec2 vCorner;
`;

const vertexBody = /* glsl */ `
vWallUV = wallUV;
vFacade = wallFacade;
vCorner = wallCorner;
`;

const fragmentHead = /* glsl */ `
varying vec2 vWallUV;
varying vec4 vFacade;
varying vec2 vCorner;

// 1 inside [a, b], 0 outside, with an edge about one pixel wide.
float band(float x, float a, float b, float aa) {
  return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x));
}
`;

const fragmentBody = /* glsl */ `
{
  float storeyH = vFacade.x;
  float kind = floor(vFacade.y + 0.001);
  float seed = clamp(fract(vFacade.y) / 0.9, 0.0, 1.0);
  float wallLen = vFacade.z;
  float wallH = vFacade.w;
  vec2 uv = vWallUV;
  vec3 wall = diffuseColor.rgb;

  // A whole number of window cells along the wall, 2.6-3.6 m each.
  float cells = max(1.0, floor(wallLen / mix(2.6, 3.6, seed) + 0.5));
  float cellW = wallLen / cells;
  float winW = mix(0.45, 0.6, fract(seed * 7.13));
  float winH = mix(0.45, 0.55, fract(seed * 3.71));
  float bottom = 0.3;
  float rowH = storeyH;
  float cy = fract(uv.y / storeyH);
  float storey = floor(uv.y / storeyH);
  float has = (wallLen > 1.5 && kind != 4.0) ? 1.0 : 0.0;

  if (kind == 3.0) {
    // Industrial: on some buildings one band of windows high up, no storey rows.
    rowH = 1.2;
    cy = (uv.y - (wallH - 2.2)) / rowH;
    bottom = 0.0;
    winH = 1.0;
    winW = 0.7;
    has *= (seed > 0.5 && wallH > 4.0) ? 1.0 : 0.0;
  } else if (kind == 5.0) {
    // Religious: tall narrow windows over most of the wall.
    rowH = wallH;
    cy = uv.y / wallH;
    bottom = 2.0 / wallH;
    winH = max(0.0, (wallH - 4.5) / wallH);
    winW = 0.3;
  } else if (storey < 0.5 && (kind == 0.0 || kind == 2.0 || kind == 6.0) && seed > 0.4) {
    // Shop windows on the ground floor.
    winW = 0.8;
    bottom = 0.08;
    winH = 0.65;
  }
  // No windows below the ground or above the eaves (gable ends stay plain).
  has *= step(0.2, uv.y) * step(uv.y, wallH - 0.3);

  // Fade the pattern out once a cell spans only a few pixels, so distant walls do not flicker.
  vec2 fw = max(fwidth(uv), vec2(1e-4));
  float vis = smoothstep(3.0, 7.0, min(cellW / fw.x, rowH / fw.y));
  vec2 aa = fw / vec2(cellW, rowH);
  float cx = fract(uv.x / cellW);
  float win = band(cx, 0.5 - 0.5 * winW, 0.5 + 0.5 * winW, aa.x) * band(cy, bottom, bottom + winH, aa.y) * has;

  // Glass: dark, a little lighter towards the top of each pane where it reflects the sky.
  vec3 glass = mix(vec3(0.12, 0.15, 0.18), vec3(0.14, 0.17, 0.15), fract(seed * 11.7));
  glass += vec3(0.08, 0.10, 0.12) * clamp((cy - bottom) / max(winH, 0.01), 0.0, 1.0);
  vec3 detail = mix(wall, glass, win);
  vec3 average = mix(wall, glass, winW * winH * 0.8 * has);
  diffuseColor.rgb = mix(average, detail, vis);

  // Darker towards the ground and into inside corners.
  float shade = 1.0 - 0.35 * (1.0 - smoothstep(0.0, 1.5, uv.y));
  float nearStart = vCorner.x * (1.0 - smoothstep(0.0, 1.2, uv.x));
  float nearEnd = vCorner.y * (1.0 - smoothstep(0.0, 1.2, wallLen - uv.x));
  shade *= 1.0 - 0.3 * max(nearStart, nearEnd);
  diffuseColor.rgb *= shade;
}
`;

/** Wall material for buildings; the geometry must carry wallUV, wallFacade and wallCorner. */
export function createFacadeMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBody}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${fragmentHead}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${fragmentBody}`);
  };
  material.customProgramCacheKey = () => 'facade-v1';
  return material;
}
