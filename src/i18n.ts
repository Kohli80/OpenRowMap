// The languages of the app. German and English stand side by side where they are used: `t('noch {0}', '{0} to go', way)`.
// The other languages have a file each in `src/languages`, by the English text; it is loaded only when it is needed.
// What is missing there shows in English (test/i18n.test.ts finds it).
// Call it when a text is shown, not when a module loads, so that a change of language reaches it.
// The log of the Bluetooth connection (`?debug=1`) stays German: it is sent to those who develop the app.

export const LANGUAGES = [
  { id: 'de', label: 'Deutsch', locale: 'de-AT' },
  { id: 'en', label: 'English', locale: 'en-GB' },
  { id: 'es', label: 'Español', locale: 'es-ES' },
  { id: 'fr', label: 'Français', locale: 'fr-FR' },
  { id: 'pt', label: 'Português', locale: 'pt-PT' },
  { id: 'zh', label: '中文', locale: 'zh-CN' },
  { id: 'hi', label: 'हिन्दी', locale: 'hi-IN' },
] as const;

export type Language = (typeof LANGUAGES)[number]['id'];

export const LANGUAGE_KEY = 'openrowmap.language';

export const isLanguage = (v: unknown): v is Language => LANGUAGES.some((l) => l.id === v);

/** The first language of the visitor that the app speaks, else English. */
export function preferredLanguage(wanted: readonly string[]): Language {
  return wanted.map((l) => l.toLowerCase().split('-')[0]).find(isLanguage) ?? 'en';
}

/** The language chosen on this device, else that of the browser; storage may be blocked. */
function firstLanguage(): Language {
  let chosen: unknown;
  try {
    chosen = localStorage.getItem(LANGUAGE_KEY);
  } catch {
    // Not remembered.
  }
  return isLanguage(chosen) ? chosen : preferredLanguage(typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]));
}

const TEXTS: Partial<Record<Language, () => Promise<{ default: Record<string, string> }>>> = {
  es: () => import('./languages/es'),
  fr: () => import('./languages/fr'),
  pt: () => import('./languages/pt'),
  zh: () => import('./languages/zh'),
  hi: () => import('./languages/hi'),
};
const loaded = new Map<Language, Record<string, string>>();

let current = firstLanguage();

export const language = (): Language => current;

/** For numbers and dates. */
export const locale = (): string => LANGUAGES.find((l) => l.id === current)!.locale;

/** Loads the texts if need be, then changes the language; without the texts the app speaks English. */
export async function setLanguage(next: Language): Promise<void> {
  const use = () => {
    current = next;
    if (typeof document !== 'undefined') document.documentElement.lang = next;
  };
  const load = TEXTS[next];
  if (load && !loaded.has(next)) {
    try {
      loaded.set(next, (await load()).default);
    } catch {
      next = 'en';
    }
  }
  use();
}

/** The text in the language of the app, with the values in place of {0}, {1} … */
export function t(de: string, en: string, ...values: string[]): string {
  const text = current === 'de' ? de : (loaded.get(current)?.[en] ?? en);
  return values.length ? text.replace(/\{(\d)\}/g, (_, i: string) => values[Number(i)]) : text;
}
