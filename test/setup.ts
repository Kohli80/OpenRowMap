import { setLanguage } from '../src/i18n';

// The tests read the German texts, whatever the language of the computer.
await setLanguage('de');
