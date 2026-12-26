import { coursePoints, rowedPart, type Course } from '../route/courses';
import { svg } from './dom';

/** Room around the line for the boat's marker, in pixels of the drawing. */
const MARGIN = 11;

const line = (points: ReadonlyArray<readonly [number, number]>) => `M${points.map(([x, y]) => `${(x + MARGIN).toFixed(1)} ${(y + MARGIN).toFixed(1)}`).join('L')}`;

/** The course of a river with the part already rowed and the boat as a red point. Colours come from the style sheet. */
export class RiverCourse {
  readonly element: SVGElement;
  private readonly points: ReturnType<typeof coursePoints>;
  private readonly rowed = svg('path', { class: 'rowed' });
  private readonly boat = svg('circle', { class: 'boat', r: 8 });
  private drawn: string | undefined;

  /** `width` in pixels at the usual size; the style sheet scales the drawing. `back`: rowed from the end. */
  constructor(
    private readonly course: Course,
    width: number,
    distance?: number,
    back = false,
  ) {
    this.points = coursePoints(course, width);
    if (back) this.points.reverse();
    const w = Math.ceil(width + 2 * MARGIN);
    const h = Math.ceil(Math.max(...this.points.map((p) => p[1])) + 2 * MARGIN);
    this.element = svg('svg', { class: 'river', viewBox: `0 0 ${w} ${h}`, 'aria-hidden': 'true' }, svg('path', { class: 'course', d: line(this.points) }), this.rowed, this.boat);
    this.element.style.setProperty('--w', String(w));
    this.element.style.aspectRatio = `${w} / ${h}`;
    this.show(distance);
  }

  /** Puts the boat at `distance` metres; without one the whole river is drawn alike. */
  show(distance: number | undefined): void {
    const points = distance === undefined ? undefined : rowedPart(this.points, distance / this.course.length);
    const d = points ? line(points) : '';
    if (d === this.drawn) return;
    this.drawn = d;
    this.element.classList.toggle('plain', !points);
    this.rowed.setAttribute('d', d);
    this.boat.toggleAttribute('hidden', !points);
    if (!points) return;
    const [x, y] = points[points.length - 1];
    this.boat.setAttribute('cx', (x + MARGIN).toFixed(1));
    this.boat.setAttribute('cy', (y + MARGIN).toFixed(1));
  }
}
