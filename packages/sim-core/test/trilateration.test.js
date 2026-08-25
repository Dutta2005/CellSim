/**
 * Trilateration engine tests.
 *
 * These operate directly on the geometry (tower coords + range), independent of
 * the RSSI model, so a failure here points at the solver and nothing else.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { distance } from '../src/geometry.js';
import { makeRng } from '../src/random.js';
import { trilaterate } from '../src/trilateration.js';

/** Four towers around a 5x5 km box — good geometry for a centre fix. */
const TOWERS = [
  { x: 0, y: 0 },
  { x: 5000, y: 0 },
  { x: 0, y: 5000 },
  { x: 5000, y: 5000 },
];

/** Exact range readings from a known point. */
function exactReadings(truth, towers = TOWERS) {
  return towers.map((t) => ({ x: t.x, y: t.y, distanceM: distance(truth, t) }));
}

describe('trilaterate — noise-free', () => {
  it('recovers a central position to sub-millimetre accuracy', () => {
    const truth = { x: 2500, y: 2500 };
    const fix = trilaterate(exactReadings(truth));
    assert.equal(fix.ok, true);
    assert.ok(distance(truth, fix) < 1e-6, `error ${distance(truth, fix)} m`);
  });

  it('recovers an off-centre position exactly', () => {
    const truth = { x: 1200, y: 3800 };
    const fix = trilaterate(exactReadings(truth));
    assert.equal(fix.ok, true);
    assert.ok(distance(truth, fix) < 1e-6);
  });

  it('is exact with the minimum of 3 readings', () => {
    const truth = { x: 2000, y: 1500 };
    const fix = trilaterate(exactReadings(truth, TOWERS.slice(0, 3)));
    assert.equal(fix.ok, true);
    assert.equal(fix.readingCount, 3);
    assert.ok(distance(truth, fix) < 1e-6);
  });

  it('solves with the closed form alone (no refinement)', () => {
    const truth = { x: 2500, y: 2500 };
    const fix = trilaterate(exactReadings(truth), { refine: false });
    assert.equal(fix.ok, true);
    assert.equal(fix.method, 'linear-least-squares');
    // The linearised solve is algebraically exact for consistent ranges.
    assert.ok(distance(truth, fix) < 1e-6);
  });
});

describe('trilaterate — degenerate input', () => {
  it('refuses fewer than 3 readings', () => {
    const fix = trilaterate([
      { x: 0, y: 0, distanceM: 100 },
      { x: 100, y: 0, distanceM: 100 },
    ]);
    assert.equal(fix.ok, false);
    assert.match(fix.reason, /at least 3/);
  });

  it('reports collinear towers as degenerate (no refinement)', () => {
    const truth = { x: 500, y: 20 };
    const collinear = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 2000, y: 0 },
    ];
    const fix = trilaterate(exactReadings(truth, collinear), { refine: false });
    // A line of towers cannot resolve which side of the line the phone is on.
    assert.equal(fix.ok, false);
    assert.match(fix.reason, /degenerate|collinear/i);
  });

  it('reports a high GDOP when towers are clustered to one side', () => {
    const truth = { x: 2500, y: 2500 };
    const clustered = [
      { x: 100, y: 100 },
      { x: 200, y: 120 },
      { x: 150, y: 220 },
    ];
    const fix = trilaterate(exactReadings(truth, clustered));
    assert.equal(fix.ok, true);
    // Even with exact ranges, poor geometry is flagged for the caller.
    assert.ok(fix.gdop > 3, `expected high GDOP, got ${fix.gdop}`);
  });
});

