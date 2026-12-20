// Footprint geometry shared by the route build and the app (add-realistic-buildings D2, D3).
// Keep this file free of imports so Node can load it directly from the build script.
// Rings are flat x, z pairs, open (the last point is not repeated).

/** Area of a ring, always positive. */
export function ringArea(ring: ArrayLike<number>): number {
  const n = ring.length / 2;
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1];
  return Math.abs(a) / 2;
}

/** Convex hull (Andrew's monotone chain), counter-clockwise in x/z, as [x, z] points. */
export function convexHull(ring: ArrayLike<number>): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < ring.length; i += 2) pts.push([ring[i], ring[i + 1]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Array<[number, number]> = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** A rectangle: centre, unit vector along its long side, and half extents. */
export interface Rect {
  cx: number;
  cz: number;
  /** Unit vector along the long side. */
  ux: number;
  uz: number;
  /** Half the long side. */
  halfLength: number;
  /** Half the short side. */
  halfWidth: number;
}

/** Minimum-area bounding rectangle of a ring (rotating over the hull edges). */
export function minAreaRect(ring: ArrayLike<number>): Rect {
  const hull = convexHull(ring);
  let best: Rect | undefined;
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [ax, az] = hull[i];
    const [bx, bz] = hull[(i + 1) % hull.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-9) continue;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, z] of hull) {
      const u = x * ux + z * uz;
      const v = -x * uz + z * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area >= bestArea) continue;
    bestArea = area;
    const cu = (minU + maxU) / 2;
    const cv = (minV + maxV) / 2;
    const cx = cu * ux - cv * uz;
    const cz = cu * uz + cv * ux;
    const du = (maxU - minU) / 2;
    const dv = (maxV - minV) / 2;
    // Keep u along the long side.
    best = du >= dv ? { cx, cz, ux, uz, halfLength: du, halfWidth: dv } : { cx, cz, ux: -uz, uz: ux, halfLength: dv, halfWidth: du };
  }
  return best ?? { cx: 0, cz: 0, ux: 1, uz: 0, halfLength: 0, halfWidth: 0 };
}
