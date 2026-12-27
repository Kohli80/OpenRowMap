import type { ChaseCamera } from './chaseCamera';

// Mouse and touch move the camera: drag or one finger turns, wheel or two fingers change the distance, a double
// click or double tap goes back to the usual place and tells the app, which switches fullscreen.

/** Radians per pixel, for a screen SCREEN pixels high; a drag feels the same on all screens. */
const TURN = 0.005;
const SCREEN = 800;
const WHEEL = 0.0012;
/** Two taps within this time and distance are a double tap. */
const TAP_MS = 320;
const TAP_PIXELS = 30;
/** A finger that moves further than this does not tap. */
const STILL_PIXELS = 8;

export function attachCameraControls(canvas: HTMLElement, camera: Pick<ChaseCamera, 'orbit' | 'zoom' | 'reset'>, onDoubleTap?: () => void): void {
  const down = new Map<number, { x: number; y: number }>();
  let moved = 0;
  let several = false;
  let tap: { x: number; y: number; time: number } | undefined;
  const span = () => {
    const [a, b] = [...down.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    if (down.size === 0) {
      moved = 0;
      several = false;
    } else several = true;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = down.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    const before = down.size === 2 ? span() : 0;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved += Math.hypot(dx, dy);
    if (down.size === 2) camera.zoom(Math.max(before, 1) / Math.max(span(), 1));
    if (down.size > 2) return;
    // Two fingers moving together also turn the view, each its half.
    const scale = (TURN * SCREEN) / Math.max(300, canvas.clientHeight || SCREEN) / down.size;
    camera.orbit(dx * scale, dy * scale);
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId) || down.size > 0) return;
    canvas.classList.remove('dragging');
    if (e.type !== 'pointerup' || several || moved > STILL_PIXELS) {
      tap = undefined;
      return;
    }
    const time = e.timeStamp;
    if (tap && time - tap.time < TAP_MS && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < TAP_PIXELS) {
      camera.reset();
      onDoubleTap?.();
      tap = undefined;
    } else tap = { x: e.clientX, y: e.clientY, time };
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      // Lines and pages to pixels.
      camera.zoom(Math.exp(e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * WHEEL));
    },
    { passive: false },
  );
}
