import { t } from '../i18n';
import type { RouteId } from './routes';

/** The course of a river as a small drawing, for the menus, which show all routes before one is loaded. */
export interface Course {
  /** Metres to row. */
  length: number;
  /** Metres from the westernmost to the easternmost point. */
  width: number;
  /** x,y at even distances from start to end; north is up and the width is 1000. */
  points: string;
}

/** Read off path.bin of each route; test/courses.test.ts compares them. */
export const COURSES: Record<RouteId, Course> = {
  'linz-ottensheim': {
    length: 13488,
    width: 11265,
    points:
      '1000,102 982,116 967,132 953,150 940,169 927,187 913,205 897,220 877,231 856,239 836,250 814,257 792,256 771,248 751,237 730,229 709,222 687,215 665,213 642,214 620,218 598,223 576,228 554,231 531,231 509,225 488,216 468,208 448,197 431,183 414,167 397,152 384,133 372,115 355,100 337,85 320,71 305,54 293,35 280,17 262,4 240,0 217,1 195,7 175,18 156,29 136,40 117,52 98,64 79,77 60,88 40,98 19,108 0,120',
  },
  'london-thames': {
    length: 4131.5,
    width: 3313,
    points:
      '0,335 4,285 10,236 18,187 31,139 54,94 87,57 131,35 179,22 229,14 278,8 328,4 377,0 428,3 478,9 527,19 575,32 621,50 670,60 719,67 769,73 818,80 866,94 911,116 955,139 1000,159',
  },
  'geirangerfjord': {
    length: 19726,
    width: 13147,
    points:
      '80,0 71,19 63,38 54,57 46,76 38,95 30,115 23,134 17,154 11,174 6,194 3,215 0,236 1,256 8,276 22,291 40,301 59,308 79,314 99,321 118,330 136,341 153,352 170,365 186,378 201,392 217,406 233,419 250,431 269,441 288,449 308,455 328,459 349,461 370,462 391,462 411,460 432,457 452,452 472,446 492,439 511,432 529,422 547,410 563,397 577,381 589,365 600,347 611,329 623,312 634,294 645,277 655,258 668,242 684,228 702,218 722,212 742,209 763,207 784,208 805,210 825,215 845,221 864,230 882,240 899,251 916,264 931,278 944,295 956,312 969,327 984,342 1000,356',
  },
  'sydney-harbour': {
    length: 4441.1,
    width: 1775,
    points:
      '1000,619 999,557 994,496 979,433 961,373 947,313 935,252 905,198 857,156 799,132 743,107 691,73 639,40 581,12 520,0 458,3 398,16 339,38 280,63 223,89 166,111 105,121 50,150 10,200 1,261 0,323 5,384 11,446 18,511 22,572 25,634 28,696 31,758 32,823 41,884 64,942 83,1001 75,1062 57,1123 71,1184 82,1245',
  },
};

type Point = readonly [number, number];

const cache = new Map<Course, Point[]>();

/** The drawing's points, `scale` pixels for 1000 units. */
export function coursePoints(course: Course, scale: number): Point[] {
  let points = cache.get(course);
  if (!points) {
    points = course.points.split(' ').map((p) => p.split(',').map(Number) as unknown as Point);
    cache.set(course, points);
  }
  return points.map(([x, y]) => [(x * scale) / 1000, (y * scale) / 1000]);
}

/** Splits the drawing where the boat is: the points rowed so far, ending at the boat. */
export function rowedPart(points: Point[], share: number): Point[] {
  const at = Math.min(1, Math.max(0, share)) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(at));
  const [ax, ay] = points[i];
  const [bx, by] = points[i + 1];
  return [...points.slice(0, i + 1), [ax + (bx - ax) * (at - i), ay + (by - ay) * (at - i)]];
}

/** Seconds per 500 m that the menus reckon with. */
const USUAL_PACE = 130;

/** "etwa 18 Minuten", "etwa 1 Stunde 25" or "about 18 minutes", "about 1 hour 25 min"; from half an hour on in steps of 5 minutes. */
export function usualTime(metres: number): string {
  const exact = (metres / 500) * (USUAL_PACE / 60);
  const minutes = Math.max(1, exact < 30 ? Math.round(exact) : Math.round(exact / 5) * 5);
  if (minutes < 60) return `${t('etwa', 'about')} ${minutes} ${minutes === 1 ? t('Minute', 'minute') : t('Minuten', 'minutes')}`;
  const hours = Math.floor(minutes / 60);
  return `${t('etwa', 'about')} ${hours} ${hours === 1 ? t('Stunde', 'hour') : t('Stunden', 'hours')}${minutes % 60 ? ` ${t('{0}', '{0} min', String(minutes % 60))}` : ''}`;
}
