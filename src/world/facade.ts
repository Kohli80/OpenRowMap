import * as THREE from 'three';
import { GLASS_SKY_GLSL, glassSkyUniforms } from './atmosphere';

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
varying vec3 vGlassPos;
varying vec3 vGlassNormal;
`;

const vertexBody = /* glsl */ `
vWallUV = wallUV;
vFacade = wallFacade;
vCorner = wallCorner;
vGlassPos = position;
vGlassNormal = normal;
`;

const fragmentHead = /* glsl */ `
varying vec2 vWallUV;
varying vec4 vFacade;
varying vec2 vCorner;
varying vec3 vGlassPos;
varying vec3 vGlassNormal;
${GLASS_SKY_GLSL}
// 1 inside [a, b], 0 outside, with an edge about one pixel wide.
float band(float x, float a, float b, float aa) {
  return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x));
}
`;

const fragmentBody = /* glsl */ `
float glassPart = 0.0;
float glassTone = 0.0;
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
  // Each pane differs: some mirror the sky, some have curtains.
  float pane = fract(sin(dot(vec2(floor(uv.x / cellW), kind == 3.0 ? 0.0 : storey), vec2(12.9898, 78.233)) + seed * 40.0) * 43758.5453);
  glass = mix(glass, vec3(0.34, 0.43, 0.52), 0.6 * smoothstep(0.45, 1.0, pane));
  glass = mix(glass, vec3(0.5, 0.47, 0.4), (1.0 - step(0.16, pane)) * 0.55);
  // Frame around the opening and a bar down its middle, a sill below.
  float fx = 0.09 / cellW;
  float fy = 0.09 / rowH;
  float opening = band(cx, 0.5 - 0.5 * winW - fx, 0.5 + 0.5 * winW + fx, aa.x) * band(cy, bottom - fy * 1.6, bottom + winH + fy, aa.y) * has;
  float bar = band(cx, 0.5 - fx * 0.35, 0.5 + fx * 0.35, aa.x) * step(seed, 0.75);
  vec3 frame = mix(vec3(0.78, 0.76, 0.72), wall * 0.62, step(0.7, fract(seed * 5.3)));
  // A cornice above the ground floor on some houses, and the shadow line under the eaves on all.
  if (kind != 3.0 && kind != 4.0) {
    float line = band(uv.y, storeyH - 0.12, storeyH + 0.12, fw.y) * step(0.45, fract(seed * 9.1)) * step(storeyH * 1.5, wallH);
    wall *= 1.0 + 0.12 * line;
    wall *= 1.0 - 0.3 * smoothstep(wallH - 0.55, wallH - 0.05, uv.y) * (1.0 - smoothstep(wallH, wallH + 0.1, uv.y));
  } else {
    // Metal sheets: fine ribs close up and joints every 6 m.
    float ribs = smoothstep(0.25, 0.06, fw.x);
    wall *= 1.0 + 0.09 * sin(uv.x * 15.7) * ribs;
    wall *= 1.0 - 0.18 * band(fract(uv.x / 6.0), 0.0, 0.012, fw.x / 6.0);
  }
  vec3 detail = mix(mix(wall, frame, opening), mix(glass, frame, bar), win);
  vec3 average = mix(wall, glass, winW * winH * 0.8 * has);
  diffuseColor.rgb = mix(average, detail, vis);
  // Curtained panes mirror less.
  glassPart = mix(winW * winH * 0.6 * has, win * (1.0 - bar) * (0.45 + 0.55 * step(0.16, pane)), vis);
  glassTone = pane * vis;

  // Darker towards the ground and into inside corners.
  float shade = 1.0 - 0.35 * (1.0 - smoothstep(0.0, 1.5, uv.y));
  float nearStart = vCorner.x * (1.0 - smoothstep(0.0, 1.2, uv.x));
  float nearEnd = vCorner.y * (1.0 - smoothstep(0.0, 1.2, wallLen - uv.x));
  shade *= 1.0 - 0.3 * max(nearStart, nearEnd);
  diffuseColor.rgb *= shade;
}
`;

/**
 * Adds what the glass mirrors after the lighting: `part` is the share of glass, `tone` (0 to 1) tilts each pane a
 * little, `f0` the share mirrored at a right angle. The geometry must be in world coordinates.
 */
const mirrorBody = (part: string, tone: string, f0: number, pos: string, normal: string) => /* glsl */ `
if (${part} > 0.01) {
  vec3 toEye = normalize(cameraPosition - ${pos});
  vec3 paneN = normalize(${normal} + vec3(${tone} - 0.5, fract(${tone} * 7.3) - 0.5, fract(${tone} * 3.7) - 0.5) * 0.012);
  float fresnel = ${f0.toFixed(2)} + ${(1 - f0).toFixed(2)} * pow(1.0 - clamp(dot(toEye, paneN), 0.0, 1.0), 5.0);
  outgoingLight = mix(outgoingLight, glassSky(reflect(-toEye, paneN)), fresnel * ${part});
}
#include <opaque_fragment>`;

