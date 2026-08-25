/**
 * The map: towers, the handset's true track, and the track the network
 * recovered from RSSI alone.
 *
 * The range-estimate circles are the point of the whole view. Each is centred
 * on a reporting cell with a radius of the range *inferred from that cell's
 * RSSI*. Noise-free, all of them cross at one point and the fix is exact. Turn
 * the noise up and they stop having a common intersection at all — the solver
 * is then finding the least-squares compromise, and the red offset to the true
 * position is the price of that compromise.
 */

import { Fragment } from 'react';
import type { Point, SimulationResult } from '@cellsim/sim-core';
import {
  MAP_PAD,
  MAP_SIZE,
  makeProjector,
  polylinePath,
  segmentedPath,
  signalStrength,
} from '../lib/project';
import * as fmt from '../lib/format';

const GRID_STEP_M = 1000;

export interface MapViewProps {
  result: SimulationResult;
  index: number;
  showRangeCircles: boolean;
  showCoverage: boolean;
  showLinks: boolean;
}

export function MapView({
  result,
  index,
  showRangeCircles,
  showCoverage,
  showLinks,
}: MapViewProps) {
  const { bounds, towers, timesteps, phone, ceir } = result;
  const proj = makeProjector(bounds);

  const current = timesteps[index];
  const flagged = ceir.isBlacklisted(phone.imei);

  const readings = current?.readings ?? [];
  const servingId = current?.servingTowerId ?? null;
  const reportingIds = new Set(readings.map((r) => r.towerId));
  const coverageById = new Map(towers.map((t) => [t.id, t.coverageRadiusM]));

  // Trails are drawn up to the current step only, so divergence accumulates on
  // screen as playback advances rather than being given away at t=0.
  const truthTrail = timesteps.slice(0, index + 1).map((step) => step.truth);
  const estimateTrail: (Point | null)[] = timesteps
    .slice(0, index + 1)
    .map((step) => (step.fix.ok ? { x: step.fix.x, y: step.fix.y } : null));

  const fullRoute = timesteps.map((step) => step.truth);

  const truth = current?.truth ?? null;
  const fix = current?.fix.ok === true ? current.fix : null;

  const gridLines: number[] = [];
  for (let m = bounds.minX; m <= bounds.maxX + 1e-6; m += GRID_STEP_M) gridLines.push(m);

  return (
    <svg
      className="map-svg"
      viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`}
      role="img"
      aria-label={
        `Simulated ${(bounds.maxX - bounds.minX) / 1000} by ` +
        `${(bounds.maxY - bounds.minY) / 1000} kilometre service area with ` +
        `${towers.length} cell towers. The handset's actual track is drawn as a ` +
        `solid line and the track trilaterated from RSSI as a dashed line. ` +
        (current
          ? `At ${fmt.clock(current.t)}, ${readings.length} cells are reporting and ` +
            (current.errorM == null
              ? 'no fix could be solved.'
              : `the position error is ${fmt.metres(current.errorM)}.`)
          : '')
      }
    >
      {/* ---- graticule ---------------------------------------------------- */}
      <g aria-hidden="true">
        {gridLines.map((m) => (
          <Fragment key={`grid-${m}`}>
            <line
              className="grid-line"
              x1={proj.x(m)}
              y1={proj.y(bounds.minY)}
              x2={proj.x(m)}
              y2={proj.y(bounds.maxY)}
            />
            <line
              className="grid-line"
              x1={proj.x(bounds.minX)}
              y1={proj.y(m)}
              x2={proj.x(bounds.maxX)}
              y2={proj.y(m)}
            />
            <text className="grid-tick" x={proj.x(m)} y={MAP_SIZE - MAP_PAD + 14} textAnchor="middle">
              {m / 1000}
            </text>
            <text
              className="grid-tick"
              x={MAP_PAD - 8}
              y={proj.y(m) + 3}
              textAnchor="end"
            >
              {m / 1000}
            </text>
          </Fragment>
        ))}
        <text className="grid-tick" x={MAP_SIZE - MAP_PAD + 6} y={MAP_SIZE - MAP_PAD + 14}>
          km
        </text>
        <rect
          className="map-frame"
          x={proj.x(bounds.minX)}
          y={proj.y(bounds.minY)}
          width={proj.r(bounds.maxX - bounds.minX)}
          height={proj.r(bounds.maxY - bounds.minY)}
        />
      </g>

      {/* ---- nominal coverage footprints (optional, static) --------------- */}
      {showCoverage && (
        <g aria-hidden="true">
          {towers.map((tower) => (
            <circle
              key={`cov-${tower.id}`}
              className="coverage-fill"
              cx={proj.x(tower.x)}
              cy={proj.y(tower.y)}
              r={proj.r(tower.coverageRadiusM)}
            />
          ))}
        </g>
      )}

      {/* ---- range estimates inferred from RSSI --------------------------- */}
      {showRangeCircles && (
        <g aria-hidden="true">
          {readings.map((reading) => (
            <circle
              key={`range-${reading.towerId}`}
              className={
                reading.towerId === servingId ? 'range-circle is-serving' : 'range-circle'
              }
              cx={proj.x(reading.x)}
              cy={proj.y(reading.y)}
              r={proj.r(reading.distanceM)}
            />
          ))}
        </g>
      )}

      {/* ---- handset-to-cell links, opacity by signal strength ------------ */}
      {showLinks && truth && (
        <g aria-hidden="true">
          {readings.map((reading) => (
            <line
              key={`link-${reading.towerId}`}
              className="signal-link"
              x1={proj.x(truth.x)}
              y1={proj.y(truth.y)}
              x2={proj.x(reading.x)}
              y2={proj.y(reading.y)}
              strokeOpacity={
                0.12 +
                0.55 * signalStrength(reading.distanceM, coverageById.get(reading.towerId) ?? 2500)
              }
            />
          ))}
        </g>
      )}

      {/* ---- tracks ------------------------------------------------------- */}
      <g aria-hidden="true">
        <path className="path-truth path-ghost" d={polylinePath(fullRoute, proj)} />
        <path className="path-truth path-trail" d={polylinePath(truthTrail, proj)} />
        <path className="path-estimate" d={segmentedPath(estimateTrail, proj)} />
      </g>

      {/* ---- towers ------------------------------------------------------- */}
      <g aria-hidden="true">
        {towers.map((tower) => {
          const isServing = tower.id === servingId;
          const isReporting = reportingIds.has(tower.id);
          const px = proj.x(tower.x);
          const py = proj.y(tower.y);
          const bodyClass = isServing
            ? 'tower-body is-serving'
            : isReporting
              ? 'tower-body is-reporting'
              : 'tower-body';
          return (
            <Fragment key={tower.id}>
              <line className="tower-mast" x1={px} y1={py - 13} x2={px} y2={py - 6} />
              <circle className={bodyClass} cx={px} cy={py} r={isServing ? 6.5 : 5} />
              <text
                className={isServing ? 'tower-label is-serving' : 'tower-label'}
                x={px}
                y={py + 18}
              >
                {tower.name}
              </text>
            </Fragment>
          );
        })}
      </g>

      {/* ---- current position pair ---------------------------------------- */}
      {truth && (
        <g aria-hidden="true">
          {fix && (
            <line
              className="error-connector"
              x1={proj.x(truth.x)}
              y1={proj.y(truth.y)}
              x2={proj.x(fix.x)}
              y2={proj.y(fix.y)}
            />
          )}

          {fix && (
            <>
              <circle
                className="marker-estimate marker-ring"
                cx={proj.x(fix.x)}
                cy={proj.y(fix.y)}
                r={5}
              />
              <text
                className="map-direct-label for-estimate"
                x={proj.x(fix.x)}
                y={proj.y(fix.y) + 20}
                textAnchor="middle"
              >
                Estimated
              </text>
            </>
          )}

          {flagged && (
            <circle
              className="marker-flagged"
              cx={proj.x(truth.x)}
              cy={proj.y(truth.y)}
              r={11}
            />
          )}

          <circle
            className="marker-truth marker-ring"
            cx={proj.x(truth.x)}
            cy={proj.y(truth.y)}
            r={5}
          />
          <text
            className="map-direct-label for-truth"
            x={proj.x(truth.x)}
            y={proj.y(truth.y) - 13}
            textAnchor="middle"
          >
            Actual
          </text>
          {flagged && (
            <text
              className="map-flag-label"
              x={proj.x(truth.x)}
              y={proj.y(truth.y) - 26}
              textAnchor="middle"
            >
              ⚠ CEIR FLAGGED
            </text>
          )}
        </g>
      )}
    </svg>
  );
}
