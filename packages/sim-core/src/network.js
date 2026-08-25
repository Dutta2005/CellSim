/**
 * Simulated network core: the CDR log plus a toy HLR/VLR.
 *
 * WHAT A CDR ACTUALLY IS
 * A Call Detail Record is the operator's billing/audit record of a subscriber
 * event. The location-relevant fields are the ones modelled here: which
 * subscriber (IMSI), which handset (IMEI), which cell served them (Cell ID +
 * LAC), when, and — in the network's own measurement reports — at what signal
 * strength. In a real forensic request this log is the primary evidence, and its
 * spatial resolution is the *cell*, not a coordinate.
 *
 * TWO RECORD TYPES, mirroring what a real network keeps:
 *   REGISTRATION — the serving cell the handset attached to. Note that a
 *                  handset picks the *strongest* cell, not the nearest; with
 *                  varied TxPower across sites those differ, and the simulator
 *                  reproduces that.
 *   MEASUREMENT  — neighbour-cell readings the handset reports back (GSM
 *                  handsets report up to 6). These are what make trilateration
 *                  possible at all: one serving cell alone gives you a cell
 *                  polygon, not a fix.
 */

import { Emitter } from './emitter.js';

/** @typedef {import('../index.js').CdrRecord} CdrRecord */

export const RecordType = /** @type {const} */ ({
  REGISTRATION: 'REGISTRATION',
  MEASUREMENT: 'MEASUREMENT',
});

export class NetworkCore {
  /**
   * @param {object} [args]
   * @param {import('./ceir.js').CeirRegistry} [args.ceir] blacklist checked on every attach
   */
  constructor({ ceir } = {}) {
    /** @type {CdrRecord[]} append-only log, ascending in timestamp */
    this.records = [];
    /** @type {Map<string, CdrRecord[]>} */
    this.byImei = new Map();
    /** @type {Map<string, CdrRecord[]>} */
    this.byTower = new Map();
    /** @type {Map<string, import('../index.js').HlrEntry>} */
    this.hlr = new Map();
    /** @type {import('../index.js').FlaggedEvent[]} */
    this.flaggedEvents = [];

    this.ceir = ceir ?? null;
    this.events = new Emitter();
    this.seq = 0;
  }

  /**
   * Log one subscriber event.
   *
   * @param {object} args
   * @param {string} args.imei
   * @param {string} args.imsi
   * @param {import('../index.js').Tower} args.tower
   * @param {number} args.rssiDbm
   * @param {number} args.timestamp seconds since scenario start
   * @param {'REGISTRATION'|'MEASUREMENT'} [args.type]
   * @returns {CdrRecord}
   */
  register({ imei, imsi, tower, rssiDbm, timestamp, type = RecordType.REGISTRATION }) {
    const blacklistEntry = this.ceir?.entry(imei) ?? null;

    // The EIR lookup is part of the *attach* procedure: the IMEI is requested
    // and checked when the handset registers or performs a location update. A
    // neighbour measurement report carries no IMEI at all — it is a radio
    // measurement on the serving link — so it cannot raise a CEIR match. Only
    // registrations do, which is also why `flagged` here means "this record
    // raised an alert" rather than "this equipment is blacklisted". To pull
    // every record for a stolen handset instead, query by IMEI.
    const raisesAlert = Boolean(blacklistEntry) && type === RecordType.REGISTRATION;

    /** @type {CdrRecord} */
    const record = {
      seq: this.seq++,
      timestamp,
      imei,
      imsi,
      towerId: tower.id,
      towerName: tower.name,
      cellId: tower.cellId,
      lac: tower.lac,
      mcc: tower.mcc,
      mnc: tower.mnc,
      rssiDbm,
      type,
      flagged: raisesAlert,
    };

    this.records.push(record);

    if (!this.byImei.has(imei)) this.byImei.set(imei, []);
    this.byImei.get(imei).push(record);

    if (!this.byTower.has(tower.id)) this.byTower.set(tower.id, []);
    this.byTower.get(tower.id).push(record);

    // Only a serving-cell attach updates the location register. Neighbour
    // measurements do not — the network does not consider you "in" a cell you
    // merely overheard.
    if (type === RecordType.REGISTRATION) {
      this.hlr.set(imsi, {
        imsi,
        imei,
        // A real HLR/VLR tracks the Location *Area*, which is coarser than the
        // cell — often several km across. The cell is known transiently while
        // the handset is active.
        lac: tower.lac,
        lastCellId: tower.cellId,
        lastTowerId: tower.id,
        lastSeenT: timestamp,
        blacklisted: Boolean(blacklistEntry),
      });
    }

    this.events.emit('registration', record);

    if (raisesAlert) {
      /** @type {import('../index.js').FlaggedEvent} */
      const event = {
        seq: record.seq,
        timestamp,
        imei,
        imsi,
        towerId: tower.id,
        towerName: tower.name,
        cellId: tower.cellId,
        lac: tower.lac,
        rssiDbm,
        reason: blacklistEntry.reason,
        reportedBy: blacklistEntry.reportedBy,
        // In reality CEIR propagation across operators is batched and takes
        // hours to days; the "law enforcement request flow" stretch goal is
        // where that latency would be modelled.
        alert: 'CEIR_MATCH_DEVICE_SEEN',
      };
      this.flaggedEvents.push(event);
      this.events.emit('flagged', event);
    }

    return record;
  }

