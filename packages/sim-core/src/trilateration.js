/**
 * Trilateration engine: tower positions + range estimates -> position fix.
 *
 * Two stages, because neither alone is good enough:
 *
 * 1. LINEAR LEAST SQUARES (closed form).
 *    Squaring the circle equations and differencing them against a reference
 *    tower removes the quadratic terms, leaving an over-determined linear
 *    system solvable in one shot. Exact when the ranges are exact, and needs no
 *    initial guess — but with noisy ranges the squaring step distorts the error
 *    distribution and biases the fix.
 *
 * 2. LEVENBERG-MARQUARDT refinement (iterative).
 *    Minimises the *true* nonlinear residual sum w_i (||p - t_i|| - r_i)^2,
 *    starting from the stage-1 fix. This is the estimator you actually want
 *    under noise; stage 1 exists to hand it a good starting point so it
 *    converges in a handful of iterations and cannot wander into a local
 *    minimum on the wrong side of the tower cluster.
 *
 *    Damping is not optional here. Plain Gauss-Newton diverges badly on this
 *    problem: with only 3 noisy readings there is a single degree of freedom,
 *    the range circles have no common intersection, and an undamped step can
 *    throw the fix thousands of kilometres off the map. LM adapts the damping
 *    term and rejects any step that fails to reduce the cost, so the worst case
 *    degrades to "no better than the closed-form seed" instead of exploding.
 *
 * The engine is deliberately pure geometry — it takes distances, not RSSI. That
 * keeps it testable in isolation and means it can be reused unchanged for
 * TDoA-derived ranges (see the stretch goals in the README).
 */

import { lusolve } from 'mathjs';

/** @typedef {import('../index.js').Reading} Reading */
/** @typedef {import('../index.js').SolverConfig} SolverConfig */

export const DEFAULT_SOLVER = {
  /** Run the Gauss-Newton stage after the closed-form solve. */
  refine: true,
  /**
   * How to weight readings. RSSI range error is multiplicative, so absolute
   * error grows with distance and variance scales as r^2 — making 1/r^2 the
   * statistically motivated default. 'uniform' is provided for comparison, to
   * show how much the weighting is actually buying you.
   */
  weighting: /** @type {'inverse-square'|'inverse'|'uniform'} */ ('inverse-square'),
  maxIterations: 25,
  /** Stop when the position update falls below this, in metres. */
  convergenceM: 1e-9,
  minReadings: 3,
};

/**
 * @param {Reading} reading
 * @param {SolverConfig['weighting']} mode
 */
function weightFor(reading, mode) {
  if (reading.weight != null) return reading.weight;
  const r = Math.max(reading.distanceM, 1);
  if (mode === 'uniform') return 1;
  if (mode === 'inverse') return 1 / r;
  return 1 / (r * r);
}

/**
 * Solve the 2x2 weighted normal equations  (A^T W A) p = A^T W b.
 * Returns null if the system is singular (collinear towers, duplicate sites).
 *
 * @param {number[][]} A  n x 2
 * @param {number[]} b    length n
 * @param {number[]} w    length n
 */
function solveNormalEquations(A, b, w) {
  // Build A^T W A and A^T W b by hand — it is only 2x2, and doing it directly
  // avoids materialising an n x n diagonal weight matrix.
  let a11 = 0, a12 = 0, a22 = 0, r1 = 0, r2 = 0;
  for (let i = 0; i < A.length; i++) {
    const [p, q] = A[i];
    const wi = w[i];
    a11 += wi * p * p;
    a12 += wi * p * q;
    a22 += wi * q * q;
    r1 += wi * p * b[i];
    r2 += wi * q * b[i];
  }

  const M = [
    [a11, a12],
    [a12, a22],
  ];

  // Reject near-singular geometry before handing it to the solver, so we return
  // a clean reason instead of NaNs or a wild fix.
  const det = a11 * a22 - a12 * a12;
  const scale = Math.max(Math.abs(a11), Math.abs(a22), 1e-30);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12 * scale * scale) return null;

  try {
    const solution = lusolve(M, [[r1], [r2]]);
    const x = Number(solution[0][0]);
    const y = Number(solution[1][0]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  } catch {
    return null;
  }
}

/**
 * Stage 1 — closed-form linearised solve.
 *
 * For each non-reference tower i, subtracting the reference circle equation
 * from circle i cancels the x^2 + y^2 terms and yields
 *
 *   2(xi - xr)*x + 2(yi - yr)*y = (xi^2 + yi^2) - (xr^2 + yr^2) - ri^2 + rr^2
 *
 * @param {Reading[]} readings
 * @param {SolverConfig} config
 */
