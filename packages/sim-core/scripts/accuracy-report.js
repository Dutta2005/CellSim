/**
 * Accuracy report — the headline "clean vs noisy" comparison, printed as tables.
 *
 *   npm run report            (from the repo root)
 *   node scripts/accuracy-report.js
 *
 * Everything here is derived from runSimulation(), so the figures match exactly
 * what the React app shows for the same settings.
 */

import { rangeErrorFactor } from '../src/pathloss.js';
import { runSimulation } from '../src/simulation.js';

const SEED = 42;

/** Right-align a value into a fixed-width column. */
const pad = (v, w) => String(v).padStart(w);
const m = (v) => (Number.isFinite(v) ? `${v.toFixed(1)} m` : '—');

function heading(title) {
  console.log(`\n${title}`);
  console.log('─'.repeat(title.length));
}

// ---------------------------------------------------------------------------
// 1. Noise sweep — the core result
// ---------------------------------------------------------------------------

heading('Positioning error vs signal noise  (path-loss exponent n = 3.0)');

const noiseLevels = [0, 2, 4, 6, 8, 10, 12];
console.log(
  [pad('sigma', 7), pad('range err', 11), pad('CEP50', 10), pad('mean', 10), pad('p95', 10), pad('max', 10), pad('solved', 8)].join('')
);

for (const noiseStdDevDb of noiseLevels) {
  const { metrics } = runSimulation({ seed: SEED, pathLoss: { noiseStdDevDb } });
  const factor = rangeErrorFactor({ pathLossExponent: 3.0, noiseStdDevDb });
  console.log(
    [
      pad(`${noiseStdDevDb} dB`, 7),
      pad(`${((factor - 1) * 100).toFixed(0)}%`, 11),
      pad(m(metrics.medianErrorM), 10),
      pad(m(metrics.meanErrorM), 10),
      pad(m(metrics.p95ErrorM), 10),
      pad(m(metrics.maxErrorM), 10),
      pad(`${(metrics.solveRate * 100).toFixed(0)}%`, 8),
    ].join('')
  );
}

console.log(
  '\nsigma      = log-normal shadowing std-dev applied to each RSSI reading\n' +
  'range err  = implied 1-sigma range error: 10^(sigma / 10n) - 1\n' +
  'CEP50      = median error, the standard way accuracy is quoted'
);

// ---------------------------------------------------------------------------
// 2. Path-loss exponent sweep
// ---------------------------------------------------------------------------

heading('Positioning error vs path-loss exponent  (sigma = 6 dB)');

console.log([pad('n', 6), pad('environment', 16), pad('CEP50', 10), pad('p95', 10), pad('solved', 8)].join(''));

const environments = [
  [2.0, 'free space'],
  [2.5, 'open rural'],
  [3.0, 'suburban'],
  [3.5, 'urban'],
  [4.0, 'dense urban'],
];

for (const [pathLossExponent, label] of environments) {
  const { metrics } = runSimulation({
    seed: SEED,
    pathLoss: { pathLossExponent, noiseStdDevDb: 6 },
  });
  console.log(
    [
      pad(pathLossExponent.toFixed(1), 6),
      pad(label, 16),
      pad(m(metrics.medianErrorM), 10),
      pad(m(metrics.p95ErrorM), 10),
      pad(`${(metrics.solveRate * 100).toFixed(0)}%`, 8),
    ].join('')
  );
}

console.log(
  '\nA steeper exponent is not simply "worse": it compresses a given dB error\n' +
  'into a smaller range error, which partly offsets the weaker signal.'
);

// ---------------------------------------------------------------------------
// 3. Solver configuration comparison
// ---------------------------------------------------------------------------

heading('Solver variants  (sigma = 6 dB, n = 3.0)');

console.log([pad('refine', 8), pad('weighting', 16), pad('CEP50', 10), pad('mean', 10), pad('p95', 10)].join(''));

