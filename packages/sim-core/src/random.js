/**
 * Deterministic pseudo-random number generation.
 *
 * The whole simulator is seeded so that a given config always produces the
 * identical run. That matters here for two reasons:
 *
 *  1. Tests can assert on concrete error figures.
 *  2. The UI can re-run the simulation when you drag the noise slider and the
 *     phone's *true* path stays pixel-identical, so the only thing that visibly
 *     changes is the estimation error. Track randomness and measurement noise
 *     are drawn from separate streams to guarantee this (see createRngPair).
 */

/**
 * mulberry32 — small, fast, decent-quality 32-bit PRNG.
 * @param {number} seed
 * @returns {() => number} generator of floats in [0, 1)
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Wraps a raw generator with the distributions the simulator needs.
 * @param {number} seed
 */
export function makeRng(seed) {
  const next = mulberry32(seed);
  let spare = null;

  return {
    /** Uniform float in [0, 1). */
    next,

    /** Uniform float in [min, max). */
    uniform(min, max) {
      return min + next() * (max - min);
    },

    /**
     * Normal deviate via Box–Muller (polar form), caching the second value.
     *
     * NOTE: always call this even when stdDev is 0 — see pathloss.js. Skipping
     * the draw would desynchronise the noise stream between runs and the
     * "clean vs noisy" comparison would no longer be apples-to-apples.
     */
    gaussian(mean = 0, stdDev = 1) {
      if (spare !== null) {
        const value = spare;
        spare = null;
        return mean + stdDev * value;
      }
      let u, v, s;
      do {
        u = next() * 2 - 1;
        v = next() * 2 - 1;
        s = u * u + v * v;
      } while (s >= 1 || s === 0);
      const mul = Math.sqrt((-2 * Math.log(s)) / s);
      spare = v * mul;
      return mean + stdDev * (u * mul);
    },
  };
}

/**
 * Two independent streams from one user-facing seed.
 *
 * `track` drives phone mobility; `noise` drives RSSI measurement noise. Because
 * they are separate, changing the noise level never perturbs the ground-truth
 * path — which is exactly what you want when comparing accuracy.
 *
 * @param {number} seed
 */
export function createRngPair(seed) {
  const base = seed >>> 0;
  return {
    track: makeRng(base),
    // Offset by the golden-ratio constant to decorrelate the two streams.
    noise: makeRng((base ^ 0x9e3779b9) >>> 0),
  };
}
