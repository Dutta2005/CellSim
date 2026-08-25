/**
 * Simulation orchestrator.
 *
 * Drives one scenario end to end and produces a self-contained result object:
 * for every timestep, the phone's true position, the RSSI readings the network
 * saw, and the position the trilateration engine recovered from them.
 *
 * The important structural point is the DATA FLOW, which mirrors how a real
 * location request works and never short-circuits it:
 *
 *   true position                        (known only to the simulator)
 *        |  path loss + noise
 *        v
 *   RSSI readings  ---> CDR log          (what the operator actually stores)
 *                          |
 *                          |  inverse path loss  <-- estimated, not true, range
 *                          v
 *                    range estimates
 *                          |  least squares
 *                          v
 *                   estimated position   (what an investigator recovers)
 *
 * The solver is fed *only* from the CDR log. True distances are used for the
 * forward model and the error metric, never as solver input.
 */

import { CeirRegistry } from './ceir.js';
import { distance, mean, percentile, rms } from './geometry.js';
import { NetworkCore, RecordType } from './network.js';
import { DEFAULT_PATH_LOSS, distanceFromRssi, rssiFromDistance } from './pathloss.js';
import {
  Phone,
  defaultRouteWaypoints,
  generateRandomWalkTrack,
  generateWaypointTrack,
  makeImei,
  makeImsi,
} from './phone.js';
import { DEFAULT_BOUNDS, TowerRegistry, seedTowers } from './towers.js';
import { DEFAULT_SOLVER, trilaterate } from './trilateration.js';
import { createRngPair } from './random.js';

export const DEFAULT_SCENARIO = {
  seed: 42,
  durationS: 1200,
  dtSeconds: 10,
  mobility: /** @type {'waypoint'|'random-walk'} */ ('waypoint'),
  speedMps: 12, // ~43 km/h, a vehicle on urban roads
  start: { x: 600, y: 600 },
  /** Cap on neighbour cells reported per timestep. GSM handsets report 6. */
  maxNeighbours: 6,
  pathLoss: DEFAULT_PATH_LOSS,
  solver: DEFAULT_SOLVER,
  bounds: DEFAULT_BOUNDS,
};

/**
 * Run a full scenario.
 *
 * @param {object} [options]
 * @param {number} [options.seed]
 * @param {number} [options.durationS]
 * @param {number} [options.dtSeconds]
 * @param {'waypoint'|'random-walk'} [options.mobility]
 * @param {number} [options.speedMps]
 * @param {{x:number,y:number}} [options.start]
 * @param {Array<{x:number,y:number,t:number}>} [options.waypoints]
 * @param {number} [options.maxNeighbours]
 * @param {Partial<typeof DEFAULT_PATH_LOSS>} [options.pathLoss]
 * @param {Partial<typeof DEFAULT_SOLVER>} [options.solver]
 * @param {import('../index.js').Tower[]} [options.towers]
 * @param {Phone} [options.phone]
 * @param {string[]} [options.blacklistImeis]
 * @returns {import('../index.js').SimulationResult}
 */
