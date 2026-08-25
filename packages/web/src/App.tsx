/**
 * CellSim — application shell.
 *
 * Architecture note: this layer owns *no* simulation logic. It holds scenario
 * inputs and a playback index, hands the inputs to `@cellsim/sim-core`, and
 * renders whatever comes back. Every number on screen is read from the
 * SimulationResult; nothing is recomputed here. That is the separation the
 * brief asks for — the core is headless and fully testable on its own, and this
 * package could be deleted without touching the physics.
 *
 * The scenario inputs are passed through `useDeferredValue` before reaching the
 * core, so dragging a slider stays responsive: the thumb and its readout track
 * the pointer at full rate while the (cheap, but not free) re-solve happens at
 * lower priority.
 */

import { useCallback, useDeferredValue, useState } from 'react';
import { CdrTable } from './components/CdrTable';
import { CeirPanel } from './components/CeirPanel';
import { Controls, DEFAULT_DISPLAY } from './components/Controls';
import type { DisplayOptions } from './components/Controls';
import { ErrorChart } from './components/ErrorChart';
import { Legend } from './components/Legend';
import { MapView } from './components/MapView';
import { MetricsPanel } from './components/MetricsPanel';
import { RssiPanel } from './components/RssiPanel';
import { Transport } from './components/Transport';
import { usePlayback } from './hooks/usePlayback';
import { DEFAULT_INPUTS, useSimulation } from './hooks/useSimulation';
import type { ScenarioInputs } from './hooks/useSimulation';
import { THEME_LABEL, useTheme } from './hooks/useTheme';

export function App() {
  const [inputs, setInputs] = useState<ScenarioInputs>(DEFAULT_INPUTS);
  const [display, setDisplay] = useState<DisplayOptions>(DEFAULT_DISPLAY);
  const { theme, cycle } = useTheme();

  // Keep the controls at pointer rate; let the re-solve trail at lower priority.
  const deferredInputs = useDeferredValue(inputs);
  const result = useSimulation(deferredInputs);
  const playback = usePlayback(result.timesteps.length);

  const patchInputs = useCallback(
    (patch: Partial<ScenarioInputs>) => setInputs((prev) => ({ ...prev, ...patch })),
    []
  );
  const patchDisplay = useCallback(
    (patch: Partial<DisplayOptions>) => setDisplay((prev) => ({ ...prev, ...patch })),
    []
  );

  const currentT = result.timesteps[playback.index]?.t ?? 0;
  const totalT = result.timesteps[result.timesteps.length - 1]?.t ?? 0;
  const stale = deferredInputs !== inputs;

  return (
    <div className="app">
      <header className="app-header">
        <h1>CellSim</h1>
        <p className="subtitle">
          Cell-tower trilateration &amp; IMEI tracking — a maths and data-flow model
        </p>
        <span className="sim-badge" title="Nothing here touches a radio or a real network.">
          Simulated · offline · no radio
        </span>
        <button type="button" onClick={cycle} style={{ marginLeft: 8 }}>
          {THEME_LABEL[theme]}
        </button>
      </header>

      <div className="layout" style={stale ? { opacity: 0.72, transition: 'opacity 120ms' } : undefined}>
        <div className="column">
          <section className="panel map-panel" aria-labelledby="map-heading">
            <h2 className="panel-title" id="map-heading">
              Service area · actual vs trilaterated track
            </h2>
            <p className="panel-note">
              Thin circles are the range each cell <em>infers</em> from its RSSI. Noise-free they
              meet at a point; with shadowing they do not, and the red offset is what that costs.
            </p>
            <figure className="map-figure">
              <MapView
                result={result}
                index={playback.index}
                showRangeCircles={display.showRangeCircles}
                showCoverage={display.showCoverage}
                showLinks={display.showLinks}
              />
              <figcaption className="map-footer">
                <Legend />
              </figcaption>
            </figure>
          </section>

          <Transport
            playback={playback}
            stepCount={result.timesteps.length}
            currentT={currentT}
            totalT={totalT}
          />

          <ErrorChart result={result} index={playback.index} onSeek={playback.seek} />

          <CdrTable result={result} index={playback.index} onSeek={playback.seek} />
        </div>

        <div className="column">
          <Controls
            inputs={inputs}
            onChange={patchInputs}
            display={display}
            onDisplayChange={patchDisplay}
          />
          <RssiPanel result={result} index={playback.index} />
          <MetricsPanel result={result} index={playback.index} />
          <CeirPanel
            result={result}
            blacklisted={inputs.blacklisted}
            onToggleBlacklist={(blacklisted) => patchInputs({ blacklisted })}
            onSeek={playback.seek}
          />
        </div>
      </div>

      <footer className="app-footer">
        Educational simulation. All towers, identifiers, signal levels and records are synthetic
        and generated in memory — no radio hardware, network, or real subscriber data is involved.
      </footer>
    </div>
  );
}
