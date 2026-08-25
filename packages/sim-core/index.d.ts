/**
 * Type declarations for @cellsim/sim-core.
 *
 * The core is authored in JavaScript; these are hand-maintained so the React +
 * TypeScript app consuming it is fully typed. Keep in sync with src/.
 */

// ---------------------------------------------------------------------------
// Geometry & configuration
// ---------------------------------------------------------------------------

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PathLossConfig {
  /** Path-loss exponent n. 2 = free space, 2.7-3.5 = urban, 4+ = dense/indoor. */
  pathLossExponent: number;
  /** Log-normal shadowing standard deviation, in dB. 0 = noise-free. */
  noiseStdDevDb: number;
  /** Reference loss at 1 m. 0 matches the simplified formula; ~40 is realistic. */
  referenceLossDb: number;
  /** Receiver sensitivity floor in dBm; weaker cells are not reported. */
  sensitivityDbm: number;
  /** Lower clamp on distance, to avoid log10(0). */
  minDistanceM: number;
}

export interface SolverConfig {
  /** Run Levenberg-Marquardt refinement after the closed-form solve. */
  refine: boolean;
  weighting: 'inverse-square' | 'inverse' | 'uniform';
  maxIterations: number;
  /** Convergence threshold on the position update, in metres. */
  convergenceM: number;
  minReadings: number;
}

// ---------------------------------------------------------------------------
// Network entities
// ---------------------------------------------------------------------------

export interface Tower extends Point {
  id: string;
  name: string;
  txPowerDbm: number;
  coverageRadiusM: number;
  /** Mobile Country Code. */
  mcc: number;
  /** Mobile Network Code. */
  mnc: number;
  /** Location Area Code. */
  lac: number;
  /** Cell Identity. */
  cellId: number;
}

export type RecordTypeName = 'REGISTRATION' | 'MEASUREMENT';

export const RecordType: {
  readonly REGISTRATION: 'REGISTRATION';
  readonly MEASUREMENT: 'MEASUREMENT';
};

export interface CdrRecord {
  seq: number;
  timestamp: number;
  imei: string;
  imsi: string;
  towerId: string;
  towerName: string;
  cellId: number;
  lac: number;
  mcc: number;
  mnc: number;
  rssiDbm: number;
  type: RecordTypeName;
  /**
   * True when this record raised a CEIR match — i.e. a REGISTRATION by
   * blacklisted equipment. Measurement records are never flagged (they carry no
   * IMEI check); to pull every record for a blacklisted handset, query by IMEI.
   */
  flagged: boolean;
}

export interface HlrEntry {
  imsi: string;
  imei: string;
  lac: number;
  lastCellId: number;
  lastTowerId: string;
  lastSeenT: number;
  blacklisted: boolean;
}

export interface FlaggedEvent {
  seq: number;
  timestamp: number;
  imei: string;
  imsi: string;
  towerId: string;
  towerName: string;
  cellId: number;
  lac: number;
  rssiDbm: number;
  reason: string;
  reportedBy: string;
  alert: string;
}

export type CeirStatusName = 'BLACKLISTED' | 'CLEAR';

export const CeirStatus: {
  readonly BLACKLISTED: 'BLACKLISTED';
  readonly CLEAR: 'CLEAR';
};

export interface CeirEntry {
  imei: string;
  status: CeirStatusName;
  reason: string;
  reportedBy: string;
  reportedAtT: number;
}

// ---------------------------------------------------------------------------
// Trilateration
// ---------------------------------------------------------------------------

export interface Reading extends Point {
  /** Estimated range to the tower, in metres. */
  distanceM: number;
  towerId?: string;
  rssiDbm?: number;
  /** Explicit override for the solver's automatic weighting. */
  weight?: number;
}

export interface FixSuccess {
  ok: true;
  x: number;
  y: number;
  method: string;
  iterations: number;
  readingCount: number;
  /** Weighted RMS range residual — computable without ground truth. */
  residualRmsM: number;
  /** Geometric Dilution of Precision; ~1 good, >5 poorly constrained. */
  gdop: number;
}

export interface FixFailure {
  ok: false;
  reason: string;
  readingCount: number;
}

export type Fix = FixSuccess | FixFailure;

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

export interface TrackSample extends Point {
  /** Seconds since scenario start. */
  t: number;
}

export interface TimestepReading extends Reading {
  towerId: string;
  rssiDbm: number;
  /** True distance — for error analysis only; never fed to the solver. */
  trueDistanceM: number | null;
}

export interface Timestep {
  t: number;
  truth: Point;
  servingTowerId: string | null;
  readings: TimestepReading[];
  fix: Fix;
  /** Distance between the fix and the truth, in metres; null if unsolved. */
  errorM: number | null;
}

export interface ErrorMetrics {
  totalSteps: number;
  solvedSteps: number;
  unsolvedSteps: number;
  solveRate: number;
  meanErrorM: number;
  /** CEP50 — the industry-standard accuracy figure. */
  medianErrorM: number;
  p95ErrorM: number;
  maxErrorM: number;
  rmseM: number;
  meanGdop: number;
  meanReadings: number;
}

export interface ScenarioConfig {
  seed: number;
  durationS: number;
  dtSeconds: number;
  mobility: 'waypoint' | 'random-walk';
  speedMps: number;
  start: Point;
  waypoints?: TrackSample[];
  maxNeighbours: number;
  pathLoss: PathLossConfig;
  solver: SolverConfig;
  bounds: Bounds;
  towers?: Tower[];
  phone?: Phone;
  blacklistImeis?: string[];
}

