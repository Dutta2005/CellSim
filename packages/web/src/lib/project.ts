/**
 * Simulation-metres -> SVG-pixel projection.
 *
 * The map SVG uses a viewBox in PIXEL space rather than simulation metres. That
 * costs one projection step but buys predictable rendering: stroke widths and
 * font sizes in the stylesheet are real pixels, so the 2px-line / >=8px-marker
 * mark specs hold regardless of how wide the container happens to be.
 *
 * Orientation note: SVG's y axis points down and the projection does not flip
 * it, so a larger simulation y renders lower on screen. The seeded tower names
 * follow that convention (Northgate y=900 at the top, Southbank y=4100 at the
 * bottom), so the map reads north-up without any extra transform.
 */

import type { Bounds, Point } from '@cellsim/sim-core';

/** Side length of the map viewBox, in pixels. */
export const MAP_SIZE = 720;

/** Margin inside the viewBox, leaving room for axis ticks and off-map fixes. */
export const MAP_PAD = 46;

export interface Projector {
  /** Metres-per-pixel scale factor, uniform across both axes. */
  scale: number;
  x(metresX: number): number;
  y(metresY: number): number;
  /** Project a length (e.g. a range-estimate radius), not a coordinate. */
  r(metres: number): number;
}

/**
 * Build a projector for the given world bounds.
 *
 * The scale is deliberately uniform on both axes — a non-uniform scale would
 * render range-estimate circles as ellipses, which would misrepresent the
 * geometry the solver actually works with.
 */
export function makeProjector(bounds: Bounds): Projector {
  const spanX = Math.max(1e-9, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-9, bounds.maxY - bounds.minY);
  const inner = MAP_SIZE - MAP_PAD * 2;
  const scale = Math.min(inner / spanX, inner / spanY);

  // Centre the (possibly non-square) world inside the square viewBox.
  const offsetX = MAP_PAD + (inner - spanX * scale) / 2;
  const offsetY = MAP_PAD + (inner - spanY * scale) / 2;

  return {
    scale,
    x: (metresX) => offsetX + (metresX - bounds.minX) * scale,
    y: (metresY) => offsetY + (metresY - bounds.minY) * scale,
    r: (metres) => metres * scale,
  };
}

/** Build an SVG path `d` through every point. */
export function polylinePath(points: readonly Point[], proj: Projector): string {
  if (points.length === 0) return '';
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${proj.x(p.x).toFixed(1)} ${proj.y(p.y).toFixed(1)}`)
    .join(' ');
}

/**
 * Build an SVG path `d` that lifts the pen at every null.
 *
 * Unsolved timesteps must leave a visible gap in the estimated track rather
 * than a straight line bridging across them — bridging would imply the network
 * had a position it never actually recovered.
 */
export function segmentedPath(points: readonly (Point | null)[], proj: Projector): string {
  const parts: string[] = [];
  let penDown = false;

  for (const p of points) {
    if (p === null) {
      penDown = false;
      continue;
    }
    const cmd = penDown ? 'L' : 'M';
    parts.push(`${cmd}${proj.x(p.x).toFixed(1)} ${proj.y(p.y).toFixed(1)}`);
    penDown = true;
  }

  return parts.join(' ');
}

/**
 * Normalise a cell's signal into 0..1 for use as a visual intensity (bar width,
 * link opacity). 1 = right on top of the mast, 0 = at the edge of coverage.
 *
 * Expressed in *distance*, not dBm, and that is deliberate. In the log-distance
 * model `RSSI = txPower - referenceLoss - 10 n log10(d)`, so a linear ramp
 * between the RSSI at two reference distances is algebraically the same ramp as
 * a linear one between their `log10(d)` — and in the distance form both `n` and
 * `txPower` cancel out. That matters here because the path-loss exponent is a
 * slider (2 - 4.5): the same cell at the same place reads about -25 dBm at
 * n = 2 and about -110 dBm at n = 4.5, so *any* fixed dBm pair mis-scales at
 * most slider positions. The earlier version anchored at a textbook -110/-50
 * dBm and pegged every bar to ~100%, because `referenceLossDb` is 0 in this
 * model, which lifts every absolute level by roughly the reference loss.
 *
 * `rangeM` is the range *inferred* from RSSI, so this stays on the operator's
 * side of the glass — no ground truth is consulted.
 */
export function signalStrength(rangeM: number, coverageRadiusM: number, nearM = 50): number {
  if (!Number.isFinite(rangeM) || rangeM <= 0) return 1;
  if (coverageRadiusM <= nearM) return 1;
  const span = Math.log10(coverageRadiusM) - Math.log10(nearM);
  const t = (Math.log10(Math.max(rangeM, nearM)) - Math.log10(nearM)) / span;
  return Math.max(0, Math.min(1, 1 - t));
}
