# CellSim — Complete Technical Walkthrough

> **What this project is:** An educational, fully-offline simulator that models how a mobile network locates a handset using signal strength (RSSI-based trilateration) and how IMEI-based equipment blacklisting (CEIR) works. Everything is synthetic — no radios, no real subscribers, no network access.

---

## High-Level Architecture

```mermaid
graph TD
    A["Monorepo Root<br/>package.json<br/>npm workspaces"] --> B["@cellsim/sim-core<br/>Pure JavaScript engine<br/>Zero DOM dependencies"]
    A --> C["@cellsim/web<br/>React 18 + TypeScript + Vite<br/>SVG visualisation layer"]
    C -->|"imports"| B
    B -.->|"has no idea<br/>the UI exists"| C
```

The codebase is an **npm workspaces monorepo** with a strict one-way dependency: the web app imports the simulation core, but the core has zero knowledge of the UI. You could delete `packages/web` entirely and the physics engine would still compile, run, and pass all 43 tests.

---

## Monorepo Root

### [package.json](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/package.json)

The workspace root. Declares two workspace packages (`packages/sim-core` and `packages/web`) and exposes five convenience scripts that delegate to the appropriate workspace:

| Script            | What it does                                                                 |
| ----------------- | ---------------------------------------------------------------------------- |
| `npm test`        | Runs the sim-core test suite via Node's built-in `node:test` runner          |
| `npm run report`  | Executes the accuracy benchmarking script (noise sweeps, solver comparisons) |
| `npm run dev`     | Starts the Vite dev server for the React app on port 5173                    |
| `npm run build`   | TypeScript typecheck + Vite production build                                 |
| `npm run preview` | Serves the production build locally                                          |

