// @vitest-environment happy-dom
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { LICENCE_TEXTS, SOURCE_GROUPS } from '../src/hud/sources';
import { createSourcesPage } from '../src/hud/sourcesPage';
import { RECORDINGS, SOUNDS } from '../src/sound/soundList';
import { SURFACES } from '../src/world/surfaceList';

const all = SOURCE_GROUPS.flatMap((g) => g.sources);
const page = createSourcesPage(() => {});
const text = page.textContent ?? '';

describe('sources and licences', () => {
  it('shows every credit of every route word for word', () => {
    const routes = readdirSync('public/routes', { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(routes.length).toBeGreaterThanOrEqual(3);
    for (const { name } of routes) {
      const { attribution } = JSON.parse(readFileSync(`public/routes/${name}/route.json`, 'utf8')) as { attribution: string[] };
      expect(attribution.length).toBeGreaterThan(0);
      for (const credit of attribution) expect(text, name).toContain(credit);
    }
  });

  it('names every shipped library with its full licence text', () => {
    const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };
    for (const name of Object.keys(dependencies)) {
      const licence = readFileSync(`node_modules/${name}/LICENSE`, 'utf8').trim();
      expect(LICENCE_TEXTS.some((l) => l.text.trim() === licence), name).toBe(true);
    }
  });

  it('carries the notice of the adapted noise function', () => {
    const notice = LICENCE_TEXTS.find((l) => l.text.includes('Inigo Quilez'))!.text;
    expect(notice).toMatch(/Copyright © Inigo Quilez\s+Permission is hereby granted[\s\S]+THE SOFTWARE\.?\s*$/);
  });

  it('links the word basemap.at in its credit, as its owner asks', () => {
    const credit = [...page.querySelectorAll('.credit')].find((c) => c.textContent!.startsWith('Datenquelle'))!;
    const a = credit.querySelector('a')!;
    expect([a.textContent, a.getAttribute('href')]).toEqual(['basemap.at', 'https://basemap.at/']);
  });

  it('names every surface taken from Poly Haven', () => {
    for (const { asset } of SURFACES) if (asset) expect(text).toContain(asset);
  });

  it('names every recording with its author, page and licence, and lists none that is not used', () => {
    const used = new Set(Object.values(SOUNDS).map((s) => s.from));
    for (const [id, r] of Object.entries(RECORDINGS)) {
      const entry = all.find((s) => s.name === r.title);
      expect(entry, r.title).toMatchObject({ url: r.page, by: r.by });
      expect(entry!.licence!.label).toBe(r.licence);
      expect(entry!.use, id).toBeTruthy();
      expect(used.has(id as keyof typeof RECORDINGS), id).toBe(true);
    }
  });

  it('links only to https pages, in a tab of their own', () => {
    const links = [...page.querySelectorAll('a')];
    expect(links.length).toBeGreaterThan(10);
    for (const a of links) {
      expect(a.getAttribute('href')).toMatch(/^https:\/\/\S+$/);
      expect(a.target).toBe('_blank');
      expect(a.rel).toContain('noopener');
    }
  });

  it('says of every source what it is used for, and lists none twice', () => {
    for (const s of all) expect(s.use.length, s.name).toBeGreaterThan(3);
    expect(new Set(all.map((s) => s.name)).size).toBe(all.length);
  });

  it('has a way back without a keyboard', () => {
    const onBack = vi.fn();
    const back = createSourcesPage(onBack).querySelector('button')!;
    expect(back.textContent).toBe('Zurück');
    back.click();
    expect(onBack).toHaveBeenCalledOnce();
  });
});
