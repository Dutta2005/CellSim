/**
 * Position error over time.
 *
 * One series, so the title names it and no legend box is needed.
 *
 * The y axis snaps to a fixed ladder chosen from the run's p95 rather than
 * fitting the data exactly. A tightly auto-fitted axis would rescale on every
 * slider move and make each noise level look identical — the line would keep
 * the same shape while the numbers quietly changed underneath it, which defeats
 * the point of a noise slider. Snapping keeps the axis stable within a regime so
 * raising the noise visibly raises the line; anything above the top of the scale
 * is clamped and counted in the caption rather than silently dropped.
 */

import { useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { SimulationResult } from '@cellsim/sim-core';
import * as fmt from '../lib/format';

const CHART_W = 640;
const CHART_H = 176;
const PAD_L = 46;
const PAD_R = 14;
const PAD_T = 12;
const PAD_B = 26;

const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

/** Candidate axis ceilings, in metres. */
const Y_LADDER = [250, 500, 1000, 2000, 4000, 8000, 16_000, 32_000];

export interface ErrorChartProps {
  result: SimulationResult;
  index: number;
  onSeek(index: number): void;
}

export function ErrorChart({ result, index, onSeek }: ErrorChartProps) {
  const { timesteps, metrics } = result;
  const [hover, setHover] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const lastStep = Math.max(1, timesteps.length - 1);

  const yMax = useMemo(() => {
    const target = (Number.isFinite(metrics.p95ErrorM) ? metrics.p95ErrorM : 0) * 1.15;
    return Y_LADDER.find((candidate) => candidate >= target) ?? Y_LADDER[Y_LADDER.length - 1] ?? 1000;
  }, [metrics.p95ErrorM]);

  const xAt = (i: number) => PAD_L + (i / lastStep) * PLOT_W;
  const yAt = (errorM: number) =>
    PAD_T + PLOT_H - Math.min(1, errorM / yMax) * PLOT_H;

  const { linePath, offScale } = useMemo(() => {
    // Projection is inlined here (rather than calling xAt/yAt) so the memo's
    // dependency list is honest — it needs nothing but these three values.
    const px = (i: number) => PAD_L + (i / lastStep) * PLOT_W;
    const py = (errorM: number) => PAD_T + PLOT_H - Math.min(1, errorM / yMax) * PLOT_H;

    const parts: string[] = [];
    let penDown = false;
    let clamped = 0;

    timesteps.forEach((step, i) => {
      if (step.errorM == null) {
        penDown = false;
        return;
      }
      if (step.errorM > yMax) clamped += 1;
      parts.push(`${penDown ? 'L' : 'M'}${px(i).toFixed(1)} ${py(step.errorM).toFixed(1)}`);
      penDown = true;
    });

    return { linePath: parts.join(' '), offScale: clamped };
  }, [timesteps, yMax, lastStep]);

  const cursorIndex = hover ?? index;
  const cursorStep = timesteps[cursorIndex];
  const medianY = metrics.medianErrorM <= yMax ? yAt(metrics.medianErrorM) : null;

  /** Map a pointer event to a timestep index. */
  const indexFromEvent = (event: ReactPointerEvent<SVGRectElement>): number => {
    const rect = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!rect || rect.width === 0) return index;
    const viewX = ((event.clientX - rect.left) / rect.width) * CHART_W;
    const ratio = (viewX - PAD_L) / PLOT_W;
    return Math.max(0, Math.min(lastStep, Math.round(ratio * lastStep)));
  };

  const yTicks = [0, yMax / 2, yMax];
  const xTickCount = 4;

  return (
    <section className="panel" aria-labelledby="chart-heading">
      <h2 className="panel-title" id="chart-heading">
        Position error over time
      </h2>
      <p className="panel-note">
        Distance from the trilaterated fix to the true position, metres. Click or
        drag to scrub.
      </p>

      <svg
        className="chart-svg"
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        role="img"
        aria-label={
          `Line chart of position error over ${fmt.clock(
            timesteps[timesteps.length - 1]?.t ?? 0
          )}. ` +
          `Median ${fmt.metres(metrics.medianErrorM)}, 95th percentile ` +
          `${fmt.metres(metrics.p95ErrorM)}, worst ${fmt.metres(metrics.maxErrorM)}.`
        }
      >
        {/* y grid + ticks */}
        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line
              className={tick === 0 ? 'chart-axis' : 'chart-grid'}
              x1={PAD_L}
              y1={yAt(tick)}
              x2={PAD_L + PLOT_W}
              y2={yAt(tick)}
            />
            <text className="chart-tick" x={PAD_L - 7} y={yAt(tick) + 3} textAnchor="end">
              {Math.round(tick).toLocaleString('en-US')}
            </text>
          </g>
        ))}
        <text className="chart-tick" x={PAD_L - 7} y={PAD_T - 3} textAnchor="end">
          m
        </text>

        {/* x ticks */}
        {Array.from({ length: xTickCount + 1 }, (_, k) => {
          const i = Math.round((k / xTickCount) * lastStep);
          const step = timesteps[i];
          return (
            <text
              key={`x-${k}`}
              className="chart-tick"
              x={xAt(i)}
              y={CHART_H - PAD_B + 15}
              textAnchor="middle"
            >
              {fmt.clock(step?.t ?? 0)}
            </text>
          );
        })}

        {/* median reference */}
        {medianY !== null && (
          <>
            <line
              className="chart-median"
              x1={PAD_L}
              y1={medianY}
              x2={PAD_L + PLOT_W}
              y2={medianY}
            />
            <text className="chart-tick" x={PAD_L + PLOT_W} y={medianY - 4} textAnchor="end">
              CEP50 {fmt.metres(metrics.medianErrorM)}
            </text>
          </>
        )}

        <path className="chart-line" d={linePath} />

        {/* playhead / hover cursor */}
        {cursorStep && (
          <>
            <line
              className="chart-cursor"
              x1={xAt(cursorIndex)}
              y1={PAD_T}
              x2={xAt(cursorIndex)}
              y2={PAD_T + PLOT_H}
            />
            {cursorStep.errorM != null && (
              <>
                <circle
                  className="chart-cursor-dot"
                  cx={xAt(cursorIndex)}
                  cy={yAt(cursorStep.errorM)}
                  r={4}
                />
                <text
                  className="chart-halo-label"
                  x={xAt(cursorIndex) + (cursorIndex > lastStep * 0.75 ? -8 : 8)}
                  y={Math.max(PAD_T + 10, yAt(cursorStep.errorM) - 8)}
                  textAnchor={cursorIndex > lastStep * 0.75 ? 'end' : 'start'}
                >
                  {fmt.clock(cursorStep.t)} · {fmt.metres(cursorStep.errorM)}
                </text>
              </>
            )}
          </>
        )}

        {/* interaction surface, deliberately larger than the marks */}
        <rect
          className="chart-hit"
          x={PAD_L}
          y={PAD_T}
          width={PLOT_W}
          height={PLOT_H}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
            onSeek(indexFromEvent(event));
          }}
          onPointerMove={(event) => {
            const next = indexFromEvent(event);
            setHover(next);
            if (dragging) onSeek(next);
          }}
          onPointerUp={(event) => {
            event.currentTarget.releasePointerCapture(event.pointerId);
            setDragging(false);
          }}
          onPointerLeave={() => {
            setHover(null);
            setDragging(false);
          }}
        />
      </svg>

      <p className="table-caption">
        {offScale > 0
          ? `${offScale} step${offScale === 1 ? '' : 's'} exceeded the ${yMax.toLocaleString(
              'en-US'
            )} m axis and are drawn clamped to the top — worst was ${fmt.metres(
              metrics.maxErrorM
            )}.`
          : `Axis fixed at ${yMax.toLocaleString('en-US')} m so the trace stays comparable as you change noise.`}
      </p>
    </section>
  );
}