Engine requirement: Node 20.19+ or 22.12+ (Vite 8's minimum). The only runtime dependency beyond React/Vite is **mathjs** (used for the linear-algebra solve in trilateration).

### [README.md](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/README.md)

Comprehensive documentation covering quick start, usage instructions, architecture diagrams, results tables from the accuracy report, the solver algorithm explanation, modelling caveats, and stretch goals. This is the project's primary documentation.

---

## Package 1: `@cellsim/sim-core` — The Physics Engine

> **Language:** Plain JavaScript (ES Modules)  
> **Dependencies:** `mathjs` (for `lusolve` — solving linear systems)  
> **Type Safety:** Hand-maintained `.d.ts` file consumed by the TypeScript web app  
> **Test Runner:** Node's built-in `node:test` — no test framework dependency

### [package.json](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/package.json)

Declares the package as `@cellsim/sim-core`, sets entry point to `src/index.js`, exposes TypeScript types via `index.d.ts`, and defines two scripts: `test` and `report`.

### [index.d.ts](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/index.d.ts)

**407 lines of hand-maintained TypeScript declarations.** This is the type contract between the JavaScript engine and the TypeScript React app. It defines every interface, class, function signature, and constant the web app can import. Key types include:

| Type               | What it represents                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| `Point`, `Bounds`  | 2D coordinates and rectangular boundaries in metres                                                |
| `PathLossConfig`   | RF propagation parameters (exponent, noise, sensitivity floor)                                     |
| `SolverConfig`     | Trilateration solver tuning (refinement, weighting, convergence)                                   |
| `Tower`            | A cell tower with position, transmit power, coverage radius, and GSM identity (MCC/MNC/LAC/CellID) |
| `CdrRecord`        | A single Call Detail Record — the operator's log of a subscriber event                             |
| `HlrEntry`         | Home Location Register entry — the network's last-known location for a SIM                         |
| `FlaggedEvent`     | A CEIR-triggered alert when a blacklisted handset registers                                        |
| `CeirEntry`        | An equipment blacklist entry (IMEI + reason + reporter)                                            |
| `Reading`, `Fix`   | Trilateration input (tower position + estimated range) and output (position + quality metrics)     |
| `Timestep`         | One simulation tick: truth position, RSSI readings, solver fix, error                              |
| `SimulationResult` | The complete output of a simulation run                                                            |

---

### Source Files (`src/`)

#### [index.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/index.js) — Public API Surface

**The barrel file.** Re-exports every public function, class, and constant from the internal modules. This is the single entry point that the web app (and the accuracy report script) imports from. Nothing is exported that is not in this file.

---

#### [random.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/random.js) — Deterministic Pseudo-Random Number Generation

**Why it exists:** The entire simulator must be deterministic — the same seed must produce a byte-identical run. This is critical for two reasons: tests can assert on exact numeric results, and the UI can re-run the simulation when you drag a slider and get consistent comparisons.

**What it provides:**

- [mulberry32](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/random.js#L19-L28) — A fast 32-bit PRNG that produces floats in [0, 1). Small, no external dependency, good statistical quality for simulation use.
- [makeRng](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/random.js#L34-L71) — Wraps the raw generator with `uniform(min, max)` and `gaussian(mean, stdDev)` methods. The Gaussian uses **Box-Muller (polar form)** and caches the second value for efficiency. Critical design note: it always draws from the RNG even when stdDev is 0, to keep the stream aligned across runs with different noise levels.
- [createRngPair](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/random.js#L82-L89) — Creates **two independent streams** from one seed: `track` (drives phone mobility) and `noise` (drives RSSI measurement noise). These are decorrelated using a golden-ratio XOR offset. This separation guarantees that changing the noise slider never perturbs the ground-truth path.

---

#### [geometry.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/geometry.js) — Plane Geometry Utilities

**Coordinate system:** Positions are `{ x, y }` in **metres** on a flat local grid (not lat/long). Over a 5 km × 5 km area, Earth curvature error is negligible. This keeps the trilateration linear algebra clean and readable.

**Functions:**

| Function                                                                                                       | Purpose                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [distance](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/geometry.js#L12-L16)          | Euclidean distance between two points using `Math.hypot`                                                                                                                                           |
| [clamp](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/geometry.js#L19-L21)             | Constrain a number into `[min, max]`                                                                                                                                                               |
| [reflectIntoBounds](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/geometry.js#L33-L58) | Bounces a moving point off the scenario walls by reflecting its heading. Uses reflection instead of clamping to avoid the phone "sticking" to edges, which would produce degenerate tower geometry |
| [normaliseAngle](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/geometry.js#L61-L66)    | Wraps an angle into (-π, π]                                                                                                                                                                        |
| [percentile](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/geometry.js#L74-L83)        | Linearly-interpolated percentile of a numeric array (non-mutating — sorts a copy)                                                                                                                  |
| [mean](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/geometry.js#L86-L89)              | Arithmetic mean                                                                                                                                                                                    |
| [rms](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/geometry.js#L92-L95)               | Root mean square                                                                                                                                                                                   |

---

#### [pathloss.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/pathloss.js) — The RF Signal Propagation Model

**The physics engine of the simulator.** Implements the **log-distance path-loss model**, which is the standard formula for how signal strength decays with distance:

```
RSSI = TxPower − 10 · n · log₁₀(d) + N(0, σ)
```

**Three exports:**

- [rssiFromDistance](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/pathloss.js#L60-L75) — **Forward model**: given a true distance, tower's transmit power, and config, returns an RSSI reading in dBm. When an RNG is provided, adds log-normal shadowing noise. The noise draw is always consumed even at σ=0 to keep streams aligned.

- [distanceFromRssi](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/pathloss.js#L92-L96) — **Inverse model**: given an RSSI reading, estimates the distance: `d = 10^((TxPower − RSSI) / (10n))`. This is what makes RSSI trilateration fundamentally shaky — the relationship is exponential, so a fixed dB error becomes a multiplicative range error that grows with distance.

- [rangeErrorFactor](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/pathloss.js#L103-L106) — Computes the 1-sigma multiplicative range-error factor implied by the noise level: `10^(σ / 10n)`. Used by the UI to annotate "at these settings, ranges are +/−58%".

**Default config** ([DEFAULT_PATH_LOSS](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/pathloss.js#L37-L48)): exponent 3.0 (suburban), noise 6 dB, reference loss 0, sensitivity floor -110 dBm.

> [!IMPORTANT]
> The `referenceLossDb: 0` means absolute dBm values are optimistic by ~40 dB compared to real-world readings. This is intentional — the constant cancels in the inverse model, so all trilateration geometry and accuracy relationships are unaffected.

---

#### [towers.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/towers.js) — Cell Tower Registry

**Two exports:**

- [TowerRegistry](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/towers.js#L16-L66) — A Map-backed registry that stores towers by ID and answers the critical query: "which towers can see this point?" The [inRange](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/towers.js#L57-L65) method returns all towers whose coverage radius contains the given position, sorted nearest-first. Coverage radius is a hard geometric cutoff modelling where a real handset would lose sync.

- [seedTowers](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/towers.js#L81-L109) — Creates the **default 8-tower deployment** across a 5 km × 5 km area in a hex-like 3-2-3 pattern. Towers have varied transmit power (41–46 dBm) and coverage radius (2.3–2.9 km). GSM identity uses MCC 404 / MNC 45 (a real Indian operator prefix) for plausibility. Towers are split across two Location Area Codes.

- [DEFAULT_BOUNDS](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/towers.js#L112) — The 5000 × 5000 metre scenario area.

---

#### [phone.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/phone.js) — Handset Model & Mobility

**Three concerns in one file:**

**1. Identifier Generation:**

- [makeImei](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/phone.js#L49-L55) — Builds a Luhn-valid 15-digit IMEI (Type Allocation Code + serial + check digit). The Luhn algorithm is implemented inline.
- [isValidImei](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/phone.js#L61-L64) — Validates a 15-digit IMEI against its Luhn check digit.
- [makeImsi](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/phone.js#L72-L76) — Builds a 15-digit IMSI (MCC + MNC + MSIN).

> [!NOTE]
> IMEI identifies the **hardware**, IMSI identifies the **SIM**. The distinction is the entire reason CEIR blacklisting works — swapping the SIM changes the IMSI but not the IMEI.

**2. The Phone class:**

- [Phone](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/phone.js#L87-L104) — A subscriber device with IMEI, IMSI, a human-readable label, and an optional MSISDN (phone number). Constructor validates the IMEI's Luhn check digit.

**3. Mobility Models (ground-truth track generation):**

- [generateRandomWalkTrack](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/phone.js#L129-L162) — Produces a **correlated random walk** where heading is perturbed by a small Gaussian each step rather than redrawn uniformly. This produces smooth, realistic trajectories. Uses `reflectIntoBounds` to bounce off scenario edges.
- [generateWaypointTrack](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/phone.js#L174-L203) — Deterministic route through timestamped waypoints, resampled at a fixed interval by linear interpolation. Speed between waypoints is implied by distance and time delta.
- [defaultRouteWaypoints](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/phone.js#L211-L224) — A cross-town route through 8 points that deliberately passes close to some towers and through weak-coverage corners.

---

#### [emitter.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/emitter.js) — Minimal Event Emitter

**Why hand-rolled:** The core must be isomorphic — it runs identically in Node.js (for tests) and in the browser (via Vite). Using `node:events` would require a polyfill in the browser bundle.

[Emitter](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/emitter.js#L9-L49) provides `on()`, `off()`, `emit()`, and `removeAllListeners()`. The `on()` method returns an unsubscribe function (what React cleanup effects want). Handlers iterate a copy of the set so unsubscribing mid-dispatch is safe.

---

#### [ceir.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/ceir.js) — Central Equipment Identity Register

Models India's CEIR / the GSMA's global IMEI database — the shared blacklist of stolen handset hardware identities.

[CeirRegistry](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/ceir.js#L28-L89) — A Map keyed on IMEI with these operations:

| Method                  | What it does                                                                |
| ----------------------- | --------------------------------------------------------------------------- |
| `blacklist(imei, opts)` | Adds an IMEI with a reason (e.g. `REPORTED_STOLEN`) and reporting party     |
| `unblacklist(imei)`     | Removes an IMEI (recovered or wrongly-reported device)                      |
| `isBlacklisted(imei)`   | Boolean lookup                                                              |
| `entry(imei)`           | Full entry with reason and reporter (used by NetworkCore for alert details) |
| `list()`                | All entries                                                                 |

> [!NOTE]
> The registry is keyed on IMEI, not IMSI. This is the entire point — swapping the SIM defeats IMSI-based tracking but leaves the IMEI unchanged.

---

#### [network.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/network.js) — Simulated Network Core (CDR + HLR)

**The operator's-eye view of the world.** This is the most complex module in the core. It models two things a real mobile operator maintains:

**CDR (Call Detail Records):** An append-only log of subscriber events. Two record types mirror real network data:

- `REGISTRATION` — The serving cell the handset attached to (the strongest, not necessarily nearest, cell)
- `MEASUREMENT` — Neighbour-cell readings the handset reports back (up to 6 in GSM). These are what make trilateration possible — one serving cell alone gives a cell polygon, not a coordinate fix

**HLR (Home Location Register):** The network's last-known location for each subscriber, updated only on serving-cell registrations (not on neighbour measurements).

[NetworkCore](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/network.js#L32-L254) key methods:

| Method                                                                                                       | Purpose                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [register](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/network.js#L66-L147)        | Logs a CDR record, updates HLR (if registration), checks CEIR blacklist (only on registration — measurements carry no IMEI to check), emits events  |
| [query](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/network.js#L164-L188)          | Filters the CDR log by IMEI, IMSI, tower, time range, type, flagged status. Supports pagination. Uses the narrowest available index for performance |
| [measurementSet](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/network.js#L199-L205) | Returns all readings for one handset at one instant — exactly what the trilateration engine needs                                                   |
| [hlrLookup](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/network.js#L211-L213)      | Current location-register entry for a SIM                                                                                                           |
| [imsisForImei](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/network.js#L216-L220)   | Every IMSI ever attached to a given IMEI — how a SIM swap shows up in the logs                                                                      |

**Internal indexes:** Records are indexed three ways — `records[]` (chronological), `byImei` (Map), and `byTower` (Map). The query method picks the narrowest index automatically.

**CEIR integration:** On every registration, the CEIR registry is consulted. If the IMEI is blacklisted, the record is marked `flagged: true` and a `FlaggedEvent` is emitted. Measurement records are never flagged because the real EIR lookup is part of the attach procedure.

---

#### [trilateration.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/trilateration.js) — The Position Solver

**The mathematical core of the project.** Takes 3+ tower positions with estimated ranges and produces a position fix. Uses a **two-stage algorithm** because neither stage alone is good enough:

**Stage 1 — Linear Least Squares (closed-form):**

- [linearSolve](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/trilateration.js#L120-L146) — Subtracting pairs of range-circle equations cancels the quadratic (x² + y²) terms, leaving a linear system: `2(xᵢ − xᵣ)·x + 2(yᵢ − yᵣ)·y = ...`. Solved via weighted normal equations (A^T W A) p = A^T W b.
- Uses the nearest tower as the reference (most reliable range estimate).
- Exact when ranges are exact, but with noise the squaring step distorts the error distribution and biases the fix.
- Needs no initial guess — non-iterative.

**Stage 2 — Levenberg-Marquardt Refinement (iterative):**

- [levenbergMarquardt](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/trilateration.js#L179-L241) — Minimises the **true nonlinear residuals** `Σ wᵢ(‖p − tᵢ‖ − rᵢ)²`, seeded from Stage 1.
- LM interpolates between Gauss-Newton (fast near the solution) and gradient descent (safe far away) via a damping term λ. After each trial step: if cost decreases → accept and relax λ; if not → reject and increase λ.
- This is what stops the solver diverging on ill-posed 3-reading fixes. Plain Gauss-Newton was tried and diverges badly on this problem — with 3 noisy readings, an undamped step can throw the fix thousands of km off the map.

**Quality metrics (no ground truth needed):**

- [residualRms](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/trilateration.js#L262-L270) — Unweighted RMS of measured-vs-implied range residuals. Something a real network could compute as a confidence estimate.
- [computeGdop](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/trilateration.js#L282-L299) — Geometric Dilution of Precision. Measures how tower geometry amplifies range error into position error. ~1 is excellent (well-spread towers), >5 means bunched towers and a poorly constrained fix.

**Weighting:** [weightFor](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/trilateration.js#L57-L63) — Three modes: `inverse-square` (1/r², statistically motivated default since RSSI range error variance scales as r²), `inverse` (1/r), `uniform`.

[trilaterate](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/trilateration.js#L308-L379) — The public entry point. Returns a discriminated union: `FixSuccess` (with x, y, method, iterations, readingCount, residualRmsM, gdop) or `FixFailure` (with reason).

---

#### [simulation.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/simulation.js) — The Orchestrator

**Wires everything together** and drives one scenario end-to-end. The critical design principle is the **data flow**, which mirrors how a real location request works and never short-circuits:

```mermaid
flowchart TD
    A["True position<br/>(known only to simulator)"] -->|"path loss + noise"| B["RSSI readings"]
    B -->|"logged"| C["CDR log<br/>(what the operator stores)"]
    C -->|"inverse path loss<br/>(estimated, not true, range)"| D["Range estimates"]
    D -->|"least squares"| E["Estimated position<br/>(what an investigator recovers)"]
```

[runSimulation](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/simulation.js#L76-L203) — The main function. For each timestep:

1. Gets the phone's true position from the mobility track
2. Finds visible towers via `TowerRegistry.inRange()`
3. **Forward model**: Converts true distance → RSSI via `rssiFromDistance()` with noise
4. Filters by receiver sensitivity floor and sorts by signal strength (strongest first)
5. Logs the strongest cell as REGISTRATION and the rest as MEASUREMENT to the CDR
6. **Inverse model**: Re-reads from the CDR (never reuses the forward-model data) and estimates distance via `distanceFromRssi()`
7. Feeds the range estimates to `trilaterate()` and records the error vs ground truth

> [!IMPORTANT]
> The solver is deliberately fed **only from the CDR log**, never from ground truth. The simulation re-reads its own logged data at step 6, which is what a real investigator would do. This is tested explicitly in the test suite.

[summariseError](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/simulation.js#L216-L234) — Computes run-wide accuracy statistics: CEP50 (median — the industry standard), p95, RMSE, max, solve rate, mean GDOP, mean readings per fix.

[DEFAULT_SCENARIO](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/src/simulation.js#L43-L55) — Seed 42, 1200s duration, 10s timesteps, waypoint mobility at 12 m/s (~43 km/h).

---

### Scripts

#### [accuracy-report.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/scripts/accuracy-report.js) — Benchmarking CLI

Run via `npm run report`. Executes **multiple simulation sweeps** and prints formatted tables:

1. **Noise sweep** (σ = 0–12 dB) — The headline result: positioning error vs signal noise
2. **Path-loss exponent sweep** (n = 2.0–4.0) — Shows steeper exponent is not simply worse
3. **Solver comparison** — Uniform vs inverse-square weighting, with/without LM refinement
4. **Geometry analysis** — Buckets fixes by reading count and shows GDOP/residual correlation
5. **Network core stats** — CDR volume, CEIR flagging, HLR state

All figures come directly from `runSimulation()`, so they match exactly what the React app shows for the same settings.

---

### Test Suite

4 test files, 43 tests total using Node's built-in `node:test` runner:

| File                                                                                                                  | Coverage                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [trilateration.test.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/test/trilateration.test.js) | Noise-free exactness, degenerate geometry (collinear/clustered towers), refinement never increases its own objective, weighting effects |
| [pathloss.test.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/test/pathloss.test.js)           | Forward/inverse round-tripping, sensitivity floor, noise distribution                                                                   |
| [network.test.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/test/network.test.js)             | CDR indexing, pagination, HLR update semantics, IMEI Luhn validation, CEIR blacklisting, SIM-swap detection                             |
| [simulation.test.js](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/sim-core/test/simulation.test.js)       | End-to-end determinism, solver-only-reads-CDR guarantee, path-loss exponent mismatch penalty                                            |

---

## Package 2: `@cellsim/web` — The Visualisation Layer

> **Stack:** React 18 + TypeScript + Vite 8  
> **Rendering:** Pure SVG (no canvas, no D3, no charting library)  
> **Architecture:** Owns zero simulation logic. Holds scenario inputs, passes them to `runSimulation()`, renders the result.

### [package.json](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/package.json)

Dependencies: `@cellsim/sim-core` (workspace link), React 18, React DOM. Dev deps: TypeScript, Vite, `@vitejs/plugin-react`.

### [vite.config.ts](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/vite.config.ts)

Standard Vite + React setup. Port 5173, auto-open. `@cellsim/sim-core` is **excluded from pre-bundling** so edits to the simulation core hot-reload straight into the app without cache staleness.

### [tsconfig.json](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/tsconfig.json)

Strict TypeScript: `strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedIndexedAccess`. Target ES2022, bundler module resolution, React JSX transform.

### [index.html](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/index.html)

Single-page app shell. Sets viewport meta, page title ("CellSim — Trilateration & IMEI Tracking Simulator"), meta description, and mounts the React app at `#root`.

### [main.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/main.tsx)

React entry point. Renders `<App />` inside `<StrictMode>` and imports the global stylesheet.

### [styles.css](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/styles.css)

**~19 KB of vanilla CSS** with CSS custom properties (design tokens), light/dark theme support via `@media (prefers-color-scheme: dark)` and `[data-theme="dark"]`, responsive layout, and styled SVG elements for the map and chart.

---

### Hooks (`src/hooks/`)

#### [useSimulation.ts](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/hooks/useSimulation.ts) — Scenario State → Simulation Result

Defines the `ScenarioInputs` interface (all the knobs the user can adjust) and `DEFAULT_INPUTS`. The hook is a thin `useMemo` wrapper around `runSimulation()` — whenever any input changes, the entire scenario is re-solved from scratch. This is cheap (~120 timesteps) and guarantees determinism: the same knob settings always produce byte-identical output.

Also exports `TARGET_IMEI` — the default handset's IMEI, precomputed so the UI can reference it without constructing a Phone.

#### [usePlayback.ts](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/hooks/usePlayback.ts) — Playback Clock

Manages a timestep index over the precomputed simulation result. The scenario is already fully solved before playback starts — this hook only advances an index, it never drives the simulation.

Key design detail: position is tracked as a float in a ref and only committed to state when the integer step changes, so a 60 Hz `requestAnimationFrame` loop does not force a 60 Hz React render.

Provides: `index`, `playing`, `speed`, `seek(index)`, `toggle()`, `restart()`, `atEnd`. Speed options: 0.5×, 1×, 2×, 4×.

#### [useTheme.ts](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/hooks/useTheme.ts) — Theme Switching

Cycles through `system` → `light` → `dark`. Stamps `data-theme` on `<html>`, which the stylesheet's dark scopes respect. When set to "system", the attribute is removed and the CSS media query takes over.

---

### Library (`src/lib/`)

#### [project.ts](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/lib/project.ts) — Coordinate Projection

Transforms simulation metres into SVG pixels.

| Export                                                                                                      | Purpose                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MAP_SIZE` (720), `MAP_PAD` (46)                                                                            | ViewBox dimensions and margin                                                                                                                                                               |
| [makeProjector](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/lib/project.ts#L39-L55)    | Builds a projector with `x()`, `y()`, `r()` methods and a uniform scale factor. The scale is deliberately uniform on both axes — a non-uniform scale would render range circles as ellipses |
| [polylinePath](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/lib/project.ts#L58-L63)     | Builds an SVG `d` path through a list of points                                                                                                                                             |
| [segmentedPath](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/lib/project.ts#L72-L87)    | Like `polylinePath` but lifts the pen at `null` entries — unsolved timesteps leave visible gaps instead of misleading straight-line bridges                                                 |
| [signalStrength](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/lib/project.ts#L107-L113) | Normalises a cell's inferred range into 0–1 for visual intensity (bar widths, link opacity). Uses log-distance scale so it works correctly across all path-loss exponent settings           |

#### [format.ts](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/lib/format.ts) — Display Formatting

Centralised formatting so units and rounding are consistent everywhere:

| Function                  | Example output        |
| ------------------------- | --------------------- |
| `metres(512)`             | `"512 m"`             |
| `metres(12345)`           | `"12.3 km"`           |
| `dbm(-67.3)`              | `"-67.3 dBm"`         |
| `clock(135)`              | `"02:15"`             |
| `percent(0.95)`           | `"95%"`               |
| `decimal(1.234)`          | `"1.2"`               |
| `imei("352098001234564")` | `"35209800-123456-4"` |

---

### Components (`src/components/`)

#### [App.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/App.tsx) — Application Shell

The root component. **Owns no simulation logic.** It:

1. Holds scenario inputs (`useState<ScenarioInputs>`) and display toggles (`useState<DisplayOptions>`)
2. Passes inputs through `useDeferredValue` (so slider dragging stays responsive while re-solve happens at lower priority)
3. Calls `useSimulation(deferredInputs)` to get the result
4. Calls `usePlayback(result.timesteps.length)` for timeline control
5. Renders a two-column layout: left column (map, transport, error chart, CDR table), right column (controls, RSSI panel, metrics, CEIR panel)

Shows a "stale" opacity fade when deferred inputs lag behind actual inputs.

---

#### [MapView.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/MapView.tsx) — Interactive SVG Map

**The centrepiece of the UI.** Renders a 720×720 SVG viewBox with:

| Layer                               | What it draws                                                                                                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Graticule                           | 1 km grid lines with km axis labels                                                                                                                                                  |
| Coverage footprints (toggleable)    | Filled circles at each tower's nominal coverage radius                                                                                                                               |
| Range-estimate circles (toggleable) | Thin circles centred on reporting towers with the radius of the range **inferred from RSSI**. These are the key visual — noise-free they all cross at a point; with noise they don't |
| Signal links (toggleable)           | Lines from the phone to each reporting cell, opacity proportional to signal strength                                                                                                 |
| Tracks                              | Solid green line = true path (ground truth), dashed blue line = trilaterated estimate. Ghost route shown faintly for the full path, trail builds up to the current step              |
| Tower markers                       | Circles with mast icons. Colour-coded: serving (green), reporting (teal), idle (grey)                                                                                                |
| Position markers                    | Current true position (green dot) and estimated position (blue ring), connected by a red error connector line                                                                        |
| CEIR flag                           | Orange ring + "⚠ CEIR FLAGGED" label when the handset is blacklisted                                                                                                                 |

Includes a comprehensive ARIA label dynamically describing the scene for accessibility.

---

#### [Controls.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/Controls.tsx) — Scenario Configuration Panel

Exposes every tunable parameter:

| Control                | Type     | Range                              |
| ---------------------- | -------- | ---------------------------------- |
| Shadowing noise (σ)    | Slider   | 0–12 dB, step 0.5                  |
| Path-loss exponent (n) | Slider   | 2.0–4.5, step 0.1                  |
| Handset speed          | Slider   | 2–30 m/s, step 1                   |
| Max neighbour cells    | Slider   | 3–8, step 1                        |
| Mobility model         | Select   | Waypoint / Random walk             |
| Solver weighting       | Select   | Inverse-square / Inverse / Uniform |
| Random seed            | Slider   | 1–200                              |
| LM refinement          | Checkbox | On/off                             |
| RSSI range circles     | Checkbox | Show/hide on map                   |
| Handset-to-cell links  | Checkbox | Show/hide on map                   |
| Coverage radii         | Checkbox | Show/hide on map                   |

Also has **3 presets** (Noise-free, Urban, Dense urban) and a Reset button.

Every knob re-runs the whole simulation from the seed, so results are always reproducible.

---

#### [Transport.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/Transport.tsx) — Playback Controls

Play/Pause button, Restart, speed selector (0.5×/1×/2×/4×), a range-input scrubber over the whole run, and a mm:ss clock display. The scrubber is the ground truth for "where are we" — the map, RSSI readout, metrics, chart cursor, and table highlight all read the same index.

---

#### [ErrorChart.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/ErrorChart.tsx) — Position Error Over Time

A hand-drawn SVG line chart (no charting library). Shows the distance from trilaterated fix to true position, in metres, across all timesteps.

Design decisions:

- Y-axis snaps to a **fixed ladder** (250, 500, 1000, 2000, ...) chosen from the run's p95 rather than auto-fitting. This keeps the axis stable so raising noise visibly raises the line instead of auto-rescaling to look identical.
- Steps exceeding the axis are clamped to the top and counted in the caption.
- Shows a **CEP50 median reference line**.
- Supports **click-and-drag scrubbing** with pointer capture — moves the playhead across all other panels simultaneously.
- Hover shows a tooltip with time and error value.

---

#### [CdrTable.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/CdrTable.tsx) — CDR Log Viewer

A paginated, filterable table of every Call Detail Record. Columns: Time, Type (REG/MEAS), Cell name, LAC/CID, RSSI, IMSI, Flag.

- Filterable by record type (All / Registration / Measurement) and flagged-only
- Paginated at 40 rows per page
- Rows are **clickable** — clicking jumps the playhead to that instant
- Flagged rows are highlighted and marked with "⚠ FLAGGED" text
- Current-timestep rows are highlighted
- Serves as the **accessibility fallback** — every data point is readable as plain text, no colour perception required

---

#### [RssiPanel.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/RssiPanel.tsx) — Live Measurement Report

Shows the cells currently reporting to the handset at the active timestep: tower name, Cell ID, RSSI in dBm, estimated range, and a signal-strength bar. The serving cell gets a "SERVING" badge. Deliberately shows only the operator's-eye view — no true distances.

---

#### [MetricsPanel.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/MetricsPanel.tsx) — Accuracy Dashboard

Two sections of stat tiles:

**Run Summary:** CEP50 (median error), p95, RMSE, worst single-step error, solve rate, mean GDOP.

**This Instant:** Current error, GDOP, cell count, range residual. The residual is flagged as "the only one of these an operator could actually compute — it needs no ground truth."

Uses a reusable `Tile` subcomponent for consistent stat display.

---

#### [CeirPanel.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/CeirPanel.tsx) — Equipment Identity & CEIR Panel

Shows the handset's identity (IMEI, IMSI, MSISDN, CDR row count) and provides a "Report handset stolen" button that toggles CEIR blacklisting.

When blacklisted, displays a warning alert showing:

- The blacklist status, reason, and reporting party
- Total flagged registrations
- First detection details (time, tower, LAC/CID, RSSI) with a "Go to" button that seeks the playhead

---

#### [Legend.tsx](file:///c:/Users/r7685/OneDrive/Desktop/git/xyz/packages/web/src/components/Legend.tsx) — Map Legend

Static legend with colour swatches for: Actual position, Trilaterated estimate, Position error, Serving cell, Neighbour/idle cell. Always visible — identity is never conveyed by colour alone.

---

## Data Flow Summary

```mermaid
sequenceDiagram
    participant UI as App.tsx
    participant Sim as runSimulation()
    participant Track as Phone Mobility
    participant PL as Path Loss Model
    participant CDR as Network Core
    participant Solver as Trilateration

    UI->>Sim: ScenarioInputs
    Sim->>Track: Generate ground-truth track
    loop Each timestep
        Track-->>Sim: True position
        Sim->>PL: rssiFromDistance(truePos → tower)
        PL-->>Sim: Noisy RSSI readings
        Sim->>CDR: register(readings as CDR records)
        Sim->>CDR: measurementSet(read back logged data)
        CDR-->>Sim: Logged CDR records
        Sim->>PL: distanceFromRssi(RSSI → range estimate)
        PL-->>Sim: Estimated ranges
        Sim->>Solver: trilaterate(ranges)
        Solver-->>Sim: Fix {x, y, gdop, residual}
    end
    Sim-->>UI: SimulationResult
    UI->>UI: Render map, chart, tables, panels
```

> [!TIP]
> The key architectural constraint: the solver at step 7 is fed **only from data that passed through the CDR log at step 5**. It never sees true distances. This is what makes the simulation honest — it models the information asymmetry a real investigator faces.
