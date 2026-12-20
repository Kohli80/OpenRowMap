import type { RowerMetrics } from '../rower/types';

/** Raw metrics and fps readout for development, shown with `?debug=1`. */
export function createDebugMetrics(parent: HTMLElement): (metrics: Readonly<RowerMetrics>, note?: string) => void {
  const el = document.createElement('pre');
  el.id = 'debug-metrics';
  el.style.cssText =
    'position:absolute;top:72px;left:16px;margin:0;padding:8px 12px;background:rgba(0,0,0,.55);' +
    'border-radius:6px;font:14px/1.4 ui-monospace,monospace;color:#fff;';
  parent.appendChild(el);

  return (metrics, note) => {
    const lines = Object.entries(metrics).map(([key, value]) => `${key.padEnd(14)} ${value}`);
    el.textContent = [note, ...lines].filter(Boolean).join('\n');
  };
}