function linearSolve(readings, config) {
  // Use the nearest tower as the reference: its range estimate is the most
  // reliable, and it appears in every row of the system.
  let refIdx = 0;
  for (let i = 1; i < readings.length; i++) {
    if (readings[i].distanceM < readings[refIdx].distanceM) refIdx = i;
  }
  const ref = readings[refIdx];

  const A = [];
  const b = [];
  const w = [];

  for (let i = 0; i < readings.length; i++) {
    if (i === refIdx) continue;
    const t = readings[i];
    A.push([2 * (t.x - ref.x), 2 * (t.y - ref.y)]);
    b.push(
      t.x * t.x + t.y * t.y - (ref.x * ref.x + ref.y * ref.y) - t.distanceM * t.distanceM + ref.distanceM * ref.distanceM
    );
    // Row weight follows reading i. The reference's own reliability scales every
    // row equally, so it drops out as a common factor.
    w.push(weightFor(t, config.weighting));
  }

  return solveNormalEquations(A, b, w);
}

/**
 * Weighted sum of squared range residuals — the cost LM is minimising.
 * @param {{x:number,y:number}} p
 * @param {Reading[]} readings
 * @param {SolverConfig['weighting']} weighting
 */
function weightedCost(p, readings, weighting) {
  let sum = 0;
  for (const reading of readings) {
    const d = Math.hypot(p.x - reading.x, p.y - reading.y);
    const residual = d - reading.distanceM;
    sum += weightFor(reading, weighting) * residual * residual;
  }
  return sum;
}

/**
 * Stage 2 — Levenberg-Marquardt on the true nonlinear residuals.
 *
 * LM interpolates between Gauss-Newton (fast near the solution) and gradient
 * descent (safe far from it) via a damping term lambda added to the diagonal of
 * the normal matrix. After each trial step the cost is re-evaluated: a step that
 * reduces it is accepted and lambda is relaxed; a step that does not is rejected
 * and lambda is increased, shortening and rotating the next step toward the
 * gradient. This is what stops the solver diverging on ill-posed 3-reading fixes
 * (see the header note).
 *
 * @param {{x:number,y:number}} start
 * @param {Reading[]} readings
 * @param {SolverConfig} config
 */
function levenbergMarquardt(start, readings, config) {
  let p = { ...start };
  let cost = weightedCost(p, readings, config.weighting);
  let lambda = 1e-3;
  let iterations = 0;

  for (let iter = 0; iter < config.maxIterations; iter++) {
    // Accumulate the weighted Gauss-Newton normal equations J^T W J and
    // J^T W (-F) directly (2x2), same as solveNormalEquations but kept inline
    // so the damping term can be added to the diagonal before the solve.
    let a11 = 0, a12 = 0, a22 = 0, g1 = 0, g2 = 0;
    for (const reading of readings) {
      const dx = p.x - reading.x;
      const dy = p.y - reading.y;
      const d = Math.hypot(dx, dy);
      const safeD = d < 1e-6 ? 1e-6 : d;
      const jx = dx / safeD;
      const jy = dy / safeD;
      const negResidual = reading.distanceM - safeD; // -(d - r)
      const w = weightFor(reading, config.weighting);
      a11 += w * jx * jx;
      a12 += w * jx * jy;
      a22 += w * jy * jy;
      g1 += w * jx * negResidual;
      g2 += w * jy * negResidual;
    }

    // Try progressively stronger damping until a step actually lowers the cost.
    let stepped = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const d11 = a11 * (1 + lambda);
      const d22 = a22 * (1 + lambda);
      const det = d11 * d22 - a12 * a12;
      const scale = Math.max(Math.abs(d11), Math.abs(d22), 1e-30);

      if (Number.isFinite(det) && Math.abs(det) >= 1e-12 * scale * scale) {
        const stepX = (d22 * g1 - a12 * g2) / det;
        const stepY = (d11 * g2 - a12 * g1) / det;
        const candidate = { x: p.x + stepX, y: p.y + stepY };
        const candidateCost = weightedCost(candidate, readings, config.weighting);

        if (Number.isFinite(candidateCost) && candidateCost < cost) {
          p = candidate;
          const improvement = cost - candidateCost;
          cost = candidateCost;
          lambda = Math.max(lambda * 0.5, 1e-9); // trust the model more
          iterations = iter + 1;
          stepped = true;
          if (Math.hypot(stepX, stepY) < config.convergenceM || improvement < 1e-12) {
            return { position: p, iterations };
          }
          break;
        }
      }
      lambda *= 4; // reject: shorten the step, lean toward gradient descent
    }

    // No damping value improved the cost — we are at a (local) minimum.
    if (!stepped) break;
  }

  return { position: p, iterations };
}

