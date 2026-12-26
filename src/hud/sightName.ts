import { el } from './dom';

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Point, Size {}

/** Where the name stands as seen from the sight. */
export type Side = 'above' | 'left' | 'right';

export interface Place {
  side: Side;
  /** Top left corner of the name. */
  x: number;
  y: number;
}

/** Length of the line between sight and name, the gap between both, and the least distance from the edge, at the usual size. */
const LINE = 38;
const GAP = 6;
const EDGE = 16;

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Finds a place for the name of a sight at `at`: above it, else beside it towards the middle of the picture, else on
 * the other side. Undefined when none is free of the edges and the `taken` corners. `before` is kept as long as it
 * fits, so that the name does not jump.
 */
export function placeName(at: Point, name: Size, view: Size, taken: Rect[], scale: number, before?: Side): Place | undefined {
  const reach = (LINE + GAP) * scale;
  if (at.x < 0 || at.x > view.width || at.y < 0 || at.y > view.height) return undefined;
  const beside: Side[] = at.x > view.width / 2 ? ['left', 'right'] : ['right', 'left'];
  const sides: Side[] = ['above', ...beside];
  for (const side of before ? [before, ...sides.filter((s) => s !== before)] : sides) {
    const x = side === 'above' ? at.x - name.width / 2 : side === 'left' ? at.x - reach - name.width : at.x + reach;
    const y = side === 'above' ? at.y - reach - name.height : at.y - name.height / 2;
    const rect = { x, y, ...name };
    const edge = EDGE * scale;
    if (x < edge || y < edge || x + name.width > view.width - edge || y + name.height > view.height - edge) continue;
    if (!taken.some((t) => overlaps(rect, t))) return { side, x, y };
  }
  return undefined;
}

/** The name of a sight in the picture with a thin line to it. */
export class SightName {
  readonly element = el('div', 'hud-sight');
  private readonly text = el('span', 'name');
  private readonly line = el('span', 'line');
  private side: Side | undefined;
  private sizes = new Map<string, Size>();

  constructor() {
    this.line.setAttribute('aria-hidden', 'true');
    this.element.append(this.text, this.line);
  }

  /** Size of a name on the screen. Measured once per name and forgotten when the window changes. */
  sizeOf(name: string): Size {
    let size = this.sizes.get(name);
    if (!size) {
      const probe = el('span', 'name', name);
      this.element.append(probe);
      size = { width: probe.offsetWidth, height: probe.offsetHeight };
      probe.remove();
      this.sizes.set(name, size);
    }
    return size;
  }

  forgetSizes(): void {
    this.sizes.clear();
  }

  place(at: Point, name: string, view: Size, taken: Rect[], scale: number): Place | undefined {
    return placeName(at, this.sizeOf(name), view, taken, scale, this.text.textContent === name ? this.side : undefined);
  }

  /** Shows the name at its place; without one it fades out where it was. */
  show(name?: string, at?: Point, place?: Place, scale = 1): void {
    if (!name || !at || !place) {
      this.element.classList.remove('shown');
      return;
    }
    if (this.text.textContent !== name) this.text.textContent = name;
    this.side = place.side;
    this.element.classList.add('shown');
    this.text.style.transform = `translate(${place.x.toFixed(1)}px, ${place.y.toFixed(1)}px)`;
    const length = LINE * scale;
    const [x, y, w, h] = place.side === 'above' ? [at.x - 1, at.y - length, 2, length] : [place.side === 'left' ? at.x - length : at.x, at.y - 1, length, 2];
    Object.assign(this.line.style, { transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`, width: `${w}px`, height: `${h}px` });
  }
}
