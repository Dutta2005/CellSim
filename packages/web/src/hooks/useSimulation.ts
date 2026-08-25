/**
 * Scenario state and the simulation run.
 *
 * The core is a pure function of its configuration, so the app never mutates a
 * running simulation — it re-runs the whole scenario whenever a knob moves.
 * That is cheap (a default run is ~120 timesteps) and it keeps determinism:
 * the same knob settings always produce byte-identical output, so dragging the
 * noise slider back and forth returns to exactly the earlier picture.
 */

import { useMemo } from 'react';
import { makeImei, runSimulation } from '@cellsim/sim-core';
import type { SimulationResult, SolverConfig } from '@cellsim/sim-core';

/**
 * The IMEI of the default target handset.
 *
 * `runSimulation` builds its default phone with these exact arguments, so
 * computing it here lets the UI name the device (and blacklist it) without
 * having to construct the Phone itself.
 */
export const TARGET_IMEI = makeImei('35209800', '123456');

export interface ScenarioInputs {
  seed: number;
  /** Log-normal shadowing standard deviation, dB. 0 = a noise-free textbook run. */
  noiseStdDevDb: number;
  /** Path-loss exponent n. 2 = free space, ~3 = urban, 4+ = dense/indoor. */
  pathLossExponent: number;
  mobility: 'waypoint' | 'random-walk';
  speedMps: number;
  /** Cap on neighbour cells the handset reports; fewer cells = worse geometry. */
  maxNeighbours: number;
  /** Run Levenberg-Marquardt refinement after the closed-form solve. */
  refine: boolean;
  weighting: SolverConfig['weighting'];
  /** Report the target IMEI stolen, so CEIR flags every registration. */
  blacklisted: boolean;
}

export const DEFAULT_INPUTS: ScenarioInputs = {
  seed: 42,
  noiseStdDevDb: 6,
  pathLossExponent: 3.0,
  mobility: 'waypoint',
  speedMps: 12,
  maxNeighbours: 6,
  refine: true,
  weighting: 'inverse-square',
  blacklisted: false,
};

export function useSimulation(inputs: ScenarioInputs): SimulationResult {
  const {
    seed,
    noiseStdDevDb,
    pathLossExponent,
    mobility,
    speedMps,
    maxNeighbours,
    refine,
    weighting,
    blacklisted,
  } = inputs;

  return useMemo(
    () =>
      runSimulation({
        seed,
        mobility,
        speedMps,
        maxNeighbours,
        pathLoss: { noiseStdDevDb, pathLossExponent },
        solver: { refine, weighting },
        blacklistImeis: blacklisted ? [TARGET_IMEI] : [],
      }),
    [
      seed,
      noiseStdDevDb,
      pathLossExponent,
      mobility,
      speedMps,
      maxNeighbours,
      refine,
      weighting,
      blacklisted,
    ]
  );
}
