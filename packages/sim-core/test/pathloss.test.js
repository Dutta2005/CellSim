/**
 * Path-loss model and identifier (IMEI/IMSI) tests.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { makeRng } from '../src/random.js';
import { distanceFromRssi, rangeErrorFactor, rssiFromDistance } from '../src/pathloss.js';
import { isValidImei, makeImei, makeImsi } from '../src/phone.js';

describe('path-loss model', () => {
  const config = { pathLossExponent: 3.0, noiseStdDevDb: 0, referenceLossDb: 0 };

  it('is a round-trip inverse without noise', () => {
    for (const d of [10, 100, 500, 1500, 3000]) {
      const rssi = rssiFromDistance({ distanceM: d, txPowerDbm: 43, config });
      const back = distanceFromRssi({ rssiDbm: rssi, txPowerDbm: 43, config });
      assert.ok(Math.abs(back - d) < 1e-6, `round-trip at ${d} m gave ${back}`);
    }
  });

  it('RSSI falls monotonically with distance', () => {
    let prev = Infinity;
    for (const d of [10, 50, 200, 800, 2000]) {
      const rssi = rssiFromDistance({ distanceM: d, txPowerDbm: 43, config });
      assert.ok(rssi < prev, `RSSI should decrease with distance`);
      prev = rssi;
    }
  });

  it('adds noise with roughly the requested standard deviation', () => {
    const rng = makeRng(11);
    const noisyConfig = { ...config, noiseStdDevDb: 6 };
    const samples = [];
    for (let i = 0; i < 5000; i++) {
      samples.push(rssiFromDistance({ distanceM: 1000, txPowerDbm: 43, config: noisyConfig, rng }));
    }
    const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
    const sd = Math.sqrt(samples.reduce((s, v) => s + (v - mean) ** 2, 0) / samples.length);
    // Empirical SD should land near 6 dB.
    assert.ok(Math.abs(sd - 6) < 0.5, `empirical SD ${sd.toFixed(2)} dB off target`);
  });

  it('higher exponent means faster signal decay', () => {
    const near = 100, far = 1000;
    const drop = (n) =>
      rssiFromDistance({ distanceM: near, txPowerDbm: 43, config: { ...config, pathLossExponent: n } }) -
      rssiFromDistance({ distanceM: far, txPowerDbm: 43, config: { ...config, pathLossExponent: n } });
    assert.ok(drop(4.0) > drop(2.0), 'higher n should drop more over the same span');
  });

  it('rangeErrorFactor grows with noise and shrinks with exponent', () => {
    assert.ok(rangeErrorFactor({ pathLossExponent: 3, noiseStdDevDb: 6 }) > 1);
    assert.ok(
      rangeErrorFactor({ pathLossExponent: 3, noiseStdDevDb: 10 }) >
        rangeErrorFactor({ pathLossExponent: 3, noiseStdDevDb: 6 })
    );
    // A steeper curve makes a given dB error map to a smaller range error.
    assert.ok(
      rangeErrorFactor({ pathLossExponent: 4, noiseStdDevDb: 6 }) <
        rangeErrorFactor({ pathLossExponent: 2, noiseStdDevDb: 6 })
    );
  });
});

describe('identifiers', () => {
  it('generates Luhn-valid IMEIs', () => {
    const imei = makeImei('35209800', '123456');
    assert.equal(imei.length, 15);
    assert.ok(isValidImei(imei));
  });

  it('rejects IMEIs that fail the Luhn check', () => {
    const imei = makeImei('35209800', '123456');
    // Corrupt the check digit.
    const bad = imei.slice(0, 14) + String((Number(imei[14]) + 1) % 10);
    assert.equal(isValidImei(bad), false);
  });

  it('rejects malformed IMEIs', () => {
    assert.equal(isValidImei('123'), false);
    assert.equal(isValidImei('35209800123456X'), false);
    assert.equal(isValidImei(''), false);
  });

  it('builds 15-digit IMSIs with MCC/MNC prefix', () => {
    const imsi = makeImsi(404, 45, '0012345678');
    assert.equal(imsi.length, 15);
    assert.ok(imsi.startsWith('40445'));
  });
});
