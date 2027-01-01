import { t } from '../i18n';
import type { BluetoothSupport } from '../rower/bleRower';
import { requirements, bluetoothAdvice, type Platform } from '../rower/platform';
import { button, el } from './dom';

type Problem = Exclude<BluetoothSupport, { ok: true }>;

export interface BluetoothDialogOptions {
  problem: Problem;
  platform: Platform;
  /** Looks again, e.g. after Bluetooth was switched on. */
  onCheck(): Promise<BluetoothSupport>;
}

/** Window in front of the menus: why no rowing machine can be connected here, and what it takes. */
export function showBluetoothDialog(root: HTMLElement, o: BluetoothDialogOptions): HTMLDialogElement {
  root.querySelector('.hud-dialog')?.remove();
  const dialog = el('dialog', 'hud-dialog');
  dialog.dataset.dialog = 'bluetooth';
  const title = el('h2', undefined, t('Rudergerät hier nicht verbindbar', 'No rowing machine can be connected here'));
  title.id = 'bluetooth-dialog-title';
  dialog.setAttribute('aria-labelledby', title.id);
  // Read from the top: else a small screen scrolls to the first button.
  title.tabIndex = -1;
  title.autofocus = true;

  const problem = el('p', 'lead');
  const remedy = el('p');
  const tell = (p: Problem) => {
    const advice = bluetoothAdvice(p.reason, o.platform);
    problem.textContent = advice.problem;
    remedy.textContent = advice.remedy;
  };
  tell(o.problem);

  const list = el('dl');
  for (const { system, needs } of requirements()) list.append(el('dt', undefined, system), el('dd', undefined, needs));

  const close = () => dialog.close();
  const result = el('p', 'warn');
  result.setAttribute('role', 'status');
  const again = button(t('Noch einmal prüfen', 'Check again'), () => {
    again.disabled = true;
    result.textContent = '';
    void o.onCheck().then((support) => {
      again.disabled = false;
      if (support.ok) return close();
      tell(support);
      result.textContent = t('Noch immer nicht verfügbar.', 'Still not available.');
    });
  }, 'secondary');
  again.dataset.action = 'check';
  const on = button(t('Ohne Rudergerät weiter', 'Go on without a rowing machine'), close, 'primary');
  on.dataset.action = 'close';
  const actions = el('div', 'actions');
  actions.append(on, again);

  dialog.append(
    title,
    problem,
    remedy,
    el('h3', undefined, t('Systemvoraussetzungen', 'System requirements')),
    list,
    el('p', 'note', t('Dazu Bluetooth ab Version 4.0, eingeschaltet, und unter Android bis Version 11 auch der Standort. Die Simulation läuft in jedem aktuellen Browser.', 'Also Bluetooth 4.0 or later, switched on, and up to Android 11 the location too. The simulation runs in every current browser.')),
    result,
    actions,
  );
  // Esc closes this window only and does not reach the menus behind it.
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove());
  root.append(dialog);
  dialog.showModal();
  return dialog;
}
