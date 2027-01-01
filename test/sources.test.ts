// @vitest-environment happy-dom
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { buildText } from '../src/build';
import { licenceTexts, sourceGroups } from '../src/hud/sources';
import { createSourcesPage } from '../src/hud/sourcesPage';
import { RECORDINGS, SOUNDS } from '../src/sound/soundList';
import { SURFACES } from '../src/world/surfaceList';

const all = sourceGroups().flatMap((g) => g.sources);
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
      expect(licenceTexts().some((l) => l.text.trim() === licence), name).toBe(true);
    }
  });

  it('carries the notice of the adapted noise function', () => {
    const notice = licenceTexts().find((l) => l.text.includes('Inigo Quilez'))!.text;
    expect(notice).toMatch(/Copyright © Inigo Quilez\s+Permission is hereby granted[\s\S]+THE SOFTWARE\.?\s*$/);
  });

  it('tells version, build and licence of the app', () => {
    const { version, license } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string; license: string };
    expect(text).toContain(`Version ${version}`);
    expect(license).toBe('GPL-3.0-only');
    expect(text).toContain('Freie Software unter der GPL-3.0');
    expect(buildText({ version: '1.2.3', commit: 'abc1234', date: '2027-01-01' })).toBe('Version 1.2.3 · 1. Jänner 2027 · abc1234');
  });

  it('links to the source code, as the licence asks', () => {
    const a = [...page.querySelectorAll<HTMLAnchorElement>('.about a')].find((l) => l.textContent === 'Quellcode auf GitHub');
    expect(a?.getAttribute('href')).toBe('https://github.com/Kohli80/OpenRowMap');
  });

  it('opens the forms for problems and ideas, filled in by ids that the forms have', () => {
    const urlOf = (label: string) => new URL([...page.querySelectorAll<HTMLAnchorElement>('.feedback a')].find((a) => a.textContent === label)!.href);
    const bug = urlOf('Fehler melden');
    expect(bug.pathname).toBe('/Kohli80/OpenRowMap/issues/new');
    expect(bug.searchParams.get('version')).toBe(buildText());
    expect(bug.searchParams.get('browser')).toBe(navigator.userAgent);
    for (const { searchParams } of [bug, urlOf('Idee vorschlagen')]) {
      const form = readFileSync(`.github/ISSUE_TEMPLATE/${searchParams.get('template')}`, 'utf8');
      for (const id of searchParams.keys()) if (id !== 'template') expect(form).toMatch(new RegExp(`id: ${id}\\s`));
    }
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
