// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showBluetoothDialog } from '../src/hud/bluetoothDialog';
import { bluetoothAdvice, platformName, platformOf } from '../src/rower/platform';

const UA = {
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  webView: 'Mozilla/5.0 (Linux; Android 14; SM-X200; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Safari/537.36',
  bluefy: 'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Version/3.9.3  Bluefy/3.9.3',
  safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  chromeIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1',
};
const name = (userAgent: string, maxTouchPoints = 0) => platformName(platformOf({ userAgent, maxTouchPoints }));

afterEach(() => document.body.replaceChildren());

describe('browser and system of the visitor', () => {
  it('tells them apart', () => {
    expect(name(UA.firefox)).toBe('Firefox auf Windows');
    expect(name(UA.edge)).toBe('Edge auf Windows');
    expect(name(UA.chromeAndroid)).toBe('Chrome auf Android');
    expect(name(UA.samsung)).toBe('Samsung Internet auf Android');
    expect(name(UA.safari)).toBe('Safari auf macOS');
    expect(name(UA.safari, 5)).toBe('Safari auf iPadOS');
    expect(name(UA.chromeIphone)).toBe('Chrome auf iOS');
    expect(name(UA.bluefy)).toBe('Bluefy auf iPadOS');
    expect(name('something else')).toBeUndefined();
  });

  it('gives advice that helps there', () => {
    const advice = (ua: string, reason: Parameters<typeof bluetoothAdvice>[0] = 'no-web-bluetooth') => bluetoothAdvice(reason, platformOf({ userAgent: ua }));
    expect(advice(UA.firefox).remedy).toContain('Chrome oder Edge');
    // On an iPhone only this browser helps, and it is not told to install itself.
    expect(advice(UA.chromeIphone).remedy).toContain('„Bluefy“ aus dem App Store');
    expect(advice(UA.bluefy).remedy).toContain('Aktualisiere Bluefy');
    expect(advice(UA.webView).problem).toContain('innerhalb einer anderen App');
    expect(advice(UA.edge).remedy).toContain('Aktualisiere Edge');
    expect(advice(UA.edge, 'no-adapter').remedy).toContain('Schalte Bluetooth ein');
    expect(advice(UA.edge, 'insecure-context').remedy).toContain('https://');
  });
});

describe('window about missing Bluetooth', () => {
  const open = (onCheck = vi.fn(async () => ({ ok: true }) as const)) => {
    const dialog = showBluetoothDialog(document.body, { problem: { ok: false, reason: 'no-adapter' }, platform: platformOf({ userAgent: UA.edge }), onCheck });
    return { dialog, onCheck, press: (action: string) => dialog.querySelector<HTMLButtonElement>(`[data-action=${action}]`)!.click() };
  };

  it('names the problem and the requirements and closes', () => {
    const { dialog, press } = open();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('kein Bluetooth verfügbar');
    expect(dialog.textContent).toContain('Systemvoraussetzungen');
    expect(dialog.textContent).toContain('ab Windows 10');
    press('close');
    expect(document.querySelector('.hud-dialog')).toBeNull();
  });

  it('goes away once Bluetooth is there', async () => {
    const { press, onCheck } = open();
    press('check');
    await vi.waitFor(() => expect(document.querySelector('.hud-dialog')).toBeNull());
    expect(onCheck).toHaveBeenCalledOnce();
  });

  it('stays while there is none', async () => {
    const { dialog, press } = open(vi.fn(async () => ({ ok: false, reason: 'no-adapter' }) as never));
    press('check');
    await vi.waitFor(() => expect(dialog.textContent).toContain('Noch immer nicht'));
    expect(dialog.isConnected).toBe(true);
  });
});
