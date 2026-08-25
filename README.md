# CellSim — cell-tower trilateration & IMEI tracking simulator

An educational simulator for how a mobile network locates a handset from signal
strength, and how equipment-identity (IMEI) blacklisting works. It models the
**maths and the data flow** — path loss, least-squares trilateration, CDR/HLR
records, CEIR blacklisting — and renders the result as an animated map you can
push around with sliders.

> ### Scope and safety
>
> **Nothing here touches a radio, a network, or a real subscriber.** There is no
> RF hardware support, no SDR, no IMSI-catching, no network protocol
> implementation, and no code that could interact with real infrastructure. Every
> tower, identifier, signal level and record is synthetic and generated in memory
> from a seeded PRNG. The IMEIs are Luhn-valid so the check-digit logic can be
> demonstrated, but the numbers are made up.
>
> It is built to explain _why_ network-based positioning is only accurate to a few
> hundred metres — which is the useful lesson for anyone reasoning about location
> privacy or the evidentiary weight of cell-site data.

---

## Quick start

Requires **Node.js 20.19+ or 22.12+** (the Vite 8 toolchain) and npm 10+.

```bash
npm install
```

Run the simulation core's test suite — 43 tests, no browser needed:

```bash
npm test
```

Print the accuracy study (the noise/exponent/solver sweeps reproduced below):

```bash
npm run report
```

Start the visualiser at <http://localhost:5173>:

```bash
npm run dev
```

Production build, and serving that build locally:

```bash
npm run build
```

```bash
npm run preview
```

There is no configuration to do and nothing to set up — no API keys, no database,
no network egress. `npm install` pulls one runtime dependency (`mathjs`) plus the
React/Vite toolchain.

## Using the visualiser

The layout is a map on the left with the operator's-eye panels on the right.

- **Press Play.** The solid line is where the handset actually is; the dashed line
  is where trilateration _thinks_ it is. The red connector is the instantaneous
  error.
- **The thin circles are the point of the whole thing.** Each is the range one
  cell infers from its own RSSI. With noise at 0 dB they intersect at a single
  point. Push the noise up and they stop having a common intersection at all —
  the solver is then finding the least-bad compromise, and the red offset is what
  that costs.
- **Shadowing noise (σ)** is the main dial. 0 dB is the textbook case; 6–10 dB is
  what real urban measurements look like.
- **Report handset stolen** blacklists the IMEI, which makes every subsequent
  registration raise a CEIR alert. The alert survives a SIM swap, because CEIR is
  keyed on the equipment, not the subscriber.
- Presets in the Scenario panel jump to _Noise-free_, _Urban_, and _Dense urban_.

Everything is deterministic: the same seed gives the same run, so a scenario can
be described by its inputs alone.

## Results

Straight from `npm run report`. This is the headline finding — positioning error
against shadowing noise, at path-loss exponent n = 3.0:

| σ (dB) | implied range error |       CEP50 |    mean |      p95 |      max | solved |
| -----: | ------------------: | ----------: | ------: | -------: | -------: | -----: |
|      0 |                  0% |   **0.0 m** |   0.0 m |    0.0 m |    0.0 m |   100% |
|      2 |                 17% |     184.2 m | 212.2 m |  494.8 m |  692.6 m |   100% |
|      4 |                 36% |     349.3 m | 385.4 m |  779.1 m | 1015.4 m |   100% |
|      6 |                 58% | **509.8 m** | 553.3 m | 1122.3 m | 1902.1 m |   100% |
|      8 |                 85% |     615.7 m | 675.2 m | 1568.6 m | 2053.6 m |   100% |
|     10 |                115% |     692.8 m | 772.8 m | 1754.7 m | 2550.1 m |   100% |
|     12 |                151% | **760.8 m** | 877.2 m | 1908.7 m | 3089.1 m |   100% |

At 0 dB the recovery is exact — sub-millimetre, limited only by float precision —
which is the check that the geometry and the solver are right. Everything above
that is the noise, not the maths.

The implied range error is `10^(σ / 10n) − 1`: because distance is recovered
through `10^(loss / 10n)`, a _symmetric_ error in dB becomes a _multiplicative_
and asymmetric error in metres. 6 dB of shadowing is a ~58% range error, and
that is why ~500 m is a realistic urban answer rather than a pessimistic one.

Two less obvious results the report also covers:

- **A steeper path-loss exponent is not simply worse.** CEP50 _improves_ from
  660 m at n = 2.0 to 404 m at n = 4.0. A steeper exponent compresses a given dB
  error into a smaller range error, which more than offsets the weaker signal.
- **The solver's two refinements are worth about 40%.** Uniform-weighted with no
  refinement gives CEP50 881 m; inverse-square weighting plus the
  Levenberg-Marquardt pass gives 510 m on the identical readings.

## Architecture

Two workspaces, and the boundary between them is strict: **the core has no idea
the UI exists.**

```
packages/
  sim-core/          plain JavaScript, zero DOM, only dependency is mathjs
    src/
      random.js         seeded PRNG (mulberry32) + Box-Muller gaussian
      geometry.js       points, distance, percentile/mean/rms helpers
      towers.js         tower registry, seeded 8-cell layout, in-range queries
      pathloss.js       the RSSI model and its inverse
      phone.js          IMEI/IMSI generation, waypoint & random-walk mobility
      network.js        CDR log, HLR, CEIR check on attach, query API
      ceir.js           the equipment blacklist itself
      trilateration.js  linear least-squares seed + LM refinement, GDOP
      simulation.js     the scenario runner that wires all of the above together
      index.js          public surface
    index.d.ts        hand-written types the web app compiles against
    test/             43 tests across 10 suites
    scripts/accuracy-report.js

  web/               React 18 + TypeScript + Vite, SVG rendering
    src/
      hooks/          useSimulation, usePlayback, useTheme
      lib/            sim-metres -> pixel projection, formatters
      components/     MapView, ErrorChart, Controls, RssiPanel,
                      MetricsPanel, CeirPanel, CdrTable, Transport, Legend
      App.tsx         owns scenario inputs; holds no simulation logic
```

