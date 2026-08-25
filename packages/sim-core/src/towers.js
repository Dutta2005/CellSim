/**
 * Cell tower (base station) registry.
 *
 * Towers are modelled as omnidirectional point sources. Real macro sites are
 * split into 3 sectors of ~120 degrees each, with distinct Cell IDs and
 * azimuth-dependent gain; that is the single biggest simplification here. It
 * matters for realism but not for the trilateration maths, which only cares
 * about the (x, y) of the transmitter and the received power.
 */

import { distance } from './geometry.js';

/**
 * Holds the deployment and answers "which towers can see this point?".
 */
export class TowerRegistry {
  constructor(towers = []) {
    /** @type {Map<string, import('../index.js').Tower>} */
    this.byId = new Map();
    for (const tower of towers) this.add(tower);
  }

  /** @param {import('../index.js').Tower} tower */
  add(tower) {
    if (this.byId.has(tower.id)) {
      throw new Error(`Duplicate tower id: ${tower.id}`);
    }
    this.byId.set(tower.id, tower);
    return this;
  }

  /** @param {string} id */
  get(id) {
    return this.byId.get(id);
  }

  /** @returns {import('../index.js').Tower[]} */
  all() {
    return [...this.byId.values()];
  }

  get size() {
    return this.byId.size;
  }

  /**
   * Towers whose coverage radius contains `position`, nearest first.
   *
   * Coverage radius is a hard geometric cutoff standing in for the point where
   * a real handset would lose sync. It is checked *before* the RSSI sensitivity
   * floor, and with the simplified path-loss formula it is almost always the
   * binding constraint (see pathloss.js).
   *
   * @param {{x:number,y:number}} position
   * @returns {Array<{tower: import('../index.js').Tower, distanceM: number}>}
   */
  inRange(position) {
    const hits = [];
    for (const tower of this.byId.values()) {
      const d = distance(position, tower);
      if (d <= tower.coverageRadiusM) hits.push({ tower, distanceM: d });
    }
    hits.sort((a, b) => a.distanceM - b.distanceM);
    return hits;
  }
}

/**
 * A seeded 8-tower deployment across a 5 km x 5 km area, laid out in an
 * offset (hex-like) 3-2-3 pattern so that coverage overlaps enough for
 * trilateration to have 3+ readings across most of the map.
 *
 * TxPower and radius are varied per site, as they would be in reality
 * (different mast heights, tilts, and hardware generations).
 *
 * MCC 404 / MNC 45 is a real Indian operator prefix, used here purely so the
 * CDR records look plausible.
 *
 * @returns {import('../index.js').Tower[]}
 */
export function seedTowers() {
  /** @type {Array<[string, number, number, number, number]>} */
  const layout = [
    // name,          x,    y,    txPowerDbm, coverageRadiusM
    ['Northgate',    800,  900,  43, 2500],
    ['Central Mkt', 2500,  900,  45, 2700],
    ['Eastfield',   4200,  900,  42, 2400],
    ['Riverside',   1650, 2500,  44, 2600],
    ['Hilltop',     3350, 2500,  46, 2900],
    ['Southbank',    800, 4100,  41, 2300],
    ['Depot Road',  2500, 4100,  43, 2500],
    ['Airport Way', 4200, 4100,  44, 2600],
  ];

  return layout.map(([name, x, y, txPowerDbm, coverageRadiusM], i) => ({
    id: `TWR-${String(i + 1).padStart(2, '0')}`,
    name,
    x,
    y,
    txPowerDbm,
    coverageRadiusM,
    // GSM cell identity: Mobile Country Code, Mobile Network Code,
    // Location Area Code, Cell Identity.
    mcc: 404,
    mnc: 45,
    lac: 21001 + Math.floor(i / 4), // two location areas across the deployment
    cellId: 45100 + i,
  }));
}

/** The scenario extent, in metres. */
export const DEFAULT_BOUNDS = { minX: 0, minY: 0, maxX: 5000, maxY: 5000 };
