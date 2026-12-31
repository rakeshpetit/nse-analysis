import { calendarDaysBetween } from "./dates";

const DAYS_IN_YEAR = 365; // As in Excel's XIRR.
/** As a multiple of the money. Gains steeper than this only come from a few days. */
const LARGEST_YEARLY_MULTIPLE = 100;
/** Only a loss of nearly everything within days is steeper. */
const SMALLEST_YEARLY_MULTIPLE = 1e-300;
const SEARCH_STEP = 1.1;
const BISECTIONS = 100;

export interface CashMove {
  /** YYYY-MM-DD. */
  date: string;
  /** Negative when it was taken out. */
  paiseIn: number;
}

/**
 * The yearly return, in percent, at which the money moved grows to the final value. Null when all
 * of it moved on the final day, nothing is left of it, or the rate is absurdly steep.
 */
export function solveXirrPct(moves: CashMove[], final: { date: string; paise: number }): number | null {
  const flows = moves.map(({ date, paiseIn }) => ({
    paiseIn,
    years: calendarDaysBetween(date, final.date) / DAYS_IN_YEAR,
  }));
  if (flows.every(({ years }) => years <= 0)) return null;

  const shortfall = (multiple: number) =>
    flows.reduce((sum, { paiseIn, years }) => sum + paiseIn * multiple ** years, 0) - final.paise;

  const atNoChange = shortfall(1);
  if (atNoChange === 0) return 0;

  // Money moving both ways can have several answers. Searching out from no change finds the nearest
  // one with the same sign as the profit.
  const isGain = atNoChange < 0;
  const isShortOfAnswer = (multiple: number) => Math.sign(shortfall(multiple)) === Math.sign(atNoChange);
  const limit = isGain ? LARGEST_YEARLY_MULTIPLE : SMALLEST_YEARLY_MULTIPLE;
  let near = 1;
  let far = 1;
  do {
    if (far === limit) return null;
    near = far;
    far = isGain ? Math.min(far * SEARCH_STEP, limit) : Math.max(far / SEARCH_STEP, limit);
  } while (isShortOfAnswer(far));

  for (let i = 0; i < BISECTIONS; i++) {
    const middle = (near + far) / 2;
    if (isShortOfAnswer(middle)) near = middle;
    else far = middle;
  }
  return (far - 1) * 100;
}
