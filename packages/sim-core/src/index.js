/**
 * @cellsim/sim-core — public API.
 *
 * The simulation core is intentionally free of any UI, DOM, or Node-only
 * dependency so the same modules run under `node --test` and inside the React
 * app. See README.md for the architecture and the physics caveats.
 */

export { makeRng, mulberry32, createRngPair } from './random.js';
export {
  distance,
  clamp,
  reflectIntoBounds,
  normaliseAngle,
  percentile,
  mean,
  rms,
} from './geometry.js';
export {
  DEFAULT_PATH_LOSS,
  rssiFromDistance,
  distanceFromRssi,
  rangeErrorFactor,
} from './pathloss.js';
export { TowerRegistry, seedTowers, DEFAULT_BOUNDS } from './towers.js';
export {
  Phone,
  makeImei,
  isValidImei,
  makeImsi,
  generateRandomWalkTrack,
  generateWaypointTrack,
  defaultRouteWaypoints,
} from './phone.js';
export {
  trilaterate,
  DEFAULT_SOLVER,
} from './trilateration.js';
export { NetworkCore, RecordType } from './network.js';
export { CeirRegistry, CeirStatus } from './ceir.js';
export { Emitter } from './emitter.js';
export {
  runSimulation,
  summariseError,
  DEFAULT_SCENARIO,
} from './simulation.js';