/** Wall material for buildings; the geometry must carry wallUV, wallFacade and wallCorner. */
export function createFacadeMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBody}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${fragmentHead}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${fragmentBody}`)
      .replace('#include <opaque_fragment>', mirrorBody('glassPart', 'glassTone', 0.12, 'vGlassPos', 'vGlassNormal'));
    Object.assign(shader.uniforms, glassSkyUniforms());
  };
  material.customProgramCacheKey = () => 'facade-v3';
  return material;
}

/**
 * Adds a facade grid to the walls of the landmark models, from the world position alone:
 * 'glass' is a curtain wall of panes, 'windows' a masonry wall with a window every 3.2 m, 'gothic' stone
 * tracery: narrow tall windows between vertical ribs.
 */
export function addWallGrid(material: THREE.MeshPhongMaterial | THREE.MeshLambertMaterial, kind: 'glass' | 'windows' | 'gothic'): void {
  const body =
    kind === 'glass'
      ? `
  vec2 size = vec2(1.6, 1.8);
  vec2 id = floor(q / size);
  vec2 f = fract(q / size);
  float vis = smoothstep(2.0, 5.0, min(size.x / fw.x, size.y / fw.y));
  float tone = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  // Panes tilt a little differently, so each mirrors another part of the sky.
  vec3 pane = mix(diffuseColor.rgb * 0.45, vec3(0.42, 0.52, 0.62), 0.15 + 0.5 * tone);
  float line = 1.0 - band(f.x, 0.035, 0.965, fw.x / size.x) * band(f.y, 0.03, 0.97, fw.y / size.y);
  diffuseColor.rgb = mix(mix(diffuseColor.rgb * 0.45, vec3(0.42, 0.52, 0.62), 0.4), mix(pane, vec3(0.6, 0.62, 0.62), line), vis);
  glassPart = 1.0 - 0.75 * line * vis;
  glassTone = tone * vis;`
      : kind === 'gothic'
        ? `
  vec2 size = vec2(1.7, 5.2);
  vec2 id = floor(q / size);
  vec2 f = fract(q / size);
  float vis = smoothstep(3.0, 7.0, min(size.x / fw.x, size.y / fw.y));
  float tone = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  // Pointed head: the opening narrows over its upper part.
  float half2 = 0.24 * (1.0 - smoothstep(0.62, 0.84, f.y) * 0.95);
  float win = band(f.x, 0.5 - half2, 0.5 + half2, fw.x / size.x) * band(f.y, 0.16, 0.84, fw.y / size.y);
  win *= 1.0 - band(f.x, 0.485, 0.515, fw.x / size.x);
  float rib = 1.0 - band(f.x, 0.09, 0.91, fw.x / size.x);
  float course = 1.0 - band(f.y, 0.05, 0.95, fw.y / size.y);
  vec3 stone = diffuseColor.rgb * (1.0 + 0.16 * rib + 0.1 * course) * (1.0 - 0.16 * (1.0 - rib) * (1.0 - course));
  vec3 glass = mix(vec3(0.05, 0.055, 0.06), vec3(0.20, 0.24, 0.27), 0.6 * tone);
  diffuseColor.rgb = mix(mix(diffuseColor.rgb, glass, 0.22), mix(stone, glass, win), vis);
  glassPart = mix(0.08, win * 0.6, vis);
  glassTone = tone * vis;`
        : `
  vec2 size = vec2(3.2, 3.6);
  vec2 id = floor(q / size);
  vec2 f = fract(q / size);
  float vis = smoothstep(3.0, 7.0, min(size.x / fw.x, size.y / fw.y));
  float tone = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  float win = band(f.x, 0.31, 0.69, fw.x / size.x) * band(f.y, 0.3, 0.8, fw.y / size.y);
  float opening = band(f.x, 0.27, 0.73, fw.x / size.x) * band(f.y, 0.25, 0.83, fw.y / size.y);
  vec3 glass = mix(vec3(0.05, 0.06, 0.08), vec3(0.30, 0.38, 0.46), 0.6 * tone);
  vec3 detail = mix(mix(diffuseColor.rgb, vec3(0.7, 0.68, 0.64), opening * 0.6), glass, win);
  diffuseColor.rgb = mix(mix(diffuseColor.rgb, glass, 0.18), detail, vis);
  glassPart = mix(0.15, win, vis);
  glassTone = tone * vis;`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGridPos;\nvarying vec3 vGridNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGridPos = position;\nvGridNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vGridPos;\nvarying vec3 vGridNormal;\n${GLASS_SKY_GLSL}\nfloat band(float x, float a, float b, float aa) {\n  return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x));\n}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float glassPart = 0.0;
float glassTone = 0.0;
if (abs(vGridNormal.y) < 0.5) {
  vec2 along = normalize(vec2(-vGridNormal.z, vGridNormal.x) + 1e-6);
  vec2 q = vec2(dot(vGridPos.xz, along), vGridPos.y);
  vec2 fw = max(fwidth(q), vec2(1e-4));
${body}
}`,
      )
      .replace('#include <opaque_fragment>', mirrorBody('glassPart', 'glassTone', kind === 'glass' ? 0.32 : 0.12, 'vGridPos', 'vGridNormal'));
    Object.assign(shader.uniforms, glassSkyUniforms());
  };
  material.customProgramCacheKey = () => `wall-grid-v2-${kind}`;
}
