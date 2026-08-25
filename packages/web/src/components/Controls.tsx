/**
 * Scenario controls.
 *
 * Every knob here re-runs the whole simulation from the seed, so the run stays
 * reproducible: the same settings always give the same track, the same noise
 * draws, and the same fixes. The noise and path-loss sliders are the two the
 * exercise is really about — the rest exist so their effect can be isolated.
 */

import type { ScenarioInputs } from '../hooks/useSimulation';
import { DEFAULT_INPUTS } from '../hooks/useSimulation';

export interface DisplayOptions {
  showRangeCircles: boolean;
  showCoverage: boolean;
  showLinks: boolean;
}

export const DEFAULT_DISPLAY: DisplayOptions = {
  showRangeCircles: true,
  showCoverage: false,
  showLinks: true,
};

interface PresetSpec {
  label: string;
  title: string;
  patch: Partial<ScenarioInputs>;
}

const PRESETS: PresetSpec[] = [
  {
    label: 'Noise-free',
    title: 'The textbook case: circles meet at a point and the fix is exact.',
    patch: { noiseStdDevDb: 0, pathLossExponent: 3.0 },
  },
  {
    label: 'Urban',
    title: 'Typical urban shadowing — the realistic default.',
    patch: { noiseStdDevDb: 6, pathLossExponent: 3.0 },
  },
  {
    label: 'Dense urban',
    title: 'Heavy shadowing and steep path loss; watch the error balloon.',
    patch: { noiseStdDevDb: 10, pathLossExponent: 3.8 },
  },
];

export interface ControlsProps {
  inputs: ScenarioInputs;
  onChange(patch: Partial<ScenarioInputs>): void;
  display: DisplayOptions;
  onDisplayChange(patch: Partial<DisplayOptions>): void;
}

export function Controls({ inputs, onChange, display, onDisplayChange }: ControlsProps) {
  return (
    <section className="panel" aria-labelledby="controls-heading">
      <h2 className="panel-title" id="controls-heading">
        Scenario
      </h2>
      <p className="panel-note">
        Each change re-solves the run from the seed, so results are reproducible.
      </p>

      <div className="button-row" style={{ marginBottom: 14 }}>
        {PRESETS.map((preset) => (
          <button key={preset.label} type="button" title={preset.title} onClick={() => onChange(preset.patch)}>
            {preset.label}
          </button>
        ))}
      </div>

      <div className="control-grid">
        <Slider
          id="noise"
          label="Shadowing noise"
          value={inputs.noiseStdDevDb}
          min={0}
          max={12}
          step={0.5}
          format={(v) => `${v.toFixed(1)} dB σ`}
          hint="Log-normal fading added to every RSSI. 0 dB is the exact case."
          onChange={(noiseStdDevDb) => onChange({ noiseStdDevDb })}
        />

        <Slider
          id="exponent"
          label="Path-loss exponent"
          value={inputs.pathLossExponent}
          min={2}
          max={4.5}
          step={0.1}
          format={(v) => `n = ${v.toFixed(1)}`}
          hint="2 free space · ~3 urban · 4+ dense. Higher n shrinks range error."
          onChange={(pathLossExponent) => onChange({ pathLossExponent })}
        />

        <Slider
          id="speed"
          label="Handset speed"
          value={inputs.speedMps}
          min={2}
          max={30}
          step={1}
          format={(v) => `${v} m/s · ${Math.round(v * 3.6)} km/h`}
          hint="Only affects the random-walk track; the waypoint route is fixed."
          onChange={(speedMps) => onChange({ speedMps })}
        />

        <Slider
          id="neighbours"
          label="Max neighbour cells"
          value={inputs.maxNeighbours}
          min={3}
          max={8}
          step={1}
          format={(v) => `${v} cells`}
          hint="A real GSM handset reports 6. Three is the bare minimum to solve."
          onChange={(maxNeighbours) => onChange({ maxNeighbours })}
        />

        <div className="control">
          <div className="control-head">
            <label className="control-label" htmlFor="mobility">
              Mobility model
            </label>
          </div>
          <select
            id="mobility"
            value={inputs.mobility}
            onChange={(e) => onChange({ mobility: e.target.value as ScenarioInputs['mobility'] })}
          >
            <option value="waypoint">Waypoint route</option>
            <option value="random-walk">Random walk</option>
          </select>
          <span className="control-hint">
            {inputs.mobility === 'waypoint'
              ? 'A fixed cross-town route, identical every run.'
              : 'Correlated walk that reflects off the service-area edges.'}
          </span>
        </div>

        <div className="control">
          <div className="control-head">
            <label className="control-label" htmlFor="weighting">
              Solver weighting
            </label>
          </div>
          <select
            id="weighting"
            value={inputs.weighting}
            onChange={(e) =>
              onChange({ weighting: e.target.value as ScenarioInputs['weighting'] })
            }
          >
            <option value="inverse-square">Inverse square (1/r²)</option>
            <option value="inverse">Inverse (1/r)</option>
            <option value="uniform">Uniform</option>
          </select>
          <span className="control-hint">
            Range error grows with distance, so near cells deserve more trust.
          </span>
        </div>

        <div className="control">
          <div className="control-head">
            <label className="control-label" htmlFor="seed">
              Random seed
            </label>
            <span className="control-value">{inputs.seed}</span>
          </div>
          <div className="button-row">
            <input
              id="seed"
              type="range"
              min={1}
              max={200}
              step={1}
              value={inputs.seed}
              onChange={(e) => onChange({ seed: Number(e.target.value) })}
            />
          </div>
          <span className="control-hint">
            Redraws the noise and the walk; the towers stay put.
          </span>
        </div>

        <div className="control">
          <div className="control-head">
            <span className="control-label">Solver &amp; overlays</span>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={inputs.refine}
              onChange={(e) => onChange({ refine: e.target.checked })}
            />
            Levenberg-Marquardt refinement
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={display.showRangeCircles}
              onChange={(e) => onDisplayChange({ showRangeCircles: e.target.checked })}
            />
            RSSI range circles
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={display.showLinks}
              onChange={(e) => onDisplayChange({ showLinks: e.target.checked })}
            />
            Handset-to-cell links
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={display.showCoverage}
              onChange={(e) => onDisplayChange({ showCoverage: e.target.checked })}
            />
            Nominal coverage radii
          </label>
        </div>
      </div>

      <div className="button-row" style={{ marginTop: 14 }}>
        <button type="button" onClick={() => onChange(DEFAULT_INPUTS)}>
          Reset scenario
        </button>
      </div>
    </section>
  );
}

interface SliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  hint: string;
  format(value: number): string;
  onChange(value: number): void;
}

function Slider({ id, label, value, min, max, step, hint, format, onChange }: SliderProps) {
  return (
    <div className="control">
      <div className="control-head">
        <label className="control-label" htmlFor={id}>
          {label}
        </label>
        <span className="control-value">{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="control-hint">{hint}</span>
    </div>
  );
}
