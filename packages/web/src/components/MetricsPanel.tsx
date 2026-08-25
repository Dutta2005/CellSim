/**
 * Accuracy figures — for the current instant and for the run as a whole.
 *
 * The run summary leads with CEP50 (the median) because that is how positioning
 * accuracy is actually quoted, and shows p95 beside it because the error
 * distribution is heavily right-skewed: a handful of bad-geometry steps drag the
 * mean well above the typical case, so a mean alone would flatter the solver.
 */

import type { SimulationResult } from '@cellsim/sim-core';
import * as fmt from '../lib/format';

export interface MetricsPanelProps {
  result: SimulationResult;
  index: number;
}

export function MetricsPanel({ result, index }: MetricsPanelProps) {
  const { metrics } = result;
  const current = result.timesteps[index];
  const fix = current?.fix;

  return (
    <section className="panel" aria-labelledby="metrics-heading">
      <h2 className="panel-title" id="metrics-heading">
        Run accuracy
      </h2>
      <p className="panel-note">
        {metrics.solvedSteps} of {metrics.totalSteps} timesteps solved · noise{' '}
        {result.config.pathLoss.noiseStdDevDb.toFixed(1)} dB σ · n ={' '}
        {result.config.pathLoss.pathLossExponent.toFixed(1)}
      </p>

      <div className="stat-grid">
        <Tile
          label="CEP50"
          value={fmt.metresValue(metrics.medianErrorM)}
          unit={fmt.metresUnit(metrics.medianErrorM)}
          sub="median error"
          accent="estimate"
        />
        <Tile
          label="p95"
          value={fmt.metresValue(metrics.p95ErrorM)}
          unit={fmt.metresUnit(metrics.p95ErrorM)}
          sub="95th percentile"
        />
        <Tile
          label="RMSE"
          value={fmt.metresValue(metrics.rmseM)}
          unit={fmt.metresUnit(metrics.rmseM)}
          sub="root mean square"
        />
        <Tile
          label="Worst"
          value={fmt.metresValue(metrics.maxErrorM)}
          unit={fmt.metresUnit(metrics.maxErrorM)}
          sub="single-step max"
        />
        <Tile label="Solved" value={fmt.percent(metrics.solveRate)} sub="of timesteps" />
        <Tile label="Mean GDOP" value={fmt.decimal(metrics.meanGdop, 2)} sub="~1 is good" />
      </div>

      <h3 className="panel-title" style={{ marginTop: 16 }}>
        This instant · {current ? fmt.clock(current.t) : '—'}
      </h3>
      <div className="stat-grid">
        <Tile
          label="Error"
          value={fmt.metresValue(current?.errorM)}
          unit={fmt.metresUnit(current?.errorM)}
          sub={fix?.ok === true ? 'truth to estimate' : (fix?.reason ?? 'no fix')}
          accent="estimate"
        />
        <Tile
          label="GDOP"
          value={fix?.ok === true ? fmt.decimal(fix.gdop, 2) : '—'}
          sub="geometry quality"
        />
        <Tile
          label="Cells"
          value={fix?.ok === true ? String(fix.readingCount) : String(current?.readings.length ?? 0)}
          sub="in the fix"
        />
        <Tile
          label="Residual"
          value={fix?.ok === true ? fmt.metresValue(fix.residualRmsM) : '—'}
          unit={fix?.ok === true ? fmt.metresUnit(fix.residualRmsM) : ''}
          sub="range mismatch"
        />
      </div>
      <p className="table-caption">
        Residual is the only one of these an operator could actually compute — it
        needs no ground truth, which is why it is the practical proxy for
        confidence in a real system.
      </p>
    </section>
  );
}

interface TileProps {
  label: string;
  value: string;
  unit?: string;
  sub?: string;
  accent?: 'truth' | 'estimate';
}

function Tile({ label, value, unit, sub, accent }: TileProps) {
  return (
    <div className={accent ? `stat-tile accent-${accent}` : 'stat-tile'}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {unit ? <span className="unit">{unit}</span> : null}
      </div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  );
}