describe('trilaterate — with range noise', () => {
  it('degrades gracefully: bounded error, well below the range perturbation', () => {
    const rng = makeRng(7);
    const truth = { x: 2500, y: 2500 };
    const sigmaM = 150; // metres of range error, 1-sigma

    const errors = [];
    for (let trial = 0; trial < 400; trial++) {
      const noisy = exactReadings(truth).map((r) => ({
        ...r,
        distanceM: Math.max(1, r.distanceM + rng.gaussian(0, sigmaM)),
      }));
      const fix = trilaterate(noisy);
      assert.equal(fix.ok, true);
      errors.push(distance(truth, fix));
    }

    const meanErr = errors.reduce((s, e) => s + e, 0) / errors.length;
    // With 4 well-placed towers the fix averages several readings, so the
    // position error sits comfortably below the per-range sigma.
    assert.ok(meanErr < sigmaM, `mean position error ${meanErr.toFixed(1)} m >= sigma ${sigmaM} m`);
    assert.ok(meanErr > 0, 'noise should produce some error');
  });

  it('weighted solve beats unweighted when near/far ranges are mixed', () => {
    // Near towers carry less absolute range error than far ones, so weighting
    // by 1/r^2 should help. Averaged over many trials to beat the noise.
    const rng = makeRng(99);
    const truth = { x: 800, y: 800 }; // close to one corner, far from the others

    let weightedTotal = 0;
    let uniformTotal = 0;
    const trials = 600;

    for (let i = 0; i < trials; i++) {
      const noisy = exactReadings(truth).map((r) => ({
        ...r,
        // Range error proportional to distance — the RSSI reality.
        distanceM: Math.max(1, r.distanceM + rng.gaussian(0, 0.12 * r.distanceM)),
      }));
      const weighted = trilaterate(noisy, { weighting: 'inverse-square' });
      const uniform = trilaterate(noisy, { weighting: 'uniform' });
      weightedTotal += distance(truth, weighted);
      uniformTotal += distance(truth, uniform);
    }

    const weightedMean = weightedTotal / trials;
    const uniformMean = uniformTotal / trials;
    assert.ok(
      weightedMean < uniformMean,
      `weighted ${weightedMean.toFixed(1)} m should beat uniform ${uniformMean.toFixed(1)} m`
    );
  });
});

describe('trilaterate — refinement must not diverge', () => {
  /**
   * REGRESSION: undamped Gauss-Newton used to blow up here. With exactly 3
   * noisy readings there is one degree of freedom and the range circles have no
   * common intersection, so an unconstrained step threw fixes thousands of km
   * off the map. The median error hid it completely — only the mean and max
   * exposed it, which is why this asserts on the worst case.
   */
  it('keeps 3-reading fixes on the map under heavy noise', () => {
    const rng = makeRng(4242);
    const towers = TOWERS.slice(0, 3);
    const truth = { x: 2500, y: 2500 };

    let worst = 0;
    for (let trial = 0; trial < 500; trial++) {
      const noisy = exactReadings(truth, towers).map((r) => ({
        ...r,
        // +/-50% range error — deliberately brutal, and enough to make the
        // circles mutually inconsistent.
        distanceM: Math.max(1, r.distanceM * (1 + rng.gaussian(0, 0.5))),
      }));
      const fix = trilaterate(noisy);
      assert.equal(fix.ok, true);
      assert.ok(Number.isFinite(fix.x) && Number.isFinite(fix.y), 'fix must be finite');
      worst = Math.max(worst, distance(truth, fix));
    }

    // Bad ranges legitimately give bad fixes, but they must stay within an order
    // of magnitude of the deployment scale — not 26,000 km away.
    assert.ok(worst < 20000, `worst-case error ${(worst / 1000).toFixed(1)} km is a divergence`);
  });

  it('never increases the objective it is minimising', () => {
    // Compare on the solver's OWN objective: the 1/r^2-weighted sum of squared
    // range residuals. Deliberately NOT fix.residualRmsM, which is unweighted —
    // refinement legitimately raises that while lowering the weighted cost,
    // because the weighting trades far-tower fit for near-tower fit.
    const weightedCost = (p, readings) =>
      readings.reduce((sum, r) => {
        const d = Math.hypot(p.x - r.x, p.y - r.y);
        const w = 1 / Math.max(r.distanceM, 1) ** 2;
        return sum + w * (d - r.distanceM) ** 2;
      }, 0);

    const rng = makeRng(31337);
    for (let trial = 0; trial < 300; trial++) {
      const truth = { x: rng.uniform(0, 5000), y: rng.uniform(0, 5000) };
      const noisy = exactReadings(truth).map((r) => ({
        ...r,
        distanceM: Math.max(1, r.distanceM * (1 + rng.gaussian(0, 0.35))),
      }));

      const seeded = trilaterate(noisy, { refine: false });
      const refined = trilaterate(noisy, { refine: true });
      if (!seeded.ok || !refined.ok) continue;

      assert.ok(
        weightedCost(refined, noisy) <= weightedCost(seeded, noisy) + 1e-9,
        `refinement raised the weighted cost: ${weightedCost(refined, noisy)} > ${weightedCost(seeded, noisy)}`
      );
    }
  });

  it('reports iteration counts and converges quickly from a good seed', () => {
    const rng = makeRng(8);
    const truth = { x: 2200, y: 2700 };
    const noisy = exactReadings(truth).map((r) => ({
      ...r,
      distanceM: Math.max(1, r.distanceM * (1 + rng.gaussian(0, 0.1))),
    }));
    const fix = trilaterate(noisy);
    assert.equal(fix.ok, true);
    assert.match(fix.method, /levenberg-marquardt/);
    assert.ok(fix.iterations <= 25, `took ${fix.iterations} iterations`);
  });
});
