/**
 * Formatting helpers, kept in one place so units and rounding are consistent
 * across every panel (a value shown as "512 m" in the map footer must read the
 * same in the metrics tile and the table).
 */

/** Metres, no decimals below 10 km, with a thin-space thousands separator. */
export function metres(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 10_000) return `${(value / 1000).toFixed(1)} km`;
  return `${Math.round(value).toLocaleString('en-US')} m`;
}

/** A raw metre count with no unit (the unit is rendered separately). */
export function metresValue(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 10_000) return (value / 1000).toFixed(1);
  return Math.round(value).toLocaleString('en-US');
}

export function metresUnit(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '';
  return Math.abs(value) >= 10_000 ? 'km' : 'm';
}

/** One decimal place, e.g. GDOP or a ratio. */
export function decimal(value: number | null | undefined, places = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return value.toFixed(places);
}

/** A 0..1 rate as an integer percentage. */
export function percent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

/** Signed dBm, always one decimal (RSSI is negative; keep the sign explicit). */
export function dbm(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(1)} dBm`;
}

/**
 * Seconds since scenario start as mm:ss — the scenario is minutes long, so a
 * clock reads more naturally than a raw second count.
 */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const mm = Math.floor(s / 60)
    .toString()
    .padStart(2, '0');
  const ss = (s % 60).toString().padStart(2, '0');
  return `${mm}:${ss}`;
}

/** Group an IMEI as TAC-serial-check for readability: 35209800-123456-3. */
export function imei(value: string): string {
  if (value.length !== 15) return value;
  return `${value.slice(0, 8)}-${value.slice(8, 14)}-${value.slice(14)}`;
}
