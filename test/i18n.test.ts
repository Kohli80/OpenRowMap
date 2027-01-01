// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { formatKm, formatMetres } from '../src/hud/format';
import { Hud } from '../src/hud/hud';
import { createSourcesPage } from '../src/hud/sourcesPage';
import { sourceGroups } from '../src/hud/sources';
import { LANGUAGES, LANGUAGE_KEY, preferredLanguage, setLanguage, t } from '../src/i18n';
import { usualTime } from '../src/route/courses';
import { ROUTES, tripText } from '../src/route/routes';
import { ConnectError, hintFor } from '../src/rower/connectError';
import { PROTOCOLS } from '../src/rower/protocols';
import { bluetoothAdvice, requirements } from '../src/rower/platform';

/** Letters and words that English has not. */
const GERMAN = /[äöüÄÖÜß„]|\b(und|der|die|das|nicht|mit|von|bis|ist|oder|auf|ein|noch|ab|Strecke|Gerät|Zeit|Puls)\b/;

const trips = Object.fromEntries(ROUTES.map(({ id }) => [id, { back: false, saved: 4210 }])) as never;

/** Every pair of texts in the code: `t('…', '…'`. */
function pairs(): { calls: number; found: Array<[string, string]> } {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !/i18n|languages/.test(f));
  const text = `('(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*")`;
  let calls = 0;
  const found: Array<[string, string]> = [];
  const plain = (literal: string) => literal.slice(1, -1).replace(/\\(.)/g, '$1');
  for (const f of files) {
    const code = readFileSync(`src/${f}`, 'utf8');
    calls += code.match(/(?<![\w.$])t\(/g)?.length ?? 0;
    for (const m of code.matchAll(new RegExp(`(?<![\\w.$])t\\(\\s*${text},\\s*${text}`, 'g'))) found.push([plain(m[1]), plain(m[2])]);
  }
  return { calls, found };
}
const placeholders = (text: string) => [...new Set(text.match(/\{\d\}/g))].sort().join();

afterEach(() => setLanguage('de'));

