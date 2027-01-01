// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatKm, formatMetres } from '../src/hud/format';
import { Hud } from '../src/hud/hud';
import { createSourcesPage } from '../src/hud/sourcesPage';
import { sourceGroups } from '../src/hud/sources';
import { LANGUAGE_KEY, preferredLanguage, setLanguage } from '../src/i18n';
import { usualTime } from '../src/route/courses';
import { ROUTES, tripText } from '../src/route/routes';
import { ConnectError, hintFor } from '../src/rower/connectError';
import { PROTOCOLS } from '../src/rower/protocols';
import { bluetoothAdvice, requirements } from '../src/rower/platform';

/** Letters and words that English has not. */
const GERMAN = /[äöüÄÖÜß„]|\b(und|der|die|das|nicht|mit|von|bis|ist|oder|auf|ein|noch|ab|Strecke|Gerät|Zeit|Puls)\b/;

const trips = Object.fromEntries(ROUTES.map(({ id }) => [id, { back: false, saved: 4210 }])) as never;

afterEach(() => setLanguage('de'));

describe('languages', () => {
  it('takes the first one of the browser that the app speaks, else English', () => {
    expect(preferredLanguage(['de-AT', 'en'])).toBe('de');
    expect(preferredLanguage(['fr-FR', 'de'])).toBe('de');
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
    expect([select.value, ...[...select.options].map((o) => o.textContent)]).toEqual(['de', 'Deutsch', 'English']);
    select.value = 'en';
    select.dispatchEvent(new Event('change'));
    expect(onLanguage).toHaveBeenCalledWith('en');
    setLanguage('en');
    hud.relabel();
    show();
    expect(root.textContent).toContain('Where to today?');
    expect(root.textContent!.replace('Deutsch', '')).not.toMatch(GERMAN);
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
