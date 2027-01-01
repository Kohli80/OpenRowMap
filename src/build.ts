import { locale, t } from './i18n';

/** Which build this is; filled in by vite.config.ts. */
declare const __BUILD__: { version: string; commit: string; date: string };
export const BUILD = __BUILD__;

/** "Version 0.1.0 · 1. Jänner 2027 · f0b9c7b" */
export function buildText({ version, commit, date } = BUILD): string {
  const day = new Intl.DateTimeFormat(locale(), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date));
  return [`${t('Version', 'Version')} ${version}`, day, commit].filter(Boolean).join(' · ');
}
