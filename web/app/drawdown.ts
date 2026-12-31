/** The largest drop from a peak, as a positive percentage. */
export function worstDrawdownPct(start: number, values: number[]): number {
  let peak = start;
  let worst = 0;
  for (const value of values) {
    peak = Math.max(peak, value);
    worst = Math.max(worst, ((peak - value) * 100) / peak);
  }
  return worst;
}
