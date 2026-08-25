/**
 * Plane geometry helpers.
 *
 * Positions are plain { x, y } in **metres** on a flat local grid rather than
 * lat/long. Real networks work in WGS-84, but for a 5 km x 5 km scenario the
 * curvature error is negligible and a local ENU-style grid keeps the
 * trilateration linear algebra readable. See README for how to swap in
 * geodetic coordinates.
 */

/** Euclidean distance in metres between two points. */
export function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/** Clamp n into [min, max]. */
export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

/**
 * Keep a moving point inside the scenario bounds by reflecting its heading off
 * the walls, rather than clamping (which would make the phone "stick" to an
 * edge and produce unrealistic, degenerate tower geometry).
 *
 * @param {{x:number,y:number}} pos
 * @param {number} heading radians
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} bounds
 * @returns {{x:number, y:number, heading:number}}
 */
export function reflectIntoBounds(pos, heading, bounds) {
  let { x, y } = pos;
  let h = heading;

  if (x < bounds.minX) {
    x = bounds.minX + (bounds.minX - x);
    h = Math.PI - h;
  } else if (x > bounds.maxX) {
    x = bounds.maxX - (x - bounds.maxX);
    h = Math.PI - h;
  }

  if (y < bounds.minY) {
    y = bounds.minY + (bounds.minY - y);
    h = -h;
  } else if (y > bounds.maxY) {
    y = bounds.maxY - (y - bounds.maxY);
    h = -h;
  }

  return {
    x: clamp(x, bounds.minX, bounds.maxX),
    y: clamp(y, bounds.minY, bounds.maxY),
    heading: normaliseAngle(h),
  };
}

/** Wrap an angle into (-PI, PI]. */
export function normaliseAngle(radians) {
  let a = radians;
  while (a <= -Math.PI) a += 2 * Math.PI;
  while (a > Math.PI) a -= 2 * Math.PI;
  return a;
}

/**
 * Percentile of a numeric array using linear interpolation.
 * Sorts a copy, so the caller's array is untouched.
 * @param {number[]} values
 * @param {number} p 0..1
 */
export function percentile(values, p) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const idx = clamp(p, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/** Arithmetic mean. */
export function mean(values) {
  if (values.length === 0) return NaN;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/** Root mean square. */
export function rms(values) {
  if (values.length === 0) return NaN;
  return Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length);
}
