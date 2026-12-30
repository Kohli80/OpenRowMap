// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TabletMode } from '../src/tabletMode';

/** A browser with fullscreen and wake lock, as far as the app uses them. */
let full: Element | null;
let visible: 'visible' | 'hidden';
let locks: Array<{ released: boolean; release: () => Promise<void> }>;
const on = () => locks.filter((l) => !l.released).length;
const settle = () => new Promise((r) => setTimeout(r, 0));
const change = (to: Element | null) => {
  full = to;
  document.dispatchEvent(new Event('fullscreenchange'));
};
const show = (state: typeof visible) => {
  visible = state;
  // The browser drops the locks of a hidden page by itself.
  if (state === 'hidden') for (const l of locks) l.released = true;
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  full = null;
  visible = 'visible';
  locks = [];
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible });
  document.documentElement.requestFullscreen = async () => change(document.documentElement);
  document.exitFullscreen = async () => change(null);
  const request = async () => {
    const lock = { released: false, release: async () => void (lock.released = true) };
    locks.push(lock);
    return lock;
  };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
});
// The app has one TabletMode for good; here each test brings its own.
const added: Array<[string, EventListener]> = [];
const add = document.addEventListener.bind(document);
document.addEventListener = ((type: string, listener: EventListener) => {
  added.push([type, listener]);
  add(type, listener);
}) as typeof document.addEventListener;
afterEach(() => {
  for (const [type, listener] of added.splice(0)) document.removeEventListener(type, listener);
});

describe('fullscreen and a screen that stays on', () => {
  it('switches fullscreen there and back; the screen stays on only meanwhile', async () => {
    const t = new TabletMode();
    await t.toggleFullscreen();
    await settle();
    expect(full).toBe(document.documentElement);
    expect(on()).toBe(1);
    await t.toggleFullscreen();
    await settle();
    expect(full).toBeNull();
    expect(on()).toBe(0);
  });

  it('keeps the screen on in a ride without fullscreen, and in fullscreen after the ride', async () => {
    const t = new TabletMode();
    await t.enter();
    await settle();
    expect(on()).toBe(1);
    change(null);
    await settle();
    expect(on()).toBe(1);
    change(document.documentElement);
    t.exit();
    await settle();
    expect(on()).toBe(1);
    change(null);
    await settle();
    expect(on()).toBe(0);
  });

  it('takes the lock again when the page comes back', async () => {
    const t = new TabletMode();
    await t.toggleFullscreen();
    await settle();
    show('hidden');
    await settle();
    expect(on()).toBe(0);
    show('visible');
    await settle();
    expect(on()).toBe(1);
  });

  it('gives back a lock that comes too late', async () => {
    const t = new TabletMode();
    void t.toggleFullscreen();
    void t.toggleFullscreen();
    await settle();
    await settle();
    expect(on()).toBe(full ? 1 : 0);
  });
});

describe('in a frame (keep-rower-connected)', () => {
  it('fills the screen with the page around it, and keeps it on when another route comes in fullscreen', async () => {
    const outer = new EventTarget() as EventTarget & Record<string, unknown>;
    outer.fullscreenElement = null;
    outer.documentElement = { requestFullscreen: async () => void (outer.fullscreenElement = {}) };
    const win = { document: outer, screen: { orientation: {} } } as unknown as Window;
    const t = new TabletMode(win);
    await t.enter();
    await settle();
    expect(t.full).toBe(true);
    expect(full).toBeNull();
    // The next page finds the screen filled already.
    locks.length = 0;
    expect(new TabletMode(win).full).toBe(true);
    await settle();
    expect(on()).toBe(1);
  });
});
