/** API timestamp (UTC) → "2026-12-13 14:32" in the time zone of the reader's device. */
export function localTime(iso: string): string {
  return new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
}
