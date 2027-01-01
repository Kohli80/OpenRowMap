import * as THREE from 'three';
import { GLASS_SKY_GLSL, glassSkyUniforms } from './atmosphere';
import { SURFACE, SURFACE_GLSL, surfaceUniforms } from './surfaces';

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

/** GLSL: light from a room at night (add-night-mode D4). `pane` (0 to 1) differs from window to window. */
const ROOM_GLSL = /* glsl */ `
vec3 roomLight(float pane) {
  float tone = fract(pane * 17.3);
  vec3 lamp = tone < 0.62 ? vec3(1.0, 0.56, 0.22) : tone < 0.88 ? vec3(1.0, 0.72, 0.42) : vec3(0.72, 0.86, 1.0);
  return lamp * (0.45 + 0.6 * fract(pane * 41.9));
}
`;

const fragmentHead = /* glsl */ `
varying vec2 vWallUV;
varying vec4 vFacade;
varying vec2 vCorner;
varying vec3 vGlassPos;
varying vec3 vGlassNormal;
${GLASS_SKY_GLSL}${SURFACE_GLSL}${ROOM_GLSL}
uniform mat3 normalMatrix;
// 1 inside [a, b], 0 outside, with an edge about one pixel wide.
float band(float x, float a, float b, float aa) {
  return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x));
}
`;