/**
 * UNWEIGHTED RMS of (measured range - range implied by the fix), in metres.
 *
 * Worth noting: this needs no ground truth, so it is something a real network
 * could compute and use as a confidence estimate. Compare it with the true
 * error the simulator reports to see how well it actually predicts accuracy —
 * the answer is "only loosely", and especially poorly for 3-reading fixes,
 * where one degree of freedom can hide a large position error behind a small
 * residual.
 *
 * GOTCHA: this is deliberately unweighted, so it is NOT the quantity the solver
 * minimises (that is the 1/r^2-weighted cost). Refinement can therefore raise
 * this value while correctly lowering its own objective — it trades far-tower
 * fit for near-tower fit, which is exactly what the weighting asks for. Do not
 * use this to assert that refinement "improved" anything; use weightedCost.
 *
 * @param {{x:number,y:number}} p
 * @param {Reading[]} readings
 */
function residualRms(p, readings) {
  let sum = 0;
  for (const reading of readings) {
    const d = Math.hypot(p.x - reading.x, p.y - reading.y);
    const r = d - reading.distanceM;
    sum += r * r;
  }
  return Math.sqrt(sum / readings.length);
}

/**
 * Geometric Dilution of Precision — how much the tower *geometry* alone
 * amplifies range error into position error. sqrt(trace((J^T J)^-1)) with unit
 * weights. ~1 is excellent (towers well spread around the phone); >5 means the
 * towers are bunched to one side and the fix is poorly constrained regardless
 * of how good the ranges are. This is why error spikes in the map corners.
 *
 * @param {{x:number,y:number}} p
 * @param {Reading[]} readings
 */
function computeGdop(p, readings) {
  let a11 = 0, a12 = 0, a22 = 0;
  for (const reading of readings) {
    const dx = p.x - reading.x;
    const dy = p.y - reading.y;
    const d = Math.hypot(dx, dy) || 1e-6;
    const ux = dx / d;
    const uy = dy / d;
    a11 += ux * ux;
    a12 += ux * uy;
    a22 += uy * uy;
  }
  const det = a11 * a22 - a12 * a12;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return Infinity;
  // trace of the inverse of a 2x2 = (a11 + a22) / det
  const traceInv = (a11 + a22) / det;
  return traceInv > 0 ? Math.sqrt(traceInv) : Infinity;
}

/**
 * Estimate a position from 3+ range readings.
 *
 * @param {Reading[]} readings tower coords + estimated range
 * @param {Partial<SolverConfig>} [options]
 * @returns {import('../index.js').Fix}
 */
export function trilaterate(readings, options = {}) {
  const config = { ...DEFAULT_SOLVER, ...options };

  if (!Array.isArray(readings) || readings.length < config.minReadings) {
    return {
      ok: false,
      reason: `need at least ${config.minReadings} readings, got ${readings?.length ?? 0}`,
      readingCount: readings?.length ?? 0,
    };
  }

  const linear = linearSolve(readings, config);

  if (!linear && !config.refine) {
    return {
      ok: false,
      reason: 'degenerate tower geometry (collinear or coincident sites)',
      readingCount: readings.length,
    };
  }

  // If the closed-form solve failed we can still try the iterative stage from
  // the tower centroid — it sometimes recovers where the linearisation cannot.
  const start =
    linear ?? {
      x: readings.reduce((s, r) => s + r.x, 0) / readings.length,
      y: readings.reduce((s, r) => s + r.y, 0) / readings.length,
    };

  let position = start;
  let iterations = 0;
  let method = linear ? 'linear-least-squares' : 'centroid-seed';

  if (config.refine) {
    const refined = levenbergMarquardt(start, readings, config);
    const finite =
      Number.isFinite(refined.position.x) && Number.isFinite(refined.position.y);
    // LM only accepts cost-reducing steps, so this should always hold — but
    // verify rather than assume, and fall back to the seed if it ever does not.
    const improved =
      finite &&
      weightedCost(refined.position, readings, config.weighting) <=
        weightedCost(start, readings, config.weighting);

    if (improved) {
      position = refined.position;
      iterations = refined.iterations;
      method = linear
        ? 'linear-ls + levenberg-marquardt'
        : 'centroid-seed + levenberg-marquardt';
    }
  }

  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    return {
      ok: false,
      reason: 'solver produced a non-finite position',
      readingCount: readings.length,
    };
  }

  return {
    ok: true,
    x: position.x,
    y: position.y,
    method,
    iterations,
    readingCount: readings.length,
    residualRmsM: residualRms(position, readings),
    gdop: computeGdop(position, readings),
  };
}
