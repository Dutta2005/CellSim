/**
 * CEIR — Central Equipment Identity Register.
 *
 * The real thing is a shared database of handset identities (IMEIs) that
 * operators consult to decide whether a device may attach. India's CEIR and the
 * GSMA's global IMEI database are the canonical examples; a phone reported
 * stolen gets its IMEI added, and participating operators then refuse or flag
 * it even when a different SIM is inserted.
 *
 * Why IMEI and not IMSI: the IMEI belongs to the *hardware*, the IMSI to the
 * *SIM*. Swapping the SIM defeats IMSI-based tracking entirely but leaves the
 * IMEI unchanged — which is the entire basis of equipment blacklisting.
 * NetworkCore.imsisForImei() shows that in the log.
 *
 * Modelled here: the registry and the flag-on-attach behaviour.
 * Not modelled: cross-operator propagation delay, the greylist/whitelist tiers
 * a real CEIR maintains, and the request/response chain to law enforcement.
 * Those are the "law enforcement request flow" stretch goal in the README.
 */

/** @typedef {import('../index.js').CeirEntry} CeirEntry */

export const CeirStatus = /** @type {const} */ ({
  BLACKLISTED: 'BLACKLISTED',
  CLEAR: 'CLEAR',
});

export class CeirRegistry {
  constructor() {
    /** @type {Map<string, CeirEntry>} */
    this.entries = new Map();
  }

  /**
   * Add an IMEI to the blacklist.
   *
   * @param {string} imei
   * @param {object} [args]
   * @param {string} [args.reason] e.g. 'REPORTED_STOLEN'
   * @param {string} [args.reportedBy] reporting authority or operator
   * @param {number} [args.atT] scenario time of the report, in seconds
   * @returns {CeirEntry}
   */
  blacklist(imei, { reason = 'REPORTED_STOLEN', reportedBy = 'OPERATOR-A', atT = 0 } = {}) {
    /** @type {CeirEntry} */
    const entry = {
      imei,
      status: CeirStatus.BLACKLISTED,
      reason,
      reportedBy,
      reportedAtT: atT,
    };
    this.entries.set(imei, entry);
    return entry;
  }

  /**
   * Remove an IMEI from the blacklist (a recovered or wrongly-reported device).
   * @param {string} imei
   * @returns {boolean} whether it had been listed
   */
  unblacklist(imei) {
    return this.entries.delete(imei);
  }

  /** @param {string} imei */
  isBlacklisted(imei) {
    return this.entries.get(imei)?.status === CeirStatus.BLACKLISTED;
  }

  /**
   * The full entry, or null. NetworkCore uses this so the flagged event can
   * carry the reason and reporting party through to the alert.
   * @param {string} imei
   * @returns {CeirEntry | null}
   */
  entry(imei) {
    return this.entries.get(imei) ?? null;
  }

  /** @returns {CeirEntry[]} */
  list() {
    return [...this.entries.values()];
  }

  clear() {
    this.entries.clear();
  }
}