const fragmentBody = /* glsl */ `
float glassPart = 0.0;
float glassTone = 0.0;
vec3 windowLight = vec3(0.0);
vec3 wallTilt = vec3(0.0);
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
  float storeys = floor(wallH / storeyH + 0.5);
  float column = floor(uv.x / cellW);
  // Ways of building: offices with bands of windows, blocks of flats with balconies, old houses with ornament.
  bool office = kind == 2.0 && storeys > 3.5 && seed > 0.3;
  bool flats = !office && storeys > 4.5 && (kind == 0.0 || kind == 6.0) && fract(seed * 17.3) > 0.35;
  bool old = !office && !flats && (kind == 0.0 || kind == 2.0 || kind == 6.0) && storeys > 1.5 && storeys < 10.5 && fract(seed * 23.9) > (storeys < 6.5 ? 0.35 : 0.15);
  // Long fronts are divided: strips between groups of windows, a heavy base, a lower top storey.
  float group = 3.0 + floor(fract(seed * 13.7) * 3.0);
  bool divided = !flats && kind != 3.0 && kind != 4.0 && kind != 5.0 && storeys > 2.5 && cells > 2.0 * group;
  // Every second or third cell of a block of flats is a loggia, in upright rows.
  bool balcony = flats && storey > 0.5 && wallLen > 9.0 && mod(column, seed > 0.7 ? 3.0 : 2.0) == 1.0;

  // The wall itself: brick where it is red, metal sheets or concrete on halls, else plaster.
  float code = kind == 3.0 || kind == 4.0 ? (seed > 0.35 ? ${SURFACE.sheet}.0 : ${SURFACE.concrete}.0) : ${SURFACE.plaster}.0;
  if (kind != 3.0 && wall.r > 1.9 * wall.b && wall.r > 1.4 * wall.g) code = ${SURFACE.brick}.0;
  else if (flats && wallH > 24.0) code = ${SURFACE.concrete}.0;
  vec2 uvX = dFdx(uv);
  vec2 uvY = dFdy(uv);
  vec3 surf = surfaceAt(code, uv, uvX, uvY);
  wall *= mix(1.0, surf.z, 0.8);
  // Direction of growing uv.x along the wall.
  vec3 along = normalize(cross(vec3(0.0, 1.0, 0.0), vGlassNormal));
  vec3 stepX = dFdx(vGlassPos);
  vec3 stepY = dFdy(vGlassPos);
  along *= dot(stepX, along) * uvX.x + dot(stepY, along) * uvY.x < 0.0 ? -1.0 : 1.0;
  wallTilt = (along * surf.x + vec3(0.0, surf.y, 0.0)) * 0.8;
  // Rain streaks and uneven ageing.
  float streak = texture2D(skyNoise, vec2(uv.x * 0.02 + seed, uv.y * 0.0015)).r;
  wall *= 1.09 - 0.12 * smoothstep(0.45, 0.85, streak) - 0.12 * (texture2D(skyNoise, uv * 0.0025 + seed).r - 0.5);

  // Every house has aged in its own way: soot in patches, plaster mended in another tone, damp at the foot.
  float age = fract(seed * 31.7);
  float soot = texture2D(skyNoise, uv * 0.0062 + seed * 3.0).r;
  float mended = texture2D(skyNoise, uv * vec2(0.011, 0.014) + seed * 7.0).r;
  wall *= 1.0 - (0.08 + 0.2 * age) * smoothstep(0.42, 0.8, soot);
  wall = mix(wall, wall * vec3(1.1, 1.06, 0.98), 0.8 * step(0.45, age) * smoothstep(0.62, 0.66, mended));
  float damp = 1.0 - smoothstep(0.1, 1.5, uv.y + (soot - 0.5) * 1.6);
  wall *= mix(vec3(1.0), vec3(0.72, 0.74, 0.66), damp * (0.35 + 0.5 * age));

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
  } else if (office) {
    winW = 0.95;
    winH = 0.52;
  } else if (balcony) {
    winW = 0.82;
    bottom = 0.03;
    winH = 0.78;
  } else if (old) {
    winW = 0.36;
    winH = 0.56;
    bottom = 0.24;
    if (storeys > 3.5 && storey > storeys - 1.5) {
      winH = 0.4;
      winW = 0.3;
    }
  }
  // No windows below the ground or above the eaves (gable ends stay plain).
  has *= step(0.2, uv.y) * step(uv.y, wallH - 0.3);

  // Fade the pattern out once a cell spans only a few pixels, so distant walls do not flicker.
  vec2 fw = max(fwidth(uv), vec2(1e-4));
  float vis = smoothstep(3.0, 7.0, min(cellW / fw.x, rowH / fw.y));
  vec2 aa = fw / vec2(cellW, rowH);
  float cx = fract(uv.x / cellW);
  float win = band(cx, 0.5 - 0.5 * winW, 0.5 + 0.5 * winW, aa.x) * band(cy, bottom, bottom + winH, aa.y) * has;

  // The glass lies back in the wall: look through the opening at what is behind, and see its sides and head.
  float depth = balcony ? 1.1 : 0.2;
  vec3 eye = cameraPosition - vGlassPos;
  vec2 sink = vec2(dot(eye, along), eye.y) * (depth / max(dot(eye, vGlassNormal), 0.12 * length(eye)));
  float ix = mix(cx, cx - sink.x / cellW, vis);
  float iy = mix(cy, cy - sink.y / rowH, vis);
  float seen = band(ix, 0.5 - 0.5 * winW, 0.5 + 0.5 * winW, aa.x) * band(iy, bottom, bottom + winH, aa.y);
  vec3 reveal = wall * (iy > bottom + winH ? 0.5 : 0.74);

  // The window lies back in the wall: its head and one jamb throw a shadow on it, as far as the sun stands.
  float sunN = dot(skySunDirection, vGlassNormal);
  vec2 throwOf = sunN > 0.05 ? min(vec2(dot(skySunDirection, along), skySunDirection.y) / sunN * depth, vec2(cellW, rowH)) : vec2(0.0);
  float fromTop = (bottom + winH - iy) * rowH;
  float fromSide = throwOf.x > 0.0 ? (0.5 + 0.5 * winW - ix) * cellW : (ix - 0.5 + 0.5 * winW) * cellW;
  float shadow = max(1.0 - smoothstep(throwOf.y - fw.y, throwOf.y + fw.y, fromTop), 1.0 - smoothstep(abs(throwOf.x) - fw.x, abs(throwOf.x) + fw.x, fromSide));
  // In the shade the upper edge is still darker, as less sky reaches it.
  shadow = sunN > 0.05 ? shadow : 0.6 * (1.0 - smoothstep(0.0, depth * 1.5, fromTop));

  // Glass: dark, a little lighter towards the top of each pane where it reflects the sky.
  vec3 glass = mix(vec3(0.12, 0.15, 0.18), vec3(0.14, 0.17, 0.15), fract(seed * 11.7));
  glass += vec3(0.08, 0.10, 0.12) * clamp((iy - bottom) / max(winH, 0.01), 0.0, 1.0);
  // Each pane differs: some mirror the sky, some have curtains.
  float pane = fract(sin(dot(vec2(floor(uv.x / cellW), kind == 3.0 ? 0.0 : storey), vec2(12.9898, 78.233)) + seed * 40.0) * 43758.5453);
  glass = mix(glass, vec3(0.34, 0.43, 0.52), 0.6 * smoothstep(0.45, 1.0, pane));
  glass = mix(glass, vec3(0.5, 0.47, 0.4), (1.0 - step(0.16, pane)) * 0.55);
  // Drapes at both sides of some windows of homes, in folds.
  float inPane = (ix - 0.5 + 0.5 * winW) / winW;
  float drape = office || kind == 3.0 || kind == 5.0 ? 0.0 : step(fract(pane * 23.7), 0.5) * step(min(inPane, 1.0 - inPane), 0.13 + 0.16 * fract(pane * 31.1));
  glass = mix(glass, mix(vec3(0.62, 0.58, 0.5), vec3(0.42, 0.33, 0.29), step(0.8, fract(pane * 5.7))) * (0.85 + 0.15 * sin(inPane * 95.0)), drape * 0.7);
  // Blinds let down part of the way behind some panes.
  float blind = step(0.72, fract(pane * 9.7)) * step(fromTop, rowH * winH * fract(pane * 5.1) * 0.8);
  glass = mix(glass, vec3(0.55, 0.54, 0.5), blind * 0.6);
  // Frame around the opening and a bar down its middle, a sill below.
  float fx = 0.09 / cellW;
  float fy = 0.09 / rowH;
  float opening = band(cx, 0.5 - 0.5 * winW - fx, 0.5 + 0.5 * winW + fx, aa.x) * band(cy, bottom - fy * 1.6, bottom + winH + fy, aa.y) * has;
  float bar = band(ix, 0.5 - fx * 0.35, 0.5 + fx * 0.35, aa.x) * (office ? 1.0 : step(seed, 0.75));
  if (old) bar = max(bar, band(iy, bottom + winH * 0.66, bottom + winH * 0.66 + fy * 0.5, aa.y));
  vec3 frame = mix(vec3(0.78, 0.76, 0.72), wall * 0.62, step(0.7, fract(seed * 5.3)));
  // A cornice above the ground floor on some houses, and the shadow line under the eaves on all.
  if (kind != 3.0 && kind != 4.0) {
    float line = band(uv.y, storeyH - 0.12, storeyH + 0.12, fw.y) * step(0.45, fract(seed * 9.1)) * step(storeyH * 1.5, wallH);
    wall *= 1.0 + 0.12 * line;
    // Shadow of the sill and of the window head's moulding.
    float under = band(cx, 0.5 - 0.5 * winW - fx, 0.5 + 0.5 * winW + fx, aa.x) * band(cy, bottom - 0.42 / rowH, bottom - fy * 1.6, aa.y) * has;
    wall *= 1.0 - 0.2 * under;
    // Rain runs off the ends of the sill and leaves dark tracks.
    float below = (bottom - cy) * rowH;
    float ends = abs(abs(cx - 0.5) - 0.5 * winW) * cellW;
    wall *= 1.0 - (0.1 + 0.25 * age) * has * step(0.0, below) * exp(-max(below, 0.0) / 0.8) * (1.0 - smoothstep(0.05, 0.22, ends)) * step(0.35, fract(pane * 13.3));
    if (old) {
      // Surrounds and a small roof over each window, a belt between the storeys, blocks at the foot and the corners.
      float surround = band(cx, 0.5 - 0.5 * winW - 0.26 / cellW, 0.5 + 0.5 * winW + 0.26 / cellW, aa.x) * band(cy, bottom - 0.14 / rowH, bottom + winH + 0.26 / rowH, aa.y) * has;
      float hood = band(cx, 0.5 - 0.5 * winW - 0.4 / cellW, 0.5 + 0.5 * winW + 0.4 / cellW, aa.x) * band(cy, bottom + winH + 0.26 / rowH, bottom + winH + 0.44 / rowH, aa.y) * has * step(0.5, storey);
      vec3 trim = mix(wall, vec3(0.8, 0.78, 0.72), 0.55);
      wall = mix(wall, trim, max(surround, hood));
      wall *= 1.0 - 0.22 * band(cy, bottom + winH + 0.18 / rowH, bottom + winH + 0.26 / rowH, aa.y) * step(0.01, surround + hood);
      float belt = band(cy, 0.0, 0.2 / rowH, aa.y) * step(0.5, storey) * step(uv.y, wallH);
      wall = mix(wall, trim, belt * 0.8);
      wall *= 1.0 - 0.18 * band(cy, 1.0 - 0.14 / rowH, 1.0, aa.y) * step(uv.y, wallH - storeyH * 0.5);
      float block = 1.0 - band(fract(uv.y / 0.55), 0.09, 0.91, fw.y / 0.55);
      float quoin = max(step(uv.y, storeyH * 0.9), 1.0 - step(0.6, min(uv.x, wallLen - uv.x)));
      wall *= 1.0 - 0.16 * block * quoin * smoothstep(0.35, 0.12, fw.y) * step(uv.y, wallH - 0.6);
    } else if (office) {
      // Panels: joints between the bands of windows.
      wall *= 1.0 - 0.2 * (1.0 - band(cx, 0.01, 0.99, aa.x)) * smoothstep(0.3, 0.1, fw.x);
    } else if (flats) {
      // Edges of the floors.
      wall *= 1.0 - 0.13 * (1.0 - band(cy, 0.012, 0.988, aa.y));
    }
    if (divided) {
      float edge = min(mod(uv.x, group * cellW), group * cellW - mod(uv.x, group * cellW));
      float strip = 1.0 - smoothstep(0.32 - fw.x, 0.32 + fw.x, edge);
      float beside = band(edge, 0.32, 0.62, fw.x);
      float base = step(uv.y, storeyH * (storeys > 6.5 ? 2.0 : 1.0));
      wall *= 1.0 + (0.12 * strip - 0.14 * beside) * (1.0 - base) - 0.08 * base;
      // Cornices above the base and below the top storey, each with its shadow.
      float over = storeyH * (storeys > 6.5 ? 2.0 : 1.0);
      float under2 = storeyH * (storeys - 1.0);
      wall *= 1.0 + 0.16 * (band(uv.y, over - 0.1, over + 0.3, fw.y) + band(uv.y, under2 - 0.1, under2 + 0.3, fw.y));
      wall *= 1.0 - 0.3 * (band(uv.y, over - 0.45, over - 0.1, fw.y) + band(uv.y, under2 - 0.45, under2 - 0.1, fw.y));
    }
    wall *= 1.0 - 0.3 * smoothstep(wallH - 0.55, wallH - 0.05, uv.y) * (1.0 - smoothstep(wallH, wallH + 0.1, uv.y));
  } else {
    // Joints every 6 m.
    wall *= 1.0 - 0.18 * band(fract(uv.x / 6.0), 0.0, 0.012, fw.x / 6.0);
  }
  frame *= 1.0 - 0.45 * shadow * win;
  glass *= 1.0 - 0.45 * shadow;
  vec3 detail = mix(mix(wall, frame, opening), mix(reveal, mix(glass, frame, bar), seen), win);
  if (balcony && has > 0.5) {
    // Floor slab and parapet in front of the loggia; between the two one looks into the shade.
    float wide = band(cx, 0.03, 0.97, aa.x);
    float rail = band(cy, 0.0, 1.05 / rowH, aa.y) * wide;
    vec3 front = seed > 0.55 ? mix(wall * 1.12, vec3(0.7), 0.3) : mix(glass, vec3(0.42, 0.5, 0.53), 0.75);
    detail = mix(detail * mix(1.0, 0.8, wide), front, rail);
    detail = mix(detail, vec3(0.62, 0.61, 0.58), (1.0 - band(cy, 0.16 / rowH, 1.0 - 0.02, aa.y)) * wide);
    win *= 1.0 - rail;
  }
  vec3 average = mix(wall, glass, winW * winH * 0.8 * has);
  wallTilt *= 1.0 - win * vis;
  diffuseColor.rgb = mix(average, detail, vis);
  // Curtained panes mirror less.
  glassPart = mix(winW * winH * 0.6 * has, win * seen * (1.0 - bar) * (1.0 - 0.6 * drape) * (0.45 + 0.55 * step(0.16, pane)) * (1.0 - 0.6 * blind) * (1.0 - 0.35 * shadow), vis);
  glassTone = pane * vis;

  if (nightLight > 0.5 && has > 0.0 && kind < 6.5 && kind != 5.0) {
    // Which windows are lit: about a third in homes, whole rooms of offices, most shops, few halls. Every house has its own share.
    bool shop = storey < 0.5 && (kind == 0.0 || kind == 2.0 || kind == 6.0) && seed > 0.4;
    float room = office ? floor(column / 3.0) : kind == 3.0 ? floor(column / 6.0) : column;
    float dice = fract(sin(dot(vec2(room, storey), vec2(39.346, 11.135)) + seed * 91.7) * 24634.6345);
    float share = shop ? 0.7 : (office ? 0.26 : kind == 3.0 ? 0.14 : 0.36) * (0.55 + 0.9 * fract(seed * 51.3));
    float on = step(dice, share);
    float colour = office || shop || kind == 3.0 ? fract(dice * 7.1 + 0.25) : pane;
    vec3 room3 = roomLight(colour);
    // Brighter towards the ceiling; curtains and blinds let less through.
    float inside = win * seen * (1.0 - 0.85 * bar) * (0.6 + 0.4 * clamp((iy - bottom) / max(winH, 0.01), 0.0, 1.0));
    inside *= (1.0 - 0.45 * drape) * (1.0 - 0.6 * blind) * (pane < 0.16 ? 0.6 : 1.0);
    // Further away the panes melt into their cell, then into the wall.
    float open = winW * winH * 0.75;
    float cell = smoothstep(1.2, 2.6, min(cellW / fw.x, rowH / fw.y));
    if (kind == 3.0) open *= step(wallH - 2.2, uv.y);
    vec3 far = mix(vec3(0.75, 0.45, 0.2) * share, room3 * on, cell) * open * step(uv.y, floor(wallH / rowH) * rowH);
    windowLight = mix(far, room3 * on * inside, vis) * (shop ? 1.15 : 0.9);
  }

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
const mirrorBody = (part: string, tone: string, f0: number, pos: string, normal: string, sky = 'glassSky') => /* glsl */ `
if (${part} > 0.01) {
  vec3 toEye = normalize(cameraPosition - ${pos});
  vec3 paneN = normalize(${normal} + vec3(${tone} - 0.5, fract(${tone} * 7.3) - 0.5, fract(${tone} * 3.7) - 0.5) * 0.012);
  float fresnel = ${f0.toFixed(2)} + ${(1 - f0).toFixed(2)} * pow(1.0 - clamp(dot(toEye, paneN), 0.0, 1.0), 5.0);
  outgoingLight = mix(outgoingLight, ${sky}(reflect(-toEye, paneN)), fresnel * ${part});
}
outgoingLight += windowLight;
#include <opaque_fragment>`;

