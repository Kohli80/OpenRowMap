import { language } from './i18n';

/** Which build this is; filled in by vite.config.ts. */
declare const __BUILD__: { version: string; commit: string; date: string };
export const BUILD = __BUILD__;

/** "Version 0.1.0 · 1. Jänner 2027 · f0b9c7b" */
export function buildText({ version, commit, date } = BUILD): string {
  const day = new Intl.DateTimeFormat(language() === 'de' ? 'de-AT' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date));
  return ['Version ' + version, day, commit].filter(Boolean).join(' · ');
}
