/**
 * Playback transport: play/pause, restart, a scrubber over the whole run, and
 * the speed selector the brief asks for.
 *
 * The scrubber is the ground truth for "where are we"; the map, RSSI readout,
 * metrics, chart cursor and table highlight all read the same index, so the
 * whole app moves as one when it is dragged.
 */

import type { Playback } from '../hooks/usePlayback';
import { SPEED_OPTIONS } from '../hooks/usePlayback';
import * as fmt from '../lib/format';

export interface TransportProps {
  playback: Playback;
  stepCount: number;
  currentT: number;
  totalT: number;
}

export function Transport({ playback, stepCount, currentT, totalT }: TransportProps) {
  const lastStep = Math.max(0, stepCount - 1);

  return (
    <section className="panel" aria-label="Playback">
      <div className="button-row" style={{ marginBottom: 12 }}>
        <button type="button" className="primary" onClick={playback.toggle} style={{ minWidth: 88 }}>
          {playback.playing ? '❚❚ Pause' : playback.atEnd ? '↻ Replay' : '▶ Play'}
        </button>
        <button type="button" onClick={playback.restart}>
          ↺ Restart
        </button>

        <span className="button-row" role="group" aria-label="Playback speed" style={{ gap: 4 }}>
          {SPEED_OPTIONS.map((speed) => (
            <button
              key={speed}
              type="button"
              className={playback.speed === speed ? 'primary' : ''}
              aria-pressed={playback.speed === speed}
              onClick={() => playback.setSpeed(speed)}
              style={{ minWidth: 44 }}
            >
              {speed}×
            </button>
          ))}
        </span>
      </div>

      <div className="scrubber">
        <input
          type="range"
          min={0}
          max={lastStep}
          step={1}
          value={playback.index}
          aria-label="Timeline position"
          onChange={(e) => playback.seek(Number(e.target.value))}
        />
        <span className="clock">
          {fmt.clock(currentT)} / {fmt.clock(totalT)}
        </span>
      </div>
    </section>
  );
}