describe('languages', () => {
  it('has every text in every language, with the same values in it', async () => {
    const { calls, found } = pairs();
    // A text that is not written out as two plain strings could not be found in the files of the languages.
    expect(found).toHaveLength(calls);
    for (const [de, en] of found) expect(placeholders(de), en).toBe(placeholders(en));
    const needed = [...new Set(found.map(([, en]) => en))].sort();
    for (const { id } of LANGUAGES) {
      if (id === 'de' || id === 'en') continue;
      const { default: texts } = (await import(`../src/languages/${id}.ts`)) as { default: Record<string, string> };
      expect(Object.keys(texts).sort(), id).toEqual(needed);
      for (const [en, text] of Object.entries(texts)) {
        expect(text.trim(), `${id}: ${en}`).not.toBe('');
        expect(placeholders(text), `${id}: ${en}`).toBe(placeholders(en));
      }
    }
  });

  it('loads a language when it is chosen', async () => {
    await setLanguage('es');
    expect([t('Zurück', 'Back'), t('noch {0} bis {1}', '{0} to {1}', formatKm(9000), 'Linz')]).toEqual(['Volver', '9,0 km hasta Linz']);
    await setLanguage('fr');
    expect([t('Zurück', 'Back'), document.documentElement.lang]).toEqual(['Retour', 'fr']);
    await setLanguage('pt');
    expect([t('Zurück', 'Back'), usualTime(4131)]).toEqual(['Voltar', 'cerca de 18 minutos']);
    await setLanguage('zh');
    expect([t('Zurück', 'Back'), usualTime(19726), formatMetres(12345)]).toEqual(['返回', '约 1 小时 25 分', '12,345 m']);
    await setLanguage('hi');
    expect([t('Zurück', 'Back'), usualTime(4131)]).toEqual(['वापस', 'लगभग 18 मिनट']);
  });

  it('takes the first one of the browser that the app speaks, else English', () => {
    expect(preferredLanguage(['de-AT', 'en'])).toBe('de');
    expect(preferredLanguage(['it-IT', 'de'])).toBe('de');
    expect(preferredLanguage(['pt-BR', 'en'])).toBe('pt');
    expect(preferredLanguage(['en-US', 'de'])).toBe('en');
    expect(preferredLanguage(['nb-NO'])).toBe('en');
    expect(preferredLanguage([])).toBe('en');
  });

  it('remembers the choice; an unknown one does not count', async () => {
    for (const [stored, expected] of [['de', 'de'], ['en', 'en'], ['xx', preferredLanguage(navigator.languages)]]) {
      localStorage.setItem(LANGUAGE_KEY, stored);
      vi.resetModules();
      expect((await import('../src/i18n')).language(), stored).toBe(expected);
    }
    localStorage.clear();
  });

  it('writes numbers, times and routes as usual in the language', () => {
    setLanguage('en');
    expect(document.documentElement.lang).toBe('en');
    expect([formatKm(9000), formatMetres(2345), usualTime(4131)]).toEqual(['9.0 km', '2,345 m', 'about 18 minutes']);
    expect(tripText({ route: 'linz-ottensheim', back: true }).title).toBe('Ottensheim to Linz');
  });

  it('changes on the start screen, also the words that stay on the page', () => {
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const hud = new Hud(root);
    hud.setRoute({ route: 'linz-ottensheim', back: false });
    const onLanguage = vi.fn();
    const show = () => hud.showRoutes({ selected: 'linz-ottensheim', trips, onSelect: vi.fn(), onReverse: vi.fn(), onRide: vi.fn(), onSources: vi.fn(), onLanguage });
    show();
    const select = root.querySelector<HTMLSelectElement>('[data-action=language]')!;
    expect([select.value, ...[...select.options].map((o) => o.textContent)]).toEqual(['de', 'Deutsch', 'English', 'Español', 'Français', 'Português', '中文', 'हिन्दी']);
    select.value = 'en';
    select.dispatchEvent(new Event('change'));
    expect(onLanguage).toHaveBeenCalledWith('en');
    setLanguage('en');
    hud.relabel();
    show();
    expect(root.textContent).toContain('Where to today?');
    expect(root.textContent!.replace(/Deutsch|Español|Français|Português|中文|हिन्दी/g, '')).not.toMatch(GERMAN);
    hud.showConnect({ trip: { route: 'linz-ottensheim', back: false }, from: 4210, bluetooth: { ok: false, reason: 'no-adapter' }, onBack: vi.fn(), onBluetooth: vi.fn(), onSimulation: vi.fn(), onRequirements: vi.fn(), names: { on: true, onChange: vi.fn() } });
    expect(root.textContent).not.toMatch(GERMAN);
    hud.showFinish({ distance: 13488, elapsed: 3700, avgPace: 130, avgStrokeRate: 22, avgPower: 150, avgHeartRate: 140 }, { route: 'linz-ottensheim', back: false }, vi.fn());
    expect(root.textContent).not.toMatch(GERMAN);
    hud.update({ distance: 10, remaining: 13000, elapsed: 3, pace: 130, strokeRate: 20 });
    expect(root.querySelector('.hud-remaining')!.textContent).toBe('13.0 km to Ottensheim');
  });

  it('tells what is wrong with Bluetooth in English too', () => {
    setLanguage('en');
    const texts = [
      ...requirements().map((r) => r.needs),
      ...(['no-adapter', 'insecure-context', 'no-web-bluetooth'] as const).flatMap((r) => Object.values(bluetoothAdvice(r, { system: 'iPadOS', inApp: false }))),
      ...PROTOCOLS.flatMap((p) => [p.label, p.machines]),
      hintFor('gatt', new Error('x'))!,
      new ConnectError('services', 'x', 'y').userText,
    ];
    for (const text of texts) expect(text).not.toMatch(GERMAN);
  });

  it('has the sources in both languages, with the credits as their owners want them', () => {
    const credits = sourceGroups().flatMap((g) => g.sources.flatMap((s) => s.credits ?? []));
    setLanguage('en');
    for (const g of sourceGroups()) {
      expect(`${g.title} ${g.intro ?? ''}`).not.toMatch(GERMAN);
      for (const s of g.sources) expect(s.use).not.toMatch(GERMAN);
    }
    const page = createSourcesPage(vi.fn()).textContent!;
    for (const credit of credits) expect(page).toContain(credit);
    expect(page).toContain('Free software under the GPL-3.0');
  });
});
