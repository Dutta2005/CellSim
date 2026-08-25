/**
 * Network core (CDR log + HLR) and CEIR blacklist tests.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CeirRegistry } from '../src/ceir.js';
import { NetworkCore, RecordType } from '../src/network.js';

const TOWER_A = {
  id: 'TWR-01', name: 'Alpha', x: 0, y: 0,
  txPowerDbm: 43, coverageRadiusM: 2500,
  mcc: 404, mnc: 45, lac: 21001, cellId: 45100,
};
const TOWER_B = {
  id: 'TWR-02', name: 'Bravo', x: 1000, y: 0,
  txPowerDbm: 43, coverageRadiusM: 2500,
  mcc: 404, mnc: 45, lac: 21001, cellId: 45101,
};

const IMEI = '352098001234560';
const IMSI = '404450012345678';

describe('NetworkCore — CDR log', () => {
  it('indexes records for query by IMEI, tower, time, and type', () => {
    const net = new NetworkCore();
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 0 });
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_B, rssiDbm: -80, timestamp: 0, type: RecordType.MEASUREMENT });
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -72, timestamp: 10 });

    assert.equal(net.query({ imei: IMEI }).length, 3);
    assert.equal(net.query({ towerId: 'TWR-01' }).length, 2);
    assert.equal(net.query({ towerId: 'TWR-02' }).length, 1);
    assert.equal(net.query({ type: RecordType.MEASUREMENT }).length, 1);
    assert.equal(net.query({ fromT: 5, toT: 15 }).length, 1);
    assert.equal(net.query({ imei: 'nonexistent' }).length, 0);
  });

  it('supports limit and offset for paging', () => {
    const net = new NetworkCore();
    for (let t = 0; t < 10; t++) {
      net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: t });
    }
    assert.equal(net.query({ imei: IMEI, limit: 3 }).length, 3);
    assert.equal(net.query({ imei: IMEI, offset: 8 }).length, 2);
  });

  it('measurementSet returns all readings at one instant', () => {
    const net = new NetworkCore();
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 30 });
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_B, rssiDbm: -75, timestamp: 30, type: RecordType.MEASUREMENT });
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -71, timestamp: 40 });

    const set = net.measurementSet(IMEI, 30);
    assert.equal(set.length, 2);
    assert.ok(set.every((r) => r.timestamp === 30));
  });

  it('updates the HLR only on serving-cell registration', () => {
    const net = new NetworkCore();
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 0 });
    let hlr = net.hlrLookup(IMSI);
    assert.equal(hlr.lastTowerId, 'TWR-01');
    assert.equal(hlr.lastCellId, 45100);

    // A neighbour MEASUREMENT must not move the registered location.
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_B, rssiDbm: -85, timestamp: 5, type: RecordType.MEASUREMENT });
    hlr = net.hlrLookup(IMSI);
    assert.equal(hlr.lastTowerId, 'TWR-01', 'measurement should not update HLR');

    // A later registration should.
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_B, rssiDbm: -68, timestamp: 10 });
    hlr = net.hlrLookup(IMSI);
    assert.equal(hlr.lastTowerId, 'TWR-02');
  });

  it('tracks multiple IMSIs for one IMEI (SIM swap)', () => {
    const net = new NetworkCore();
    const imsi2 = '404450099999999';
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 0 });
    net.register({ imei: IMEI, imsi: imsi2, tower: TOWER_A, rssiDbm: -70, timestamp: 100 });

    const imsis = net.imsisForImei(IMEI);
    assert.equal(imsis.length, 2);
    assert.ok(imsis.includes(IMSI) && imsis.includes(imsi2));
  });

  it('emits registration events to subscribers', () => {
    const net = new NetworkCore();
    const seen = [];
    const unsub = net.onRegistration((r) => seen.push(r.towerId));
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 0 });
    unsub();
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_B, rssiDbm: -70, timestamp: 1 });
    assert.deepEqual(seen, ['TWR-01']); // unsubscribed before the second
  });
});

describe('CEIR blacklist', () => {
  it('flags a blacklisted IMEI on attach and leaves clean IMEIs alone', () => {
    const ceir = new CeirRegistry();
    const net = new NetworkCore({ ceir });

    const flagged = [];
    net.onFlagged((e) => flagged.push(e));

    // Clean device: no flag.
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 0 });
    assert.equal(flagged.length, 0);
    assert.equal(net.query({ imei: IMEI })[0].flagged, false);

    // Blacklist it, then it attaches again.
    ceir.blacklist(IMEI, { reason: 'REPORTED_STOLEN', reportedBy: 'CEIR-IN', atT: 5 });
    const record = net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -68, timestamp: 10 });

    assert.equal(record.flagged, true);
    assert.equal(flagged.length, 1);
    assert.equal(flagged[0].imei, IMEI);
    assert.equal(flagged[0].reason, 'REPORTED_STOLEN');
    assert.equal(flagged[0].reportedBy, 'CEIR-IN');
    assert.match(flagged[0].alert, /CEIR/);
  });

  it('flags across a SIM swap — IMEI persists, IMSI does not', () => {
    const ceir = new CeirRegistry();
    const net = new NetworkCore({ ceir });
    ceir.blacklist(IMEI);

    const otherImsi = '404450088888888';
    const rec = net.register({ imei: IMEI, imsi: otherImsi, tower: TOWER_A, rssiDbm: -70, timestamp: 0 });
    assert.equal(rec.flagged, true, 'new SIM should not evade an IMEI blacklist');
  });

  it('stops flagging after unblacklisting', () => {
    const ceir = new CeirRegistry();
    const net = new NetworkCore({ ceir });
    ceir.blacklist(IMEI);
    assert.equal(net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 0 }).flagged, true);

    ceir.unblacklist(IMEI);
    assert.equal(net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 1 }).flagged, false);
  });

  it('collects flagged events into a queryable list', () => {
    const ceir = new CeirRegistry();
    const net = new NetworkCore({ ceir });
    ceir.blacklist(IMEI);
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_A, rssiDbm: -70, timestamp: 0 });
    net.register({ imei: IMEI, imsi: IMSI, tower: TOWER_B, rssiDbm: -70, timestamp: 10 });

    assert.equal(net.flaggedEvents.length, 2);
    assert.equal(net.query({ flaggedOnly: true }).length, 2);
  });

  it('raises no alert on a neighbour measurement — the EIR check is part of attach', () => {
    const ceir = new CeirRegistry();
    const net = new NetworkCore({ ceir });
    ceir.blacklist(IMEI);

    const measurement = net.register({
      imei: IMEI,
      imsi: IMSI,
      tower: TOWER_B,
      rssiDbm: -95,
      timestamp: 0,
      type: RecordType.MEASUREMENT,
    });

    // A measurement report carries no IMEI, so it cannot produce a CEIR match.
    // Counting them would inflate the alert total by the neighbour-list size.
    assert.equal(measurement.flagged, false);
    assert.equal(net.flaggedEvents.length, 0);

    const registration = net.register({
      imei: IMEI,
      imsi: IMSI,
      tower: TOWER_A,
      rssiDbm: -70,
      timestamp: 1,
    });
    assert.equal(registration.flagged, true);
    assert.equal(net.flaggedEvents.length, 1);
    assert.equal(net.query({ flaggedOnly: true }).length, 1);
  });
});