  /**
   * Query the CDR log. All filters are ANDed; omitted filters match everything.
   *
   * @param {object} [filter]
   * @param {string} [filter.imei]
   * @param {string} [filter.imsi]
   * @param {string} [filter.towerId]
   * @param {number} [filter.fromT] inclusive
   * @param {number} [filter.toT] inclusive
   * @param {'REGISTRATION'|'MEASUREMENT'} [filter.type]
   * @param {boolean} [filter.flaggedOnly]
   * @param {number} [filter.limit]
   * @param {number} [filter.offset]
   * @returns {CdrRecord[]}
   */
  query(filter = {}) {
    const { imei, imsi, towerId, fromT, toT, type, flaggedOnly, limit, offset = 0 } = filter;

    // Start from the narrowest index available rather than the full log.
    let candidates = this.records;
    if (imei && this.byImei.has(imei)) candidates = this.byImei.get(imei);
    else if (imei) candidates = [];
    else if (towerId && this.byTower.has(towerId)) candidates = this.byTower.get(towerId);
    else if (towerId) candidates = [];

    const out = [];
    for (const record of candidates) {
      if (imei && record.imei !== imei) continue;
      if (imsi && record.imsi !== imsi) continue;
      if (towerId && record.towerId !== towerId) continue;
      if (fromT != null && record.timestamp < fromT) continue;
      if (toT != null && record.timestamp > toT) continue;
      if (type && record.type !== type) continue;
      if (flaggedOnly && !record.flagged) continue;
      out.push(record);
    }

    const sliced = out.slice(offset);
    return limit != null ? sliced.slice(0, limit) : sliced;
  }

  /**
   * All readings for one handset at one instant — i.e. exactly the input the
   * trilateration engine needs. This is the realistic path: the investigator
   * has the CDR log and nothing else.
   *
   * @param {string} imei
   * @param {number} timestamp
   * @param {number} [toleranceS] match window, for non-exact timestamps
   */
  measurementSet(imei, timestamp, toleranceS = 1e-6) {
    return this.query({
      imei,
      fromT: timestamp - toleranceS,
      toT: timestamp + toleranceS,
    });
  }

  /**
   * Current location-register entry for a SIM.
   * @param {string} imsi
   */
  hlrLookup(imsi) {
    return this.hlr.get(imsi) ?? null;
  }

  /** Every IMSI seen attached to a given IMEI — how a SIM swap shows up. */
  imsisForImei(imei) {
    const seen = new Set();
    for (const record of this.byImei.get(imei) ?? []) seen.add(record.imsi);
    return [...seen];
  }

  stats() {
    return {
      records: this.records.length,
      registrations: this.records.filter((r) => r.type === RecordType.REGISTRATION).length,
      measurements: this.records.filter((r) => r.type === RecordType.MEASUREMENT).length,
      distinctImeis: this.byImei.size,
      distinctTowers: this.byTower.size,
      flaggedEvents: this.flaggedEvents.length,
      timeRange: this.records.length
        ? { fromT: this.records[0].timestamp, toT: this.records[this.records.length - 1].timestamp }
        : null,
    };
  }

  /** @param {Function} handler @returns {() => void} unsubscribe */
  onRegistration(handler) {
    return this.events.on('registration', handler);
  }

  /** @param {Function} handler @returns {() => void} unsubscribe */
  onFlagged(handler) {
    return this.events.on('flagged', handler);
  }

  clear() {
    this.records = [];
    this.byImei.clear();
    this.byTower.clear();
    this.hlr.clear();
    this.flaggedEvents = [];
    this.seq = 0;
  }
}