export function runSimulation(options = {}) {
  const config = {
    ...DEFAULT_SCENARIO,
    ...options,
    pathLoss: { ...DEFAULT_PATH_LOSS, ...(options.pathLoss ?? {}) },
    solver: { ...DEFAULT_SOLVER, ...(options.solver ?? {}) },
    bounds: { ...DEFAULT_BOUNDS, ...(options.bounds ?? {}) },
  };

  const rng = createRngPair(config.seed);
  const registry = new TowerRegistry(config.towers ?? seedTowers());
  const ceir = new CeirRegistry();
  const network = new NetworkCore({ ceir });

  const phone =
    config.phone ??
    new Phone({
      imei: makeImei('35209800', '123456'),
      imsi: makeImsi(404, 45, '0012345678'),
      label: 'Target handset',
      msisdn: '+919876543210',
    });

  for (const imei of config.blacklistImeis ?? []) {
    ceir.blacklist(imei, { reason: 'REPORTED_STOLEN', reportedBy: 'CEIR-IN', atT: 0 });
  }

  // ---- ground truth track -------------------------------------------------
  const track =
    config.mobility === 'random-walk'
      ? generateRandomWalkTrack({
          start: config.start,
          speedMps: config.speedMps,
          durationS: config.durationS,
          dtSeconds: config.dtSeconds,
          bounds: config.bounds,
          rng: rng.track,
        })
      : generateWaypointTrack({
          waypoints: config.waypoints ?? defaultRouteWaypoints(config.durationS),
          dtSeconds: config.dtSeconds,
        });

  /** @type {import('../index.js').Timestep[]} */
  const timesteps = [];

  for (const sample of track) {
    const truth = { x: sample.x, y: sample.y };
    const visible = registry.inRange(truth);

    // ---- forward model: true distance -> RSSI ----------------------------
    const observations = [];
    for (const { tower, distanceM } of visible) {
      const rssiDbm = rssiFromDistance({
        distanceM,
        txPowerDbm: tower.txPowerDbm,
        config: config.pathLoss,
        rng: rng.noise,
      });
      // Below receiver sensitivity the handset cannot decode the cell at all.
      if (rssiDbm < config.pathLoss.sensitivityDbm) continue;
      observations.push({ tower, trueDistanceM: distanceM, rssiDbm });
    }

    // A handset camps on the STRONGEST cell, which with varied TxPower is not
    // necessarily the nearest one.
    observations.sort((a, b) => b.rssiDbm - a.rssiDbm);
    const reported = observations.slice(0, config.maxNeighbours);

    // ---- log to the CDR ---------------------------------------------------
    for (let i = 0; i < reported.length; i++) {
      const obs = reported[i];
      network.register({
        imei: phone.imei,
        imsi: phone.imsi,
        tower: obs.tower,
        rssiDbm: obs.rssiDbm,
        timestamp: sample.t,
        type: i === 0 ? RecordType.REGISTRATION : RecordType.MEASUREMENT,
      });
    }

    // ---- inverse model: read back from the log and solve ------------------
    // Deliberately re-read from the CDR rather than reusing `reported`, so the
    // solver only ever sees data the network actually persisted.
    const logged = network.measurementSet(phone.imei, sample.t);
    const readings = logged.map((record) => {
      const tower = registry.get(record.towerId);
      return {
        towerId: tower.id,
        x: tower.x,
        y: tower.y,
        distanceM: distanceFromRssi({
          rssiDbm: record.rssiDbm,
          txPowerDbm: tower.txPowerDbm,
          config: config.pathLoss,
        }),
        rssiDbm: record.rssiDbm,
      };
    });

    const fix = trilaterate(readings, config.solver);
    const errorM = fix.ok ? distance(truth, { x: fix.x, y: fix.y }) : null;

    timesteps.push({
      t: sample.t,
      truth,
      servingTowerId: reported[0]?.tower.id ?? null,
      readings: readings.map((r, i) => ({
        ...r,
        trueDistanceM: reported[i]?.trueDistanceM ?? null,
      })),
      fix,
      errorM,
    });
  }

  return {
    config,
    phone,
    towers: registry.all(),
    bounds: config.bounds,
    timesteps,
    network,
    ceir,
    metrics: summariseError(timesteps),
  };
}

/**
 * Error statistics across a run.
 *
 * Reports median and p95 alongside the mean because the error distribution is
 * heavily right-skewed — a handful of bad-geometry timesteps in the map corners
 * drag the mean well above the typical case. p95 is the honest "how bad does it
 * get" figure, and CEP50 (the median) is the industry-standard way to quote
 * positioning accuracy.
 *
 * @param {import('../index.js').Timestep[]} timesteps
 */
export function summariseError(timesteps) {
  const solved = timesteps.filter((s) => s.fix.ok && s.errorM != null);
  const errors = solved.map((s) => s.errorM);
  const gdops = solved.map((s) => s.fix.gdop).filter((g) => Number.isFinite(g));

  return {
    totalSteps: timesteps.length,
    solvedSteps: solved.length,
    unsolvedSteps: timesteps.length - solved.length,
    solveRate: timesteps.length ? solved.length / timesteps.length : 0,
    meanErrorM: mean(errors),
    medianErrorM: percentile(errors, 0.5), // CEP50
    p95ErrorM: percentile(errors, 0.95),
    maxErrorM: errors.length ? Math.max(...errors) : NaN,
    rmseM: rms(errors),
    meanGdop: mean(gdops),
    meanReadings: mean(solved.map((s) => s.fix.readingCount)),
  };
}