for (const refine of [false, true]) {
  for (const weighting of ['uniform', 'inverse-square']) {
    const { metrics } = runSimulation({
      seed: SEED,
      pathLoss: { noiseStdDevDb: 6 },
      solver: { refine, weighting },
    });
    console.log(
      [
        pad(refine ? 'yes' : 'no', 8),
        pad(weighting, 16),
        pad(m(metrics.medianErrorM), 10),
        pad(m(metrics.meanErrorM), 10),
        pad(m(metrics.p95ErrorM), 10),
      ].join('')
    );
  }
}

console.log(
  '\nrefine = Levenberg-Marquardt pass on the true nonlinear residuals, seeded by\n' +
  'the closed-form solve. Weighting by 1/r^2 reflects that RSSI range error\n' +
  'scales with distance.'
);

// ---------------------------------------------------------------------------
// 4. Geometry effect — does the residual predict the real error?
// ---------------------------------------------------------------------------

heading('Does the network know when its own fix is bad?  (sigma = 6 dB)');

const run = runSimulation({ seed: SEED, pathLoss: { noiseStdDevDb: 6 } });
const solved = run.timesteps.filter((s) => s.fix.ok && s.errorM != null);

const buckets = [
  ['3 readings', (s) => s.fix.readingCount === 3],
  ['4 readings', (s) => s.fix.readingCount === 4],
  ['5 readings', (s) => s.fix.readingCount === 5],
  ['6+ readings', (s) => s.fix.readingCount >= 6],
];

console.log([pad('bucket', 13), pad('steps', 7), pad('CEP50', 10), pad('mean GDOP', 11), pad('mean resid', 12)].join(''));
for (const [label, predicate] of buckets) {
  const group = solved.filter(predicate);
  if (group.length === 0) continue;
  const errs = group.map((s) => s.errorM).sort((a, b) => a - b);
  const median = errs[Math.floor(errs.length / 2)];
  const avgGdop = group.reduce((s, x) => s + x.fix.gdop, 0) / group.length;
  const avgResid = group.reduce((s, x) => s + x.fix.residualRmsM, 0) / group.length;
  console.log(
    [pad(label, 13), pad(group.length, 7), pad(m(median), 10), pad(avgGdop.toFixed(2), 11), pad(m(avgResid), 12)].join('')
  );
}

console.log(
  '\nGDOP and the range residual need no ground truth, so a real network could\n' +
  'compute both and use them as a confidence estimate. More readings generally\n' +
  'means better geometry and a tighter fix.'
);

// ---------------------------------------------------------------------------
// 5. CDR volume & CEIR
// ---------------------------------------------------------------------------

heading('Network core');

const flagged = runSimulation({
  seed: SEED,
  pathLoss: { noiseStdDevDb: 6 },
  blacklistImeis: [run.phone.imei],
});
const stats = flagged.network.stats();

console.log(`Target IMEI          ${flagged.phone.imei}   (Luhn-valid)`);
console.log(`Target IMSI          ${flagged.phone.imsi}`);
console.log(`Towers               ${flagged.towers.length}`);
console.log(`Timesteps            ${flagged.timesteps.length} @ ${flagged.config.dtSeconds}s = ${flagged.config.durationS}s simulated`);
console.log(`CDR records          ${stats.records}  (${stats.registrations} registrations, ${stats.measurements} neighbour measurements)`);
console.log(`Mean readings/fix    ${flagged.metrics.meanReadings.toFixed(2)}`);
console.log(`CEIR flagged events  ${stats.flaggedEvents}`);

const hlr = flagged.network.hlrLookup(flagged.phone.imsi);
console.log(`HLR last known       cell ${hlr.lastCellId} (LAC ${hlr.lac}) at t=${hlr.lastSeenT}s, blacklisted=${hlr.blacklisted}`);

const firstFlag = flagged.network.flaggedEvents[0];
if (firstFlag) {
  console.log(
    `First CEIR match     t=${firstFlag.timestamp}s at ${firstFlag.towerName} ` +
    `(cell ${firstFlag.cellId}), ${firstFlag.reason} per ${firstFlag.reportedBy}`
  );
}

console.log('');