/** The sky without clouds and sun, in the tint of bronze glass: on strongly curved glass their stretched images look like marble. */
const CLEAR_SKY_GLSL = /* glsl */ `
vec3 clearSky(vec3 R) {
  vec3 c = mix(skyHorizon, skyZenith, pow(max(R.y, 0.0), 0.55));
  return mix(skyHorizon * 0.3, c, smoothstep(-0.15, 0.2, R.y)) * vec3(1.0, 0.86, 0.68);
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
      .replace('#include <color_fragment>', `#include <color_fragment>\n${fragmentBody}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + normalMatrix * wallTilt);')
      .replace('#include <opaque_fragment>', mirrorBody('glassPart', 'glassTone', 0.12, 'vGlassPos', 'vGlassNormal'));
    Object.assign(shader.uniforms, glassSkyUniforms(), surfaceUniforms());
  };
  material.customProgramCacheKey = () => 'facade-v8';
  return material;
}

/** Wall with round-headed windows, shared by churches and classical fronts; needs f, fw, size, tone and the window's box. */
const ARCHED_GLSL = /* glsl */ `
// 1 inside an upright window of half width w (metres) from y0 to the crown of its round head at y1.
float arched(vec2 p, float w, float y0, float y1, vec2 fw) {
  float head = y1 - w;
  float d = p.y > head ? length(vec2(p.x, p.y - head)) - w : abs(p.x) - w;
  return (1.0 - smoothstep(-fw.x, fw.x, d)) * smoothstep(y0 - fw.y, y0 + fw.y, p.y);
}
`;

