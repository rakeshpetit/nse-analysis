/** Chart ranges, each counted in calendar months back from the latest Trading Day. */
export const RANGES = ["3M", "6M", "1Y"] as const;
export type Range = (typeof RANGES)[number];
export const DEFAULT_RANGE: Range = "1Y";

/** The company chart also reaches further back; "All" is every Trading Day. */
export const COMPANY_RANGES = [...RANGES, "3Y", "5Y", "All"] as const;
export type CompanyRange = (typeof COMPANY_RANGES)[number];

export function parseRange(value: string | null): Range {
  return RANGES.find((r) => r === value) ?? DEFAULT_RANGE;
}

export const RANGE_MONTHS: Record<Exclude<CompanyRange, "All">, number> = {
  "3M": 3,
  "6M": 6,
  "1Y": 12,
  "3Y": 36,
  "5Y": 60,
};
