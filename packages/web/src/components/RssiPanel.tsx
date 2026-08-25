/**
 * Live RSSI readout for the cells reporting at the current instant.
 *
 * This is deliberately the operator's-eye view: signal strength and the range
 * *inferred* from it. The true distance is not shown here, because it is not
 * something the network ever has — comparing the two is the map's job.
 */

import { useMemo } from 'react';
import type { SimulationResult, Tower } from '@cellsim/sim-core';
import { signalStrength } from '../lib/project';
import * as fmt from '../lib/format';

export interface RssiPanelProps {
  result: SimulationResult;
  index: number;
}

export function RssiPanel({ result, index }: RssiPanelProps) {
  const towersById = useMemo(() => {
    const map = new Map<string, Tower>();
    for (const tower of result.towers) map.set(tower.id, tower);
    return map;
  }, [result.towers]);

  const current = result.timesteps[index];
  const readings = current?.readings ?? [];
  const servingId = current?.servingTowerId ?? null;
  const sensitivity = result.config.pathLoss.sensitivityDbm;

  return (
    <section className="panel" aria-labelledby="rssi-heading">
      <h2 className="panel-title" id="rssi-heading">
        Live measurement report
      </h2>
      <p className="panel-note">
        {readings.length} of {result.towers.length} cells decodable at{' '}
        {current ? fmt.clock(current.t) : '—'} · floor {fmt.dbm(sensitivity)}
      </p>

      {readings.length === 0 ? (
        <p className="rssi-empty">No cell above the receiver sensitivity floor.</p>
      ) : (
        <div className="rssi-list">
          {readings.map((reading) => {
            const tower = towersById.get(reading.towerId);
            const isServing = reading.towerId === servingId;
            const strength = signalStrength(reading.distanceM, tower?.coverageRadiusM ?? 2500);
            return (
              <div className="rssi-row" key={reading.towerId}>
                <span className="rssi-name">
                  {tower?.name ?? reading.towerId}
                  {isServing && <span className="serving-badge">SERVING</span>}
                  <span className="cell-id">CID {tower?.cellId ?? '—'}</span>
                </span>
                <span className="rssi-figures">
                  {fmt.dbm(reading.rssiDbm)} <span className="est">· est {fmt.metres(reading.distanceM)}</span>
                </span>
                <span className="rssi-track">
                  <span
                    className="rssi-fill"
                    style={{ width: `${(strength * 100).toFixed(1)}%` }}
                  />
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
