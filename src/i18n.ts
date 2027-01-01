// The languages of the app. Both texts stand side by side where they are used: `t('Pause machen', 'Take a break')`.
// Call it when a text is shown, not when a module loads, so that a change of language reaches it.
// The log of the Bluetooth connection (`?debug=1`) stays German: it is sent to those who develop the app.

export const LANGUAGES = [
  { id: 'de', label: 'Deutsch' },
  { id: 'en', label: 'English' },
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

let current = firstLanguage();

export const language = (): Language => current;

export function setLanguage(next: Language): void {
  current = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

/** The text in the language of the app. */
export const t = (de: string, en: string): string => (current === 'de' ? de : en);
