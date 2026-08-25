/**
 * Log-distance path-loss model and its inverse.
 *
 * The forward model is the one specified for this simulator:
 *
 *     RSSI = TxPower - 10 * n * log10(d) + N(0, sigma)
 *
 * and the inverse, used to turn a measured RSSI back into a range estimate:
 *
 *     d = 10 ^ ((TxPower - RSSI) / (10 * n))
 *
 * ---------------------------------------------------------------------------
 * A note on absolute dBm values (important, and easy to get wrong)
 * ---------------------------------------------------------------------------
 * This formula omits the reference path loss at d0 = 1 m, so it implicitly
 * assumes 0 dB of loss over the first metre. Real link budgets include it:
 *
 *     RSSI = TxPower - PL(d0) - 10 * n * log10(d / d0) + N(0, sigma)
 *
 * with PL(d0) ~ 40 dB at ~1 GHz. The consequence is that the *absolute* dBm
 * numbers this simulator reports are optimistic by roughly that constant — you
 * will see -60 dBm at 1.5 km where a real network would read nearer -100 dBm.
 *
 * What it does NOT affect is anything this simulator is actually for. The
 * constant cancels in the inverse, so range estimates, trilateration geometry,
 * and the noise-vs-accuracy relationship are all unchanged. `referenceLossDb`
 * is exposed below (default 0) if you want realistic absolute readings.
 *
 * Also absent, deliberately, so the model stays legible: correlated shadow
 * fading, fast/multipath fading, antenna patterns and sectorisation, and
 * terrain. Real RSSI-based location is worse than what you will see here.
 */

/** @typedef {import('../index.js').PathLossConfig} PathLossConfig */

/** Defaults chosen to resemble a macro-cell deployment in a suburban area. */
export const DEFAULT_PATH_LOSS = {
  /** Path-loss exponent. 2 = free space, 2.7-3.5 = urban/suburban, 4+ = dense/indoor. */
  pathLossExponent: 3.0,
  /** Shadowing std-dev in dB. 0 = perfect signal; 4-8 dB is realistic outdoors. */
  noiseStdDevDb: 6,
  /** Reference loss at 1 m. 0 keeps the simplified formula above; ~40 is realistic. */
  referenceLossDb: 0,
  /** Receiver sensitivity floor — readings weaker than this are not reported. */
  sensitivityDbm: -110,
  /** Guard against log10(0) as the phone passes directly under a mast. */
  minDistanceM: 1,
};

/**
 * Forward model: distance -> RSSI.
 *
 * @param {object} args
 * @param {number} args.distanceM true distance to the tower
 * @param {number} args.txPowerDbm tower transmit power
 * @param {PathLossConfig} args.config
 * @param {{gaussian:(m:number,s:number)=>number}} [args.rng] omit for a noise-free reading
 * @returns {number} RSSI in dBm
 */
export function rssiFromDistance({ distanceM, txPowerDbm, config, rng }) {
  const { pathLossExponent, noiseStdDevDb, referenceLossDb, minDistanceM } = {
    ...DEFAULT_PATH_LOSS,
    ...config,
  };

  const d = Math.max(distanceM, minDistanceM);
  const deterministic =
    txPowerDbm - referenceLossDb - 10 * pathLossExponent * Math.log10(d);

  // Always draw, even at sigma = 0, to keep the RNG stream aligned across runs
  // with different noise levels. See random.js:createRngPair.
  const noise = rng ? rng.gaussian(0, noiseStdDevDb) : 0;

  return deterministic + noise;
}

/**
 * Inverse model: RSSI -> distance estimate.
 *
 * This is what makes RSSI trilateration fundamentally shaky. The relationship
 * is exponential, so a *fixed* dB error becomes a *multiplicative* range error:
 * at n = 3, one sigma of 6 dB is a factor of 10^(6/30) = 1.58x, i.e. -37%/+58%.
 * The absolute error therefore grows with distance, which is why the solver
 * weights near towers more heavily (see trilateration.js).
 *
 * @param {object} args
 * @param {number} args.rssiDbm
 * @param {number} args.txPowerDbm
 * @param {PathLossConfig} args.config
 * @returns {number} estimated distance in metres
 */
export function distanceFromRssi({ rssiDbm, txPowerDbm, config }) {
  const { pathLossExponent, referenceLossDb } = { ...DEFAULT_PATH_LOSS, ...config };
  const lossDb = txPowerDbm - referenceLossDb - rssiDbm;
  return 10 ** (lossDb / (10 * pathLossExponent));
}

/**
 * 1-sigma multiplicative range-error factor implied by the noise level.
 * Handy for annotating the UI: "at these settings, ranges are +/-58%".
 * @param {PathLossConfig} config
 */
export function rangeErrorFactor(config) {
  const { pathLossExponent, noiseStdDevDb } = { ...DEFAULT_PATH_LOSS, ...config };
  return 10 ** (noiseStdDevDb / (10 * pathLossExponent));
}
