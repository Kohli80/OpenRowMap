import { language, setLanguage, t } from './i18n';
import './style.css';
import { startApp } from './app';
import { parseAppParams } from './appParams';

const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const hudRoot = document.querySelector<HTMLElement>('#hud')!;

setLanguage(language()).then(() => startApp(canvas, hudRoot, parseAppParams(window.location.search))).catch((err: unknown) => {
  console.error(err);
  const message = document.createElement('pre');
  message.style.cssText = 'position:absolute;right:8px;bottom:24px;margin:0;max-width:50vw;padding:8px;white-space:pre-wrap;background:#400;color:#fff;';
  message.textContent = `${t('Fehler beim Start', 'The app could not start')}: ${err instanceof Error ? err.message : String(err)}`;
  hudRoot.append(message);
});