`App.tsx` recomputes nothing. It holds the scenario inputs, hands them to
`runSimulation()`, and renders whatever comes back — so every number on screen is
traceable to the core. Delete `packages/web` and the physics is untouched and
still fully tested.

### Where each component from the brief lives

| Component             | Where                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| Tower registry        | `towers.js` — `TowerRegistry`, `seedTowers()`: 8 cells in 5 km × 5 km, 41–46 dBm, 2.3–2.9 km radius |
| Phone simulator       | `phone.js` — `Phone`, waypoint and random-walk mobility, configurable speed                         |
| Path-loss / RSSI      | `pathloss.js` — `rssiFromDistance()`, `distanceFromRssi()`                                          |
| Network core          | `network.js` — CDR log, HLR, `query()` by IMEI/IMSI/tower/time/type                                 |
| Trilateration         | `trilateration.js` — `trilaterate()`, returns estimate + GDOP + residual                            |
| IMEI blacklist / CEIR | `ceir.js` + the attach-time check in `network.js`                                                   |
| Visualisation         | `packages/web`                                                                                      |

### The solver

Two stages, because one is not enough:

1. **Closed form.** Subtracting pairs of range equations cancels the quadratic
   terms and leaves a linear system, solved by least squares. Fast and
   non-iterative, but it minimises an algebraically convenient residual rather
   than the one that matters.
2. **Levenberg-Marquardt refinement** on the true nonlinear residuals
   `‖p − tᵢ‖ − rᵢ`, seeded from stage 1. Plain Gauss-Newton was tried first and
   diverged on near-degenerate geometry — LM's damping is what keeps a 3-reading
   fix under heavy noise on the map instead of thousands of kilometres away.

Readings are weighted by `1/r²`, because RSSI range error grows with distance:
a distant cell's range estimate deserves less say than a near one's.

`trilaterate()` also returns **GDOP** and the final **range residual**. Both are
computable without ground truth, so they are what a real network would use to
decide whether to trust its own fix. The report includes a table showing they do
track the true error.

## Modelling caveats

Read these before quoting any absolute number.

- **`referenceLossDb` is 0.** Absolute RSSI values are therefore optimistic — the
  simulator will happily report −34 dBm where a real handset would see −70 dBm or
  worse. The reference loss is a constant offset that **cancels exactly** in
  `distanceFromRssi()`, so ranges, geometry, and every noise-vs-accuracy
  relationship are unaffected. Set a realistic value (~32 dB at 1 m for 900 MHz)
  if you want the dBm column to look like a real drive test.
- **The solver is told the true path-loss exponent.** A real system must assume
  one, and being wrong costs accuracy — `test/simulation.test.js` has a case that
  quantifies the mismatch penalty.
- **Flat Cartesian plane, metres.** No terrain, no buildings, no multipath, no
  antenna patterns, no sectorisation — towers are isotropic points. Real urban
  positioning is worse than this model in ways the model cannot express.
- **Shadowing is independent per reading.** Real shadowing is spatially
  correlated, so consecutive fixes would be correlated too, and a real estimated
  track would be smoother but more systematically biased than the one drawn here.
- **The −110 dBm sensitivity floor rarely binds**, precisely because of the
  `referenceLossDb: 0` choice above.
- **CEIR alerts fire only on registration**, not on neighbour measurement
  reports, because the EIR lookup is part of the attach procedure and a
  measurement report carries no IMEI to check.

### Swapping in real coordinates

Positions are plain metres in a flat plane, which is what keeps the geometry
readable. To move to latitude/longitude, project once at the boundary rather than
touching the solver:

1. Pick a local origin and convert lat/long to a metre-based local tangent plane
   (ENU, or UTM within one zone).
2. Feed those metre coordinates to `TowerRegistry` and the solver unchanged —
   `trilaterate()` needs no modification, as it is already unit-agnostic.
3. Convert the returned estimate back to lat/long for display.

Over a 5 km × 5 km area the flat-plane approximation costs far less error than the
shadowing does. Solving directly in degrees is the thing to avoid: a degree of
longitude is not a degree of latitude, and the least-squares problem becomes
badly scaled.

## Not built (stretch goals)

Deliberately out of scope, noted for anyone extending it:

- **TDoA / multilateration** — timing-based positioning, using hyperbolic
  loci from arrival-time differences instead of RSSI range circles. Materially
  more accurate, and the natural next step; it would need a clock-error model to
  be honest.
- **Multiple simultaneous handsets** — the core is already keyed by IMEI
  throughout and `Phone` is a normal class, so this is mostly a UI problem.
- **Law-enforcement request flow** — a modelled disclosure pipeline over the
  existing CDR query API, with the batching latency that real cross-operator CEIR
  propagation has (hours to days, not the instant match modelled here).

## Testing

```bash
npm test
```

43 tests over 10 suites, using the built-in `node:test` runner — no test
framework dependency. They cover the noise-free exactness check, degenerate
geometry (collinear and clustered towers), the guarantee that refinement never
increases the objective it minimises, path-loss round-tripping, CDR indexing and
paging, HLR update semantics, IMEI Luhn validation, blacklist persistence across
a SIM swap, and that the solver is fed only from logged CDR data rather than from
ground truth.

## License

Educational sample code. No warranty.
