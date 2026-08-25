/**
 * Playback clock over a precomputed timestep array.
 *
 * The scenario is already fully solved before playback starts, so this hook
 * only advances an index — it never drives the simulation. Position is tracked
 * as a float in a ref and only committed to state when the integer step
 * changes, so a 60 Hz animation frame does not force a 60 Hz React render.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** Timesteps advanced per wall-clock second at 1x. */
const STEPS_PER_SECOND = 6;

export const SPEED_OPTIONS = [0.5, 1, 2, 4] as const;

export interface Playback {
  index: number;
  playing: boolean;
  speed: number;
  setSpeed(speed: number): void;
  /** Seek to a step, pausing playback (used by the scrubber and table rows). */
  seek(index: number): void;
  toggle(): void;
  restart(): void;
  atEnd: boolean;
}

export function usePlayback(stepCount: number): Playback {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  const position = useRef(0);
  const lastFrame = useRef<number | null>(null);

  const lastStep = Math.max(0, stepCount - 1);

  const seek = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(lastStep, Math.round(next)));
      position.current = clamped;
      setIndex(clamped);
      setPlaying(false);
    },
    [lastStep]
  );

  const restart = useCallback(() => {
    position.current = 0;
    setIndex(0);
    setPlaying(true);
  }, []);

  const toggle = useCallback(() => {
    setPlaying((wasPlaying) => {
      if (wasPlaying) return false;
      // Pressing play at the end replays from the top rather than doing nothing.
      if (position.current >= lastStep) {
        position.current = 0;
        setIndex(0);
      }
      return true;
    });
  }, [lastStep]);

  // Re-clamp when a scenario change shortens the run.
  useEffect(() => {
    if (position.current > lastStep) {
      position.current = lastStep;
      setIndex(lastStep);
    }
  }, [lastStep]);

  useEffect(() => {
    if (!playing || lastStep === 0) return;

    let frame = 0;
    lastFrame.current = null;

    const tick = (timestamp: number) => {
      if (lastFrame.current === null) lastFrame.current = timestamp;
      const elapsedS = (timestamp - lastFrame.current) / 1000;
      lastFrame.current = timestamp;

      position.current += elapsedS * STEPS_PER_SECOND * speed;

      if (position.current >= lastStep) {
        position.current = lastStep;
        setIndex(lastStep);
        setPlaying(false);
        return;
      }

      const step = Math.floor(position.current);
      setIndex((prev) => (prev === step ? prev : step));
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      lastFrame.current = null;
    };
  }, [playing, speed, lastStep]);

  return {
    index: Math.min(index, lastStep),
    playing,
    speed,
    setSpeed,
    seek,
    toggle,
    restart,
    atEnd: index >= lastStep,
  };
}