export type WallGrid = 'glass' | 'mullions' | 'windows' | 'gothic' | 'classic' | 'church' | 'palace' | 'strata';

/**
 * Adds a facade pattern to walls, placed by the attribute wallGrid (Mesher.geometry(true)):
 * 'glass' is a curtain wall of panes, 'mullions' tinted glass between close upright bars, one hall behind it, 'windows' a masonry wall with a window every 3.2 m, 'gothic' stone
 * tracery: narrow tall windows between vertical ribs, 'classic' two storeys of pilasters with arched windows
 * below and framed windows above (heights from the ground), 'palace' an arcade under storeys of framed windows between
 * flat pilasters, 'strata' concrete terraces over dark recessed glass (both from the ground), 'church' a row of tall arched windows (heights from
 * 0 at the ground to 1 at the eaves).
 */
export function addWallGrid(material: THREE.MeshPhongMaterial | THREE.MeshLambertMaterial, kind: WallGrid): void {
  const body =
    kind === 'classic'
      ? `
  vec2 size = vec2(6.4, 15.5);
  vec2 id = floor(q / size);
  vec2 p = vec2((fract(q.x / size.x) - 0.5) * size.x, mod(q.y, size.y));
  float vis = smoothstep(5.0, 12.0, size.x / fw.x);
  float tone = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  float upper = step(0.5, id.y);
  float on = step(0.0, q.y);
  vec3 stone = diffuseColor.rgb;
  // Paired pilasters at the cell borders, with capitals; courses of ashlar between them.
  float side = size.x * 0.5 - abs(p.x);
  float pilaster = band(side, 0.18, 1.0, fw.x) * band(p.y, 0.9, 12.6, fw.y);
  float capital = band(side, 0.08, 1.12, fw.x) * band(p.y, 11.6, 12.6, fw.y);
  float joint = (1.0 - band(fract(q.y / 0.62), 0.06, 0.94, fw.y / 0.62)) * smoothstep(0.3, 0.12, fw.y);
  vec3 wall = stone * (0.90 - 0.13 * joint);
  wall = mix(wall, stone * 1.05, pilaster);
  // Shadow beside each pilaster and under the entablature.
  wall *= 1.0 - 0.16 * band(side, 1.0, 1.22, fw.x) * band(p.y, 0.9, 12.6, fw.y);
  wall = mix(wall, stone * 1.1, capital);
  wall = mix(wall, stone * 1.06, band(p.y, 12.6, 15.5, fw.y));
  wall *= 1.0 - 0.3 * band(p.y, 14.1, 14.6, fw.y) - 0.16 * band(p.y, 12.5, 12.8, fw.y);
  // Below round-headed windows, above smaller ones in a frame with a pediment.
  float low = arched(vec2(p.x, p.y), 1.05, 3.6, 9.2, fw);
  float frameLow = arched(vec2(p.x, p.y), 1.45, 3.2, 9.6, fw);
  float high = band(p.x, -0.8, 0.8, fw.x) * band(p.y, 4.2, 7.8, fw.y);
  float gable = band(p.y, 8.7, 10.1 - 0.75 * abs(p.x), fw.y) * band(p.x, -1.8, 1.8, fw.x);
  float frameHigh = max(band(p.x, -1.5, 1.5, fw.x) * band(p.y, 3.2, 8.7, fw.y), gable);
  float win = mix(low, high, upper) * on;
  float frame = mix(frameLow, frameHigh, upper) * on;
  vec3 glass = mix(vec3(0.05, 0.055, 0.06), vec3(0.16, 0.19, 0.21), tone);
  vec3 detail = mix(mix(wall, stone * 1.08, frame), glass, win);
  diffuseColor.rgb = mix(stone * 0.88, detail, vis);
  glassPart = win * 0.5 * vis;
  glassTone = tone * vis;`
      : kind === 'palace'
        ? `
  float bay = 3.9;
  float x = (fract(q.x / bay) - 0.5) * bay;
  float up = step(5.6, q.y);
  float level = floor((q.y - 5.6) / 4.4);
  float h = mix(q.y, mod(q.y - 5.6, 4.4), up);
  float vis = smoothstep(4.0, 9.0, bay / fw.x);
  float tone = fract(sin(dot(vec2(floor(q.x / bay), level), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 stone = diffuseColor.rgb;
  float side = bay * 0.5 - abs(x);
  float joint = (1.0 - band(fract(q.y / 0.62), 0.06, 0.94, fw.y / 0.62)) * smoothstep(0.3, 0.12, fw.y) * (1.0 - up);
  vec3 wall = stone * (0.95 - 0.13 * joint);
  wall = mix(wall, stone * 1.08, band(side, -1.0, 0.42, fw.x) * up);
  wall *= 1.0 - 0.14 * band(side, 0.42, 0.6, fw.x) * up;
  // String course over the arcade, a thin one under every storey.
  wall *= 1.0 + 0.1 * band(q.y, 5.0, 5.6, fw.y) - 0.28 * band(q.y, 4.75, 5.0, fw.y) - 0.12 * band(h, 0.0, 0.16, fw.y) * up;
  float low = arched(vec2(x, q.y), 0.85, 0.7, 4.3, fw) * (1.0 - up);
  float frameLow = arched(vec2(x, q.y), 1.1, 0.5, 4.55, fw) * (1.0 - up);
  float high = band(x, -0.6, 0.6, fw.x) * band(h, 0.9, 3.1, fw.y) * up;
  float frameHigh = band(x, -0.85, 0.85, fw.x) * band(h, 0.65, 3.45, fw.y) * up;
  float on = step(0.0, q.y);
  float win = max(low, high) * on;
  vec3 glass = mix(vec3(0.05, 0.055, 0.06), vec3(0.17, 0.2, 0.23), tone);
  float bars = max(band(x, -0.04, 0.04, fw.x), band(h, 1.95, 2.03, fw.y) * up);
  glass = mix(glass, vec3(0.62, 0.6, 0.56), bars * 0.7);
  vec3 detail = mix(mix(wall, stone * 1.1, max(frameLow, frameHigh) * on), glass, win);
  diffuseColor.rgb = mix(mix(stone * 0.95, glass, 0.16), detail, vis);
  glassPart = mix(0.1, win * (1.0 - bars) * 0.6, vis);
  glassTone = tone * vis;`
      : kind === 'strata'
        ? `
  vec2 size = vec2(3.0, 4.6);
  float h = mod(q.y, size.y);
  float x = (fract(q.x / size.x) - 0.5) * size.x;
  float vis = smoothstep(3.0, 7.0, size.y / fw.y);
  float tone = fract(sin(dot(floor(q / size), vec2(12.9898, 78.233))) * 43758.5453);
  float recess = band(h, 2.2, 4.5, fw.y);
  // Marks of the boards the concrete was cast in.
  float board = (1.0 - band(fract(q.y / 0.55), 0.05, 0.95, fw.y / 0.55)) * smoothstep(0.3, 0.12, fw.y);
  vec3 wall = diffuseColor.rgb * (1.02 - 0.07 * board);
  vec3 glass = mix(vec3(0.07, 0.075, 0.08), vec3(0.2, 0.21, 0.21), tone) * (1.0 - 0.45 * smoothstep(3.4, 4.5, h));
  glass = mix(glass, vec3(0.16, 0.15, 0.14), 1.0 - band(abs(x), -1.0, size.x * 0.5 - 0.08, fw.x));
  diffuseColor.rgb = mix(diffuseColor.rgb * 0.68, mix(wall, glass, recess), vis);
  glassPart = recess * 0.35 * vis;
  glassTone = tone * vis;`
      : kind === 'church'
        ? `
  float bay = 5.2;
  float cell = floor(q.x / bay);
  vec2 p = vec2((fract(q.x / bay) - 0.5) * bay, q.y);
  float vis = smoothstep(5.0, 12.0, bay / fw.x);
  float tone = fract(sin(cell * 12.9898) * 43758.5453);
  // The head is a half ellipse, because heights run from 0 to 1.
  float head = clamp((p.y - 0.66) / 0.14, 0.0, 1.0);
  float half2 = 0.75 * sqrt(max(1.0 - head * head, 0.0));
  float up = band(p.y, 0.26, 0.80, fw.y);
  float win = band(p.x, -half2, half2, fw.x) * up;
  float frame = band(p.x, -half2 - 0.28, half2 + 0.28, fw.x) * band(p.y, 0.24, 0.83, fw.y);
  float strip = 1.0 - band(abs(p.x), -1.0, bay * 0.5 - 0.38, fw.x);
  vec3 wall = diffuseColor.rgb * (0.96 + 0.1 * strip);
  wall *= 1.0 - 0.28 * smoothstep(0.9, 0.99, p.y) - 0.15 * (1.0 - smoothstep(0.0, 0.07, p.y));
  vec3 glass = mix(vec3(0.05, 0.06, 0.07), vec3(0.17, 0.2, 0.23), tone);
  float bars = 1.0 - band(p.x, -0.05, 0.05, fw.x);
  vec3 detail = mix(mix(wall, diffuseColor.rgb * 1.12, frame), glass, win * bars);
  diffuseColor.rgb = mix(diffuseColor.rgb * 0.93, detail, vis);
  glassPart = win * bars * 0.6 * vis;
  glassTone = tone * vis;`
      : kind === 'mullions'
      ? `
  vec2 size = vec2(1.9, 3.1);
  vec2 f = fract(q / size);
  vec2 px = fw / size;
  float tone = fract(sin(dot(floor(q / size), vec2(12.9898, 78.233))) * 43758.5453);
  // Far away bars and joints melt into the glass instead of flickering.
  float bar = 1.0 - band(f.x, 0.06, 0.94, px.x);
  bar = mix(0.12, bar, smoothstep(1.5, 4.0, size.x / fw.x));
  float joint = (1.0 - band(f.y, 0.014, 0.986, px.y)) * smoothstep(2.0, 6.0, size.y / fw.y);
  float line = max(bar, joint * 0.5);
  vec3 tint = diffuseColor.rgb;
  diffuseColor.rgb = mix(tint * (0.85 + 0.3 * tone), mix(tint, vec3(0.2), 0.7), line);
  glassPart = 1.0 - 0.8 * line;
  // All panes lie in one smooth surface.
  glassTone = 0.5 + 0.2 * (tone - 0.5);`
      : kind === 'glass'
      ? `
  vec2 size = vec2(1.6, 1.8);
  vec3 tint = diffuseColor.rgb;
  vec2 id = floor(q / size);
  vec2 f = fract(q / size);
  float vis = smoothstep(2.0, 5.0, min(size.x / fw.x, size.y / fw.y));
  float tone = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  // Panes tilt a little differently, so each mirrors another part of the sky. Dark glass stays dark.
  float clear = clamp(dot(diffuseColor.rgb, vec3(0.33)) * 6.0, 0.2, 1.0);
  vec3 sheen = vec3(0.42, 0.52, 0.62) * clear;
  vec3 pane = mix(diffuseColor.rgb * 0.45, sheen, 0.15 + 0.5 * tone);
  float line = 1.0 - band(f.x, 0.035, 0.965, fw.x / size.x) * band(f.y, 0.03, 0.97, fw.y / size.y);
  diffuseColor.rgb = mix(mix(diffuseColor.rgb * 0.45, sheen, 0.4), mix(pane, vec3(0.6, 0.62, 0.62) * clear, line), vis);
  glassPart = (1.0 - 0.75 * line * vis) * mix(0.45, 1.0, clear);
  glassTone = tone * vis;
  // Behind panes four wide and two high lies one room. Light glass is a railing, with nothing behind it.
  if (nightLight > 0.5 && dot(tint, vec3(0.333)) < 0.32) {
    float room = fract(sin(dot(floor(id / vec2(4.0, 2.0)), vec2(39.346, 11.135))) * 24634.6345);
    float cell = smoothstep(1.0, 2.2, size.x / fw.x);
    windowLight = mix(vec3(0.75, 0.5, 0.26) * 0.3, roomLight(fract(room * 7.1)) * step(room, 0.38), cell) * (0.62 + 0.2 * tone) * (1.0 - 0.9 * line * vis);
  }`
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
  vec2 px = fw / size;
  float win = band(f.x, 0.32, 0.68, px.x) * band(f.y, 0.24, 0.8, px.y);
  // The glass lies back in the wall: look through the opening at what is behind.
  vec3 along = normalize(cross(vec3(0.0, 1.0, 0.0), vGridNormal));
  along *= dot(dFdx(vGridPos), along) * dFdx(q).x + dot(dFdy(vGridPos), along) * dFdy(q).x < 0.0 ? -1.0 : 1.0;
  vec3 eye = cameraPosition - vGridPos;
  vec2 sink = vec2(dot(eye, along), eye.y) * (0.35 / max(dot(eye, vGridNormal), 0.12 * length(eye)));
  vec2 g = f - sink / size * vis;
  float seen = band(g.x, 0.32, 0.68, px.x) * band(g.y, 0.24, 0.8, px.y);
  float opening = band(f.x, 0.27, 0.73, px.x) * band(f.y, 0.19, 0.84, px.y);
  vec3 stone = diffuseColor.rgb * 1.12;
  // Strips between groups of four windows, belts with a shadow under every fourth storey, a sill under each window.
  float edge = min(mod(q.x, size.x * 4.0), size.x * 4.0 - mod(q.x, size.x * 4.0));
  stone *= 1.0 + 0.1 * (1.0 - smoothstep(0.35 - fw.x, 0.35 + fw.x, edge)) - 0.13 * band(edge, 0.35, 0.65, fw.x);
  float belt = mod(q.y - 1.5, size.y * 4.0);
  stone *= 1.0 + 0.12 * band(belt, 0.02, 0.45, fw.y) - 0.26 * band(belt, size.y * 4.0 - 0.4, size.y * 4.0, fw.y);
  stone *= 1.0 - 0.16 * band(f.x, 0.27, 0.73, px.x) * band(f.y, 0.08, 0.19, px.y);
  vec3 glass = mix(vec3(0.05, 0.06, 0.08), vec3(0.30, 0.38, 0.46), 0.6 * tone);
  glass = mix(glass, vec3(0.5, 0.48, 0.43), step(0.82, fract(tone * 7.7)) * 0.6);
  // The window lies back in the wall: shadow of its head and of the jamb towards the sun.
  float sunN = dot(skySunDirection, vGridNormal);
  float drop = sunN > 0.05 ? min(skySunDirection.y / sunN * 0.35, 1.2) : 0.5;
  glass *= 1.0 - 0.5 * (1.0 - smoothstep(drop - fw.y, drop + fw.y, (0.8 - g.y) * size.y));
  float bars = max(band(g.x, 0.49, 0.51, px.x), band(g.y, 0.51, 0.53, px.y));
  float inPane = (g.x - 0.32) / 0.36;
  float drape = step(fract(tone * 23.7), 0.4) * step(min(inPane, 1.0 - inPane), 0.13 + 0.16 * fract(tone * 31.1));
  glass = mix(glass, vec3(0.56, 0.53, 0.46) * (0.85 + 0.15 * sin(inPane * 95.0)), drape * 0.6);
  glass = mix(glass, vec3(0.7, 0.68, 0.64), bars * 0.7);
  vec3 detail = mix(mix(stone, mix(stone, vec3(0.78, 0.76, 0.71), 0.45), opening), mix(stone * (g.y > 0.8 ? 0.5 : 0.74), glass, seen), win);
  diffuseColor.rgb = mix(mix(diffuseColor.rgb, glass, 0.18), detail, vis);
  glassPart = mix(0.15, win * seen * (1.0 - bars) * (1.0 - 0.6 * drape), vis);
  glassTone = tone * vis;
  if (nightLight > 0.5) {
    float on = step(fract(tone * 53.7), 0.3);
    float cell = smoothstep(1.2, 2.6, min(size.x / fw.x, size.y / fw.y));
    vec3 far = mix(vec3(0.75, 0.45, 0.2) * 0.3, roomLight(tone) * on, cell) * 0.18;
    windowLight = mix(far, roomLight(tone) * on * win * seen * (1.0 - 0.85 * bars) * (1.0 - 0.45 * drape), vis) * 0.9;
  }`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 wallGrid;\nvarying vec2 vGrid;\nvarying vec3 vGridPos;\nvarying vec3 vGridNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrid = wallGrid;\nvGridPos = position;\nvGridNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vGrid;\nvarying vec3 vGridPos;\nvarying vec3 vGridNormal;\n${GLASS_SKY_GLSL}${kind === 'mullions' ? CLEAR_SKY_GLSL : ''}${ROOM_GLSL}\nfloat band(float x, float a, float b, float aa) {\n  return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x));\n}${ARCHED_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float glassPart = 0.0;
float glassTone = 0.0;
vec3 windowLight = vec3(0.0);
if (abs(vGridNormal.y) < ${kind === 'glass' || kind === 'mullions' ? '0.92' : '0.5'}) {
  vec2 q = vGrid;
  vec2 fw = max(fwidth(q), vec2(1e-4));
${body}
}`,
      )
      .replace('#include <opaque_fragment>', mirrorBody('glassPart', 'glassTone', kind === 'glass' ? 0.32 : 0.12, 'vGridPos', 'vGridNormal', kind === 'mullions' ? 'clearSky' : 'glassSky'));
    Object.assign(shader.uniforms, glassSkyUniforms());
  };
  material.customProgramCacheKey = () => `wall-grid-v7-${kind}`;
}
