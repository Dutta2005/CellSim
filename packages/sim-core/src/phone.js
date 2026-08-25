/**
 * Handset model and mobility (ground-truth track) generation.
 *
 * A "track" is the phone's *true* position over time — the thing the network
 * never actually knows. Everything downstream (RSSI, CDRs, trilateration) is
 * derived from it, and the point of the simulator is to compare the estimate
 * against it.
 *
 * Two mobility models are provided:
 *   - waypoint:    deterministic route, linearly interpolated
 *   - random walk: correlated (smooth-heading) walk at a configurable speed
 */

import { normaliseAngle, reflectIntoBounds } from './geometry.js';
import { DEFAULT_BOUNDS } from './towers.js';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/**
 * Luhn check digit, as used by the 15th digit of an IMEI.
 * @param {string} digits14
 */
function luhnCheckDigit(digits14) {
  let sum = 0;
  // The check digit is appended, so the rightmost of digits14 sits in a
  // doubled position when counting from the right of the final 15-digit number.
  for (let i = 0; i < digits14.length; i++) {
    let d = Number(digits14[digits14.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

/**
 * Build a Luhn-valid 15-digit IMEI.
 *
 * Structure: TAC (8 digits, identifies make/model) + serial (6) + check (1).
 * The TAC here is fictional — real TACs are allocated by the GSMA.
 *
 * @param {string} [tac8='35209800'] 8-digit Type Allocation Code
 * @param {string} [serial6='123456'] 6-digit serial
 */
export function makeImei(tac8 = '35209800', serial6 = '123456') {
  const base = `${tac8}${serial6}`;
  if (!/^\d{14}$/.test(base)) {
    throw new Error('IMEI base must be exactly 14 digits (8-digit TAC + 6-digit serial)');
  }
  return base + luhnCheckDigit(base);
}

/**
 * Validate a 15-digit IMEI's Luhn check digit.
 * @param {string} imei
 */
export function isValidImei(imei) {
  if (!/^\d{15}$/.test(imei)) return false;
  return luhnCheckDigit(imei.slice(0, 14)) === imei[14];
}

/**
 * Build a 15-digit IMSI: MCC (3) + MNC (2) + MSIN (10).
 * @param {number} mcc
 * @param {number} mnc
 * @param {string} msin10
 */
export function makeImsi(mcc = 404, mnc = 45, msin10 = '0012345678') {
  const imsi = `${String(mcc).padStart(3, '0')}${String(mnc).padStart(2, '0')}${msin10}`;
  if (!/^\d{15}$/.test(imsi)) throw new Error(`Invalid IMSI produced: ${imsi}`);
  return imsi;
}

// ---------------------------------------------------------------------------
// Handset
// ---------------------------------------------------------------------------

/**
 * A subscriber device. IMEI identifies the *hardware*, IMSI the *SIM* — the
 * distinction is the whole reason CEIR blacklisting works on IMEI: swapping the
 * SIM changes the IMSI but not the IMEI.
 */
export class Phone {
  /**
   * @param {object} args
   * @param {string} args.imei
   * @param {string} args.imsi
   * @param {string} [args.label] human-friendly name for the UI
   * @param {string} [args.msisdn] phone number, for CDR realism
   */
  constructor({ imei, imsi, label, msisdn }) {
    if (!isValidImei(imei)) {
      throw new Error(`IMEI ${imei} fails the Luhn check`);
    }
    this.imei = imei;
    this.imsi = imsi;
    this.label = label ?? `Device ${imei.slice(-4)}`;
    this.msisdn = msisdn ?? null;
  }
}

// ---------------------------------------------------------------------------
// Mobility models
// ---------------------------------------------------------------------------

/**
 * Correlated random walk.
 *
 * Heading is perturbed by a small Gaussian each step rather than redrawn
 * uniformly, which produces a smooth, plausible trajectory. An uncorrelated
 * (Brownian) walk would jitter in place and barely move — useless for
 * visualising a device travelling across a cell grid.
 *
 * @param {object} args
 * @param {{x:number,y:number}} args.start
 * @param {number} args.speedMps constant ground speed
 * @param {number} args.durationS total simulated duration
 * @param {number} args.dtSeconds sampling interval
 * @param {number} [args.turnStdDevRad] heading jitter per step
 * @param {number} [args.initialHeadingRad]
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} [args.bounds]
 * @param {{gaussian:Function, uniform:Function}} args.rng
 * @returns {import('../index.js').TrackSample[]}
 */
export function generateRandomWalkTrack({
  start,
  speedMps,
  durationS,
  dtSeconds,
  turnStdDevRad = 0.25,
  initialHeadingRad,
  bounds = DEFAULT_BOUNDS,
  rng,
}) {
  const samples = [];
  let pos = { x: start.x, y: start.y };
  let heading =
    initialHeadingRad ?? rng.uniform(-Math.PI, Math.PI);

  const stepCount = Math.floor(durationS / dtSeconds) + 1;
  for (let i = 0; i < stepCount; i++) {
    const t = i * dtSeconds;
    samples.push({ t, x: pos.x, y: pos.y });

    heading = normaliseAngle(heading + rng.gaussian(0, turnStdDevRad));
    const stride = speedMps * dtSeconds;
    const next = {
      x: pos.x + Math.cos(heading) * stride,
      y: pos.y + Math.sin(heading) * stride,
    };

    const reflected = reflectIntoBounds(next, heading, bounds);
    pos = { x: reflected.x, y: reflected.y };
    heading = reflected.heading;
  }

  return samples;
}

/**
 * Deterministic route through timestamped waypoints, resampled at a fixed
 * interval by linear interpolation. Speed between waypoints is implied by the
 * distance and the time delta.
 *
 * @param {object} args
 * @param {Array<{x:number,y:number,t:number}>} args.waypoints ascending in t
 * @param {number} args.dtSeconds
 * @returns {import('../index.js').TrackSample[]}
 */
export function generateWaypointTrack({ waypoints, dtSeconds }) {
  if (waypoints.length < 2) {
    throw new Error('A waypoint track needs at least 2 waypoints');
  }
  for (let i = 1; i < waypoints.length; i++) {
    if (waypoints[i].t <= waypoints[i - 1].t) {
      throw new Error('Waypoint timestamps must strictly increase');
    }
  }

  const tStart = waypoints[0].t;
  const tEnd = waypoints[waypoints.length - 1].t;
  const samples = [];

  let leg = 0;
  for (let t = tStart; t <= tEnd + 1e-9; t += dtSeconds) {
    while (leg < waypoints.length - 2 && t > waypoints[leg + 1].t) leg++;
    const a = waypoints[leg];
    const b = waypoints[leg + 1];
    const span = b.t - a.t;
    const frac = span === 0 ? 0 : (t - a.t) / span;
    samples.push({
      t,
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
    });
  }

  return samples;
}

/**
 * A default cross-town route that deliberately passes close to some towers and
 * through the weaker-coverage corners, so the error plot shows both regimes.
 * @param {number} durationS
 * @param {number} dtSeconds
 */
export function defaultRouteWaypoints(durationS = 1200) {
  const legs = [
    { x: 600, y: 600 },
    { x: 2400, y: 1200 },
    { x: 4300, y: 1500 },
    { x: 3400, y: 3000 },
    { x: 4400, y: 4400 },
    { x: 2200, y: 4200 },
    { x: 900, y: 3200 },
    { x: 1500, y: 1800 },
  ];
  const step = durationS / (legs.length - 1);
  return legs.map((p, i) => ({ ...p, t: i * step }));
}
