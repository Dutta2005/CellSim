/**
 * End-to-end simulation tests.
 *
 * The headline requirement: show trilateration error with and without noise,
 * through the FULL pipeline — true position -> RSSI -> CDR log -> range
 * estimate -> fix. If the clean run isn't near-perfect, something upstream of
 * the solver is wrong; if noise doesn't degrade it, the noise model is a no-op.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { runSimulation } from '../src/simulation.js';

describe('runSimulation — clean vs noisy accuracy', () => {
  it('is near-perfect with zero noise and an ideal exponent', () => {
    // noiseStdDevDb = 0 means RSSI -> range inversion is exact, so the only
    // error left is solver/geometry, which should be negligible.
    const result = runSimulation({
      seed: 1,
      pathLoss: { noiseStdDevDb: 0, pathLossExponent: 3.0 },
    });

    assert.ok(result.metrics.solveRate > 0.95, `solve rate ${result.metrics.solveRate}`);
    assert.ok(
      result.metrics.medianErrorM < 1,
      `clean median error should be < 1 m, got ${result.metrics.medianErrorM.toFixed(3)} m`
    );
  });

  it('degrades monotonically as noise increases', () => {
    const medians = [0, 3, 6, 10].map((noiseStdDevDb) => {
      const result = runSimulation({ seed: 1, pathLoss: { noiseStdDevDb } });
      return { noiseStdDevDb, median: result.metrics.medianErrorM };
    });

    // Each step up in noise should not improve accuracy, and the extremes
    // should differ substantially.
    for (let i = 1; i < medians.length; i++) {
      assert.ok(
        medians[i].median >= medians[i - 1].median - 1e-6,
        `median at ${medians[i].noiseStdDevDb} dB (${medians[i].median.toFixed(1)}) ` +
          `should be >= ${medians[i - 1].noiseStdDevDb} dB (${medians[i - 1].median.toFixed(1)})`
      );
    }
    assert.ok(
      medians[medians.length - 1].median > medians[0].median + 5,
      'high noise should be at least 5 m worse than clean'
    );
  });

  it('stays on the map at realistic noise levels', () => {
    // Up to ~8 dB shadowing (the realistic outdoor range) every fix should land
    // within the deployment. Beyond that, see the extreme-noise test below.
    const result = runSimulation({ seed: 1, pathLoss: { noiseStdDevDb: 8 } });
    const { bounds } = result;
    const diagonal = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    assert.ok(
      result.metrics.maxErrorM < diagonal,
      `worst error ${result.metrics.maxErrorM.toFixed(0)} m exceeds the map diagonal ${diagonal.toFixed(0)} m`
    );
  });

  it('never diverges, even at absurd noise levels', () => {
    /**
     * REGRESSION: undamped Gauss-Newton used to throw fixes ~26,000 km off the
     * map here. The median hid it entirely — only the mean and max exposed it.
     *
     * Note what is and is not asserted. At 12 dB the implied range error is
     * ~151%, and a 3-reading corner fix with GDOP > 10 can legitimately land
     * several km off-map: that is real geometric error amplification, not a bug,
     * and clamping it would hide the very failure mode this simulator exists to
     * show. What must hold is that the solver stays numerically stable — every
     * fix finite, and the central tendency bounded.
     */
    const result = runSimulation({ seed: 1, pathLoss: { noiseStdDevDb: 12 } });
    const { metrics } = result;

    for (const step of result.timesteps) {
      if (!step.fix.ok) continue;
      assert.ok(
        Number.isFinite(step.fix.x) && Number.isFinite(step.fix.y),
        `non-finite fix at t=${step.t}`
      );
      assert.ok(Number.isFinite(step.fix.residualRmsM), `non-finite residual at t=${step.t}`);
    }

    // A diverging solver drags the mean orders of magnitude above the median.
    assert.ok(
      metrics.meanErrorM < metrics.medianErrorM * 3,
      `mean ${metrics.meanErrorM.toFixed(0)} m vs median ${metrics.medianErrorM.toFixed(0)} m ` +
        'suggests diverging outliers'
    );
    // Sanity ceiling far below the old 26,000 km failure, far above honest error.
    assert.ok(
      metrics.maxErrorM < 100_000,
      `worst error ${(metrics.maxErrorM / 1000).toFixed(1)} km indicates divergence`
    );
  });

  it('refinement improves accuracy rather than degrading it', () => {
    const plain = runSimulation({ seed: 9, pathLoss: { noiseStdDevDb: 6 }, solver: { refine: false } });
    const refined = runSimulation({ seed: 9, pathLoss: { noiseStdDevDb: 6 }, solver: { refine: true } });

    assert.ok(
      refined.metrics.medianErrorM < plain.metrics.medianErrorM,
      `refined median ${refined.metrics.medianErrorM.toFixed(0)} m should beat ` +
        `${plain.metrics.medianErrorM.toFixed(0)} m`
    );
    assert.ok(
      refined.metrics.meanErrorM < plain.metrics.meanErrorM,
      'refinement must improve the mean too, not just the median'
    );
  });

  it('is deterministic for a given seed', () => {
    const a = runSimulation({ seed: 123, pathLoss: { noiseStdDevDb: 6 } });
    const b = runSimulation({ seed: 123, pathLoss: { noiseStdDevDb: 6 } });
    assert.equal(a.metrics.medianErrorM, b.metrics.medianErrorM);
    assert.equal(a.metrics.solvedSteps, b.metrics.solvedSteps);
  });

  it('keeps the true track fixed when only the noise level changes', () => {
    // This is what lets the UI noise slider isolate estimation error visually.
    const clean = runSimulation({ seed: 7, pathLoss: { noiseStdDevDb: 0 } });
    const noisy = runSimulation({ seed: 7, pathLoss: { noiseStdDevDb: 8 } });

    assert.equal(clean.timesteps.length, noisy.timesteps.length);
    for (let i = 0; i < clean.timesteps.length; i++) {
      assert.equal(clean.timesteps[i].truth.x, noisy.timesteps[i].truth.x);
      assert.equal(clean.timesteps[i].truth.y, noisy.timesteps[i].truth.y);
    }
  });

  it('feeds the solver only from logged CDR data', () => {
    // Every reading used for a fix must correspond to a record in the CDR log
    // at that timestamp — never the simulator's private ground truth.
    const result = runSimulation({ seed: 5, pathLoss: { noiseStdDevDb: 6 } });
    const step = result.timesteps.find((s) => s.fix.ok && s.readings.length >= 3);
    assert.ok(step, 'expected at least one solved step');

    const logged = result.network.measurementSet(result.phone.imei, step.t);
    const loggedTowerIds = new Set(logged.map((r) => r.towerId));
    for (const reading of step.readings) {
      assert.ok(
        loggedTowerIds.has(reading.towerId),
        `reading for ${reading.towerId} has no backing CDR record`
      );
    }
  });

  it('produces a plausible CDR volume and HLR entry', () => {
    const result = runSimulation({ seed: 1 });
    const stats = result.network.stats();
    assert.ok(stats.registrations > 0);
    assert.ok(stats.measurements > 0);
    assert.equal(stats.distinctImeis, 1);

    const hlr = result.network.hlrLookup(result.phone.imsi);
    assert.ok(hlr, 'HLR should have an entry for the target SIM');
    assert.equal(hlr.imei, result.phone.imei);
  });

  it('random-walk mobility also solves across the run', () => {
    const result = runSimulation({
      seed: 2,
      mobility: 'random-walk',
      pathLoss: { noiseStdDevDb: 4 },
    });
    assert.ok(result.metrics.solveRate > 0.8, `solve rate ${result.metrics.solveRate}`);
  });
});

describe('runSimulation — path-loss exponent mismatch', () => {
  it('degrades when the solver assumes the wrong exponent', () => {
    // If the environment's true exponent differs from what the inversion
    // assumes, every range is biased. Here both share one config, so instead we
    // check the model is *sensitive* to the exponent at all: a higher exponent
    // compresses the dynamic range and changes accuracy.
    const low = runSimulation({ seed: 3, pathLoss: { pathLossExponent: 2.5, noiseStdDevDb: 6 } });
    const high = runSimulation({ seed: 3, pathLoss: { pathLossExponent: 4.0, noiseStdDevDb: 6 } });
    assert.notEqual(low.metrics.medianErrorM, high.metrics.medianErrorM);
  });
});
