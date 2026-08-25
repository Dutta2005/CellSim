/**
 * Device identity and CEIR (blacklist) status.
 *
 * Two things worth noticing in the data model, both visible here:
 *
 *  - The blacklist is keyed on IMEI, not IMSI. Swapping the SIM gives the
 *    handset a new subscriber identity but the same equipment identity, so the
 *    flag follows the hardware. That is the entire reason CEIR exists.
 *  - Only REGISTRATION records trigger a flag; neighbour measurements are
 *    logged but do not re-alert, which keeps one handset from producing six
 *    alerts per timestep.
 *
 * The alert carries an icon and a text label, never colour alone: on the dark
 * surface, status-critical red sits inside the CVD warn band against the aqua
 * estimate series, so the wording is what actually communicates severity.
 */

import type { SimulationResult } from '@cellsim/sim-core';
import * as fmt from '../lib/format';

export interface CeirPanelProps {
  result: SimulationResult;
  blacklisted: boolean;
  onToggleBlacklist(next: boolean): void;
  onSeek(index: number): void;
}

export function CeirPanel({ result, blacklisted, onToggleBlacklist, onSeek }: CeirPanelProps) {
  const { phone, network, ceir, config } = result;
  const entry = ceir.entry(phone.imei);
  const events = network.flaggedEvents;
  const first = events[0];
  const stats = network.stats();

  return (
    <section className="panel" aria-labelledby="ceir-heading">
      <h2 className="panel-title" id="ceir-heading">
        Equipment identity &amp; CEIR
      </h2>
      <p className="panel-note">{phone.label}</p>

      <dl className="kv-list">
        <dt>IMEI</dt>
        <dd>{fmt.imei(phone.imei)}</dd>
        <dt>IMSI</dt>
        <dd>{phone.imsi}</dd>
        <dt>MSISDN</dt>
        <dd>{phone.msisdn ?? '—'}</dd>
        <dt>CDR rows</dt>
        <dd>
          {stats.records.toLocaleString('en-US')} ({stats.registrations} reg /{' '}
          {stats.measurements} meas)
        </dd>
      </dl>

      <div className="button-row" style={{ marginTop: 14, marginBottom: blacklisted ? 12 : 0 }}>
        <button
          type="button"
          className={blacklisted ? 'danger is-active' : 'danger'}
          aria-pressed={blacklisted}
          onClick={() => onToggleBlacklist(!blacklisted)}
        >
          {blacklisted ? 'Clear CEIR blacklist' : 'Report handset stolen'}
        </button>
      </div>

      {blacklisted && entry ? (
        <div className="alert" role="status">
          <span className="alert-icon" aria-hidden="true">
            ⚠
          </span>
          <div className="alert-body">
            <p className="alert-title">BLACKLISTED IMEI — {events.length} REGISTRATIONS FLAGGED</p>
            <p className="alert-text">
              <code>{entry.reason}</code>, reported by <code>{entry.reportedBy}</code>. Every
              registration by this equipment raises an alert, whatever SIM is fitted.
            </p>
            {first && (
              <p className="alert-text" style={{ marginTop: 6 }}>
                First seen {fmt.clock(first.timestamp)} on <code>{first.towerName}</code> (LAC{' '}
                {first.lac} / CID {first.cellId}) at {fmt.dbm(first.rssiDbm)}.{' '}
                <button
                  type="button"
                  style={{ padding: '1px 7px', fontSize: 11 }}
                  onClick={() => onSeek(Math.round(first.timestamp / config.dtSeconds))}
                >
                  Go to
                </button>
              </p>
            )}
          </div>
        </div>
      ) : (
        <p className="panel-note" style={{ margin: '10px 0 0' }}>
          Status <strong>CLEAR</strong>. Blacklist the handset to see the CEIR check fire on
          every registration.
        </p>
      )}
    </section>
  );
}
