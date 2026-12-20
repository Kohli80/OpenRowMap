import type { RowerMetrics } from '../rower/types';

/**
 * Temporary raw metrics readout so simulated data can be checked in the browser.
 * Replaced by the real HUD in task 7.1.
 */
export function createDebugMetrics(parent: HTMLElement): (metrics: Readonly<RowerMetrics>, note?: string) => void {
  const el = document.createElement('pre');
  el.id = 'debug-metrics';
  el.style.cssText =
    'position:absolute;top:8px;left:8px;margin:0;padding:8px 12px;background:rgba(0,0,0,.55);' +
    'border-radius:6px;font:14px/1.4 ui-monospace,monospace;color:#fff;';
  parent.appendChild(el);

  return (metrics, note) => {
    const lines = Object.entries(metrics).map(([key, value]) => `${key.padEnd(14)} ${value}`);
    el.textContent = [note, ...lines].filter(Boolean).join('\n');
  };
}
