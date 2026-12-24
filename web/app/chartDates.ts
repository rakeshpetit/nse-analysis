import { isCalendarDate, monthsBefore } from "./dates";
import { COMPANY_RANGES, DEFAULT_RANGE, RANGE_MONTHS, type CompanyRange } from "./ranges";

export interface ChartDates {
  /** The range button in use; undefined when the URL names its own dates. */
  range: CompanyRange | undefined;
  /** What the form shows, valid or not. */
  entered: { start: string; end: string };
  /** The first and last Trading Days to chart; undefined when there is an error. */
  shown: { from: string; to: string } | undefined;
  error: string | undefined;
}

/**
 * `?start=` and `?end=`, else `?range=` counted back from the latest Trading Day. An end on its
 * own charts the year up to it. `tradingDays` is oldest first and not empty.
 */
export function parseChartDates(searchParams: URLSearchParams, tradingDays: string[]): ChartDates {
  const firstDay = tradingDays[0]!;
  const latestDay = tradingDays.at(-1)!;
  const start = searchParams.get("start")?.trim() || undefined;
  const end = searchParams.get("end")?.trim() || undefined;
  const range =
    start || end ? undefined : (COMPANY_RANGES.find((r) => r === searchParams.get("range")) ?? DEFAULT_RANGE);

  const to = end ?? latestDay;
  let from = start;
  if (from === undefined) {
    if (range === "All") from = firstDay;
    else from = isCalendarDate(to) ? monthsBefore(to, RANGE_MONTHS[range ?? DEFAULT_RANGE]) : firstDay;
  }

  const invalid = (error: string): ChartDates => ({ range, entered: { start: from, end: to }, shown: undefined, error });
  if (!isCalendarDate(from)) return invalid("The start date isn’t a date.");
  if (!isCalendarDate(to)) return invalid("The end date isn’t a date.");
  if (to < from) return invalid("The end date is before the start date.");

  const days = tradingDays.filter((day) => day >= from && day <= to);
  if (days.length === 0) return invalid("There is no Trading Day between the start and end dates.");
  const shown = { from: days[0]!, to: days.at(-1)! };
  return { range, entered: { start: shown.from, end: shown.to }, shown, error: undefined };
}
