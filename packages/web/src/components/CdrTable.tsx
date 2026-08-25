/**
 * The CDR (Call Detail Record) log viewer.
 *
 * This is also the accessibility *relief* the palette validation requires: in
 * light mode the aqua estimate series sits below 3:1 contrast, so the design
 * must not rest identity on that fill alone. A plain-text table of the same
 * records the map draws from is the standard answer — every row is legible with
 * no colour perception at all, and the flagged rows are marked with a word, not
 * just a tint.
 *
 * Rows come straight from NetworkCore.query, i.e. the same log the solver read
 * back from — nothing here is privileged simulator state.
 */

import { useMemo, useState } from 'react';
import { RecordType } from '@cellsim/sim-core';
import type { RecordTypeName, SimulationResult } from '@cellsim/sim-core';
import * as fmt from '../lib/format';

const PAGE = 40;

type TypeFilter = 'ALL' | RecordTypeName;

export interface CdrTableProps {
  result: SimulationResult;
  index: number;
  onSeek(index: number): void;
}

export function CdrTable({ result, index, onSeek }: CdrTableProps) {
  const { network, config } = result;
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [page, setPage] = useState(0);

  const currentT = result.timesteps[index]?.t ?? null;

  const rows = useMemo(
    () =>
      network.query({
        type: typeFilter === 'ALL' ? undefined : typeFilter,
        flaggedOnly: flaggedOnly || undefined,
      }),
    [network, typeFilter, flaggedOnly]
  );

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE));
  const clampedPage = Math.min(page, pageCount - 1);
  const start = clampedPage * PAGE;
  const visible = rows.slice(start, start + PAGE);

  const reset = (next: () => void) => {
    next();
    setPage(0);
  };

  return (
    <section className="panel" aria-labelledby="cdr-heading">
      <h2 className="panel-title" id="cdr-heading">
        CDR log
      </h2>
      <p className="panel-note">
        The operator's stored record: {network.records.length.toLocaleString('en-US')} rows. This
        is the full text view of the data the map draws from.
      </p>

      <div className="table-toolbar">
        <label>
          Type
          <select
            value={typeFilter}
            onChange={(e) => reset(() => setTypeFilter(e.target.value as TypeFilter))}
          >
            <option value="ALL">All</option>
            <option value={RecordType.REGISTRATION}>Registration</option>
            <option value={RecordType.MEASUREMENT}>Measurement</option>
          </select>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={flaggedOnly}
            onChange={(e) => reset(() => setFlaggedOnly(e.target.checked))}
          />
          Flagged only
        </label>
        <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: 12 }}>
          {rows.length.toLocaleString('en-US')} rows
        </span>
      </div>

      <div className="table-scroll">
        <table className="cdr">
          <thead>
            <tr>
              <th>Time</th>
              <th>Type</th>
              <th>Cell</th>
              <th>LAC/CID</th>
              <th>RSSI</th>
              <th>IMSI</th>
              <th>Flag</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td className="table-empty" colSpan={7}>
                  No records match the current filter.
                </td>
              </tr>
            ) : (
              visible.map((record) => {
                const isCurrent = currentT != null && Math.abs(record.timestamp - currentT) < 1e-6;
                const cls = record.flagged ? 'is-flagged' : isCurrent ? 'is-current' : undefined;
                return (
                  <tr
                    key={record.seq}
                    className={cls}
                    onClick={() => onSeek(Math.round(record.timestamp / config.dtSeconds))}
                    style={{ cursor: 'pointer' }}
                  >
                    <td className="mono">{fmt.clock(record.timestamp)}</td>
                    <td>
                      <span
                        className={
                          record.type === RecordType.REGISTRATION ? 'type-tag reg' : 'type-tag'
                        }
                      >
                        {record.type === RecordType.REGISTRATION ? 'REG' : 'MEAS'}
                      </span>
                    </td>
                    <td>{record.towerName}</td>
                    <td className="mono">
                      {record.lac}/{record.cellId}
                    </td>
                    <td className="mono">{record.rssiDbm.toFixed(1)}</td>
                    <td className="mono">{record.imsi}</td>
                    <td className="flag-cell">{record.flagged ? '⚠ FLAGGED' : ''}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="table-toolbar" style={{ marginTop: 10, marginBottom: 0 }}>
        <button
          type="button"
          disabled={clampedPage === 0}
          onClick={() => setPage((p) => Math.max(0, p - 1))}
        >
          ← Prev
        </button>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Page {clampedPage + 1} of {pageCount}
        </span>
        <button
          type="button"
          disabled={clampedPage >= pageCount - 1}
          onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
        >
          Next →
        </button>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-muted)' }}>
          Rows are clickable — jump the playhead to that instant.
        </span>
      </div>
    </section>
  );
}
