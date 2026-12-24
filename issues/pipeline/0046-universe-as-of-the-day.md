---
status: done
type: HITL
blocked_by: []
---

# Count companies that have since left NSE

Part of #0042, which has the decisions and the measurements behind them.

## What to build

The Universe on a day becomes every EQ or BE Security that was a listed company on that day (GLOSSARY.md), instead of those in the newest equity list.

- A company is in `reference/past-companies.csv` or in any month's equity list, not just the newest one. The file has every symbol traded since October 2019 that is not in the list of 23 December 2026 and whose ISIN is a company's share (`INE` or `IN9`, then `01`), plus 14 companies with no ISIN in any source.
- Its name comes from NSE's Corporate Actions, or from the price-data member where they don't have it.
- The list of added Securities is checked by hand once.
- Remove the "missing companies" limit from the READMEs and the Backtest page.

## Acceptance criteria

- [x] HDFC and MINDTREE are in the Universe while they traded
- [x] No ETF, fund or rights-entitlement ticker is in it
- [x] No Security that was in the Universe drops out, or each one is explained here
- [x] The user has checked the added Securities
- [x] The effect on the five default Backtests from October 2025 is recorded here

## Result

- 29 symbols that had Factors since October 2025 joined the Universe, among them GSPL, JBCHEPHARM and MANGCHEFER. None dropped out.
- NSE's equity list has rights-entitlement tickers too. They are now left out.
- The effect on the five default Backtests is in #0049.

## Blocked by

None
