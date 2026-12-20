import './style.css';
import { startApp } from './app';
import { parseAppParams } from './appParams';

const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const hudRoot = document.querySelector<HTMLElement>('#hud')!;

startApp(canvas, hudRoot, parseAppParams(window.location.search)).catch((err: unknown) => {
  console.error(err);
  const message = document.createElement('pre');
  message.style.cssText = 'position:absolute;top:8px;left:8px;padding:8px;background:#400;color:#fff;';
  message.textContent = `Fehler beim Start: ${err instanceof Error ? err.message : String(err)}`;
  hudRoot.append(message);
});