export interface SimulationResult {
  config: ScenarioConfig;
  phone: Phone;
  towers: Tower[];
  bounds: Bounds;
  timesteps: Timestep[];
  network: NetworkCore;
  ceir: CeirRegistry;
  metrics: ErrorMetrics;
}

// ---------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------

export interface Rng {
  next(): number;
  uniform(min: number, max: number): number;
  gaussian(mean?: number, stdDev?: number): number;
}

export declare class Emitter {
  on(event: string, handler: (payload: any) => void): () => void;
  off(event: string, handler: (payload: any) => void): void;
  emit(event: string, payload?: unknown): void;
  removeAllListeners(): void;
}

export declare class TowerRegistry {
  constructor(towers?: Tower[]);
  byId: Map<string, Tower>;
  readonly size: number;
  add(tower: Tower): this;
  get(id: string): Tower | undefined;
  all(): Tower[];
  inRange(position: Point): Array<{ tower: Tower; distanceM: number }>;
}

export declare class Phone {
  constructor(args: { imei: string; imsi: string; label?: string; msisdn?: string });
  imei: string;
  imsi: string;
  label: string;
  msisdn: string | null;
}

export declare class CeirRegistry {
  entries: Map<string, CeirEntry>;
  blacklist(
    imei: string,
    args?: { reason?: string; reportedBy?: string; atT?: number }
  ): CeirEntry;
  unblacklist(imei: string): boolean;
  isBlacklisted(imei: string): boolean;
  entry(imei: string): CeirEntry | null;
  list(): CeirEntry[];
  clear(): void;
}

export interface CdrQuery {
  imei?: string;
  imsi?: string;
  towerId?: string;
  fromT?: number;
  toT?: number;
  type?: RecordTypeName;
  flaggedOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface NetworkStats {
  records: number;
  registrations: number;
  measurements: number;
  distinctImeis: number;
  distinctTowers: number;
  flaggedEvents: number;
  timeRange: { fromT: number; toT: number } | null;
}

export declare class NetworkCore {
  constructor(args?: { ceir?: CeirRegistry });
  records: CdrRecord[];
  byImei: Map<string, CdrRecord[]>;
  byTower: Map<string, CdrRecord[]>;
  hlr: Map<string, HlrEntry>;
  flaggedEvents: FlaggedEvent[];
  events: Emitter;
  register(args: {
    imei: string;
    imsi: string;
    tower: Tower;
    rssiDbm: number;
    timestamp: number;
    type?: RecordTypeName;
  }): CdrRecord;
  query(filter?: CdrQuery): CdrRecord[];
  measurementSet(imei: string, timestamp: number, toleranceS?: number): CdrRecord[];
  hlrLookup(imsi: string): HlrEntry | null;
  imsisForImei(imei: string): string[];
  stats(): NetworkStats;
  onRegistration(handler: (record: CdrRecord) => void): () => void;
  onFlagged(handler: (event: FlaggedEvent) => void): () => void;
  clear(): void;
}

// ---------------------------------------------------------------------------
// Functions & constants
// ---------------------------------------------------------------------------

export declare const DEFAULT_PATH_LOSS: PathLossConfig;
export declare const DEFAULT_SOLVER: SolverConfig;
export declare const DEFAULT_BOUNDS: Bounds;
export declare const DEFAULT_SCENARIO: ScenarioConfig;

export declare function mulberry32(seed: number): () => number;
export declare function makeRng(seed: number): Rng;
export declare function createRngPair(seed: number): { track: Rng; noise: Rng };

export declare function distance(a: Point, b: Point): number;
export declare function clamp(n: number, min: number, max: number): number;
export declare function normaliseAngle(radians: number): number;
export declare function reflectIntoBounds(
  pos: Point,
  heading: number,
  bounds: Bounds
): Point & { heading: number };
export declare function percentile(values: number[], p: number): number;
export declare function mean(values: number[]): number;
export declare function rms(values: number[]): number;

export declare function rssiFromDistance(args: {
  distanceM: number;
  txPowerDbm: number;
  config: Partial<PathLossConfig>;
  rng?: Rng;
}): number;
export declare function distanceFromRssi(args: {
  rssiDbm: number;
  txPowerDbm: number;
  config: Partial<PathLossConfig>;
}): number;
export declare function rangeErrorFactor(config: Partial<PathLossConfig>): number;

export declare function seedTowers(): Tower[];

export declare function makeImei(tac8?: string, serial6?: string): string;
export declare function isValidImei(imei: string): boolean;
export declare function makeImsi(mcc?: number, mnc?: number, msin10?: string): string;

export declare function generateRandomWalkTrack(args: {
  start: Point;
  speedMps: number;
  durationS: number;
  dtSeconds: number;
  turnStdDevRad?: number;
  initialHeadingRad?: number;
  bounds?: Bounds;
  rng: Rng;
}): TrackSample[];
export declare function generateWaypointTrack(args: {
  waypoints: TrackSample[];
  dtSeconds: number;
}): TrackSample[];
export declare function defaultRouteWaypoints(durationS?: number): TrackSample[];

export declare function trilaterate(
  readings: Reading[],
  options?: Partial<SolverConfig>
): Fix;

export declare function runSimulation(
  options?: Partial<Omit<ScenarioConfig, 'pathLoss' | 'solver' | 'bounds'>> & {
    pathLoss?: Partial<PathLossConfig>;
    solver?: Partial<SolverConfig>;
    bounds?: Partial<Bounds>;
  }
): SimulationResult;

export declare function summariseError(timesteps: Timestep[]): ErrorMetrics;
