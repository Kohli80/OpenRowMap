import type { RowerMetrics } from '../rower/types';

/** Raw metrics and fps readout for development, shown with `?debug=1`. */
export function createDebugMetrics(parent: HTMLElement): (metrics: Readonly<RowerMetrics>, note?: string) => void {
  const el = document.createElement('pre');
  el.id = 'debug-metrics';
  parent.appendChild(el);

  return (metrics, note) => {
    const lines = Object.entries(metrics).map(([key, value]) => `${key.padEnd(14)} ${value}`);
    el.textContent = [note, ...lines].filter(Boolean).join('\n');
  };
}
