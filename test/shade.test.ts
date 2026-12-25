import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { installHaze } from '../src/world/atmosphere';
import { castShade, installShade, SHADE_LAYER, shadeUniforms } from '../src/world/shade';
import { Mesher } from '../src/world/mesher';
import { appendWallDetails, facadeStyle, NEAR_WALL } from '../src/world/wallDetails';
import type { Building } from '../src/route/routeFormat';

installHaze();
installShade();

describe('shade in the materials (add-shadows-and-sky-light)', () => {
  it('reaches the light of the lit materials', () => {
    const chunk = THREE.ShaderChunk as Record<string, string>;
    expect(chunk.fog_pars_fragment).toContain('vec2 shadeAt(');
    expect(chunk.lights_fragment_begin).toContain('directLight.color *= shadeSun;');
    expect(chunk.lights_fragment_begin).toContain('irradiance * shadeSky + shadeBack');
  });

  it('is installed only once', () => {
    installShade();
    expect((THREE.ShaderChunk as Record<string, string>).fog_pars_fragment.split('vec2 shadeAt(')).toHaveLength(2);
  });

  it('shares its uniforms between materials and copies all others', () => {
    const from = THREE.ShaderLib.lambert.uniforms;
    const a = THREE.UniformsUtils.clone(from);
    expect(a.shadeMap).toBe(shadeUniforms.shadeMap);
    expect(a.shadeFrame).toBe(shadeUniforms.shadeFrame);
    expect(a.diffuse).not.toBe(from.diffuse);
    expect(a.diffuse).toEqual(from.diffuse);
  });

  it('lets only meshes that every camera sees throw shadows', () => {
    const group = new THREE.Group();
    const wall = new THREE.Mesh();
    const railing = new THREE.Mesh();
    railing.layers.set(1);
    group.add(wall, railing);
    castShade(group);
    expect(wall.layers.isEnabled(SHADE_LAYER)).toBe(true);
    expect(railing.layers.isEnabled(SHADE_LAYER)).toBe(false);
  });
});

describe('parts on the walls (add-shadows-and-sky-light)', () => {
  const block = (color: number, levels = 7): Building => ({ base: 0, top: levels * 3 + 1, kind: 'residential', levels, roof: 'flat', roofHeight: 0, color, rings: [new Float32Array([0, 0, 30, 0, 30, 12, 0, 12])] });
  // The river runs along z = -20.
  const distance = (_x: number, z: number) => Math.abs(z + 20);
  const build = (b: Building, away = distance) => {
    const m = new Mesher();
    appendWallDetails(b, m, new THREE.Color(b.color), away);
    return m;
  };
  const blocks = Array.from({ length: 60 }, (_, i) => {
    const b = block(0xb0a890 + i * 257);
    b.rings = [b.rings[0].map((v, k) => v + (k % 2 ? 0 : i * 41.3))];
    return b;
  });

  it('stay close to the wall and below the roof', () => {
    for (const b of blocks) {
      const { positions } = build(b);
      expect(positions.length).toBeGreaterThan(0);
      const x0 = b.rings[0][0];
      // Least and greatest value per axis: one comparison each instead of one per corner.
      const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      positions.forEach((v, k) => {
        low[k % 3] = Math.min(low[k % 3], v);
        high[k % 3] = Math.max(high[k % 3], v);
      });
      [x0 - 1, b.base, -1].forEach((v, k) => expect(low[k]).toBeGreaterThan(v));
      [x0 + 31, b.top, 13].forEach((v, k) => expect(high[k]).toBeLessThan(v));
    }
  });

  it('put balconies on blocks of flats by the river only, on the side of the water', () => {
    const flats = blocks.filter((b) => facadeStyle(b, 30).flats);
    expect(flats.length).toBeGreaterThan(0);
    for (const b of flats) {
      const near = build(b);
      const far = build(b, (x, z) => distance(x, z) + NEAR_WALL);
      const reach = (m: Mesher, side: 1 | -1) => Math.max(...m.positions.filter((_, i) => i % 3 === 2).map((z) => (side < 0 ? -z : z - 12)));
      expect(reach(near, -1)).toBeCloseTo(0.95, 5);
      expect(reach(near, 1)).toBeLessThan(0.5);
      expect(reach(far, -1)).toBeLessThan(0.5);
    }
  });

  it('leaves sheds, halls and churches plain', () => {
    for (const kind of ['small', 'industrial', 'religious'] as const) expect(build({ ...block(0xb0a890), kind }).positions).toHaveLength(0);
  });
});
