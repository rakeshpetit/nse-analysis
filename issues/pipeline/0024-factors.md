---
status: done
type: AFK
blocked_by: ["0023"]
---

# Factors for every Trading Day from 2025-10-01

## What to build

`build` derives the Factors the three Screens need, per Security per Trading Day, for every Trading Day from a configured start date (`FACTOR_START_DATE` = 2025-10-01) up to the latest. Raw Files start in September 2024, so that is about as early as the 1-year Lookback Window allows. They're rebuilt from scratch on every run, like everything else (ADR 0001, ADR 0005). Nothing ranks or filters here: that's the web's job (#0025).

Every Factor uses Adjusted prices, so it measures price only, not dividends. "1 year" is a Lookback Window: it starts at the last Trading Day on or before the same calendar date a year earlier and ends on the Trading Day being computed.

| Factor | Definition |
| --- | --- |
| Absolute Return 1y | % change in Adjusted close from the window's first Trading Day to its last |
| Volatility 1y | Standard deviation of daily Adjusted close-to-close returns in the window × √252, as a % |
| Sharpe Return 1y | Absolute Return 1y ÷ Volatility 1y. No risk-free rate, to match momoindiascreener |
| Beta 1y | Covariance of the Security's daily returns with the Benchmark's ÷ the Benchmark's variance, over days in the window where both have a close. Days with no Benchmark close are left out |
| MA 200 | Simple mean of the last 200 Adjusted closes (bars, not calendar days), ending on the day |
| 52-week high | Highest Adjusted intraday high in the 1y window |
| Median Turnover 1y | Median daily traded value in rupees in the window (bhavcopy turnover is in lakhs) |

Store these with each row as well: that day's Adjusted close, that day's Series, and whether the Security is in the Universe. The Universe is EQ/BE Securities that are in NSE's equity list (`EQUITY_L` Reference Snapshot), which is what keeps ETFs and other funds out. The oldest snapshot is from 2026-11-13, so companies delisted before then are missing from earlier days. That is accepted: document it in `pipeline/README.md`.

**Enough history.** A Security only gets 1y Factors (all except MA 200) if it has a Daily Bar before the window starts and on at least 90% of the window's Trading Days. Otherwise they're null, so a 4-month-old IPO can't top the momentum screen. MA 200 needs 200 bars, or it's null.

A Security with no Daily Bar on a Trading Day has no Factor row for that day.

## Acceptance criteria

- [x] After `build`, there are Factor rows for every Trading Day from 2025-10-01 to the latest, and none before
- [x] Changing `FACTOR_START_DATE` and rebuilding moves where the Factors start, with no other change
- [x] Hand-computed fixtures check each Factor, including a Security with a split inside the window (no jump in its return or Volatility)
- [x] A Security listed 4 months before the day gets null 1y Factors. So does one missing more than 10% of the window's Trading Days.
- [x] Beta skips days with no Benchmark close instead of failing
- [x] An ETF in the bhavcopy isn't in the Universe. A company in the equity list is.
- [x] `build` stays fast enough for `daily`. Report the time the Factor step takes on the real database in the PR or commit.
- [x] `pipeline/README.md` documents the Factor table and its definitions

## Result

On the real database (22 Dec 2026): 164,886 Factor rows over 56 Trading Days. The Factor step takes
about 12s of the build, and grows with each Trading Day after the start date.

## Blocked by

- #0023
