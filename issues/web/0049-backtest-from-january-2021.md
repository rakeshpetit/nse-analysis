---
status: done
type: AFK
blocked_by: []
---

# Start Backtests in January 2021

Part of #0042, which has the decisions and the measurements behind them.

## What to build

- Set `FACTOR_START_DATE` to 2020-12-31, so that a Backtest can start on 2021-01-01, and update ADR 0005.
- Measure `build` and the default Backtest. Optimise if `build` takes over 10 minutes or the Backtest over 5 seconds.
- Market Cap Files start in February 2024. A Backtest that has a Market Cap limit and starts before then shows a message instead of an empty result.
- Update the Backtest page's note on limits and both READMEs.

## Acceptance criteria

- [x] The five default Backtests run from January 2021, and their results are recorded here
- [x] Factors of days that already had them are unchanged, or each change is explained here
- [x] One 2021 month of a Backtest, with at least one sale, is checked by hand against the Raw Files
- [x] `build` and Backtest times are recorded here

## Result

Measured on 24 Dec 2026, with data to that day. "Before" is the data to 23 Dec 2026 without the longer history, and "after" is the same days with it.

| Screen | From 3 Oct 2025, before | After | To 24 Dec 2026 | From 1 Jan 2021 | Largest fall |
|---|---|---|---|---|---|
| Sharpe Based Momentum | +102.6% | +102.3% | +101.6% | +1051.7% | 34.6% |
| Averaged Sharpe Momentum | +71.6% | +71.0% | +70.5% | +595.1% | 33.8% |
| Low Volatility | +0.7% | +1.8% | +0.6% | +93.5% | 18.0% |
| Low Beta | +9.0% | +6.8% | +6.4% | +94.8% | 21.7% |
| Moderate Beta Momentum | +70.1% | +67.7% | +67.6% | can't start before 2 Feb 2024 | – |
| Nifty 50 | +2.8% | +2.8% | +1.8% | +80.8% | – |

- The changes come from companies that have since left NSE (#0046) and from 2026-02-01, which is now the first Trading Day of its month and in every Lookback Window that covers it.
- Absolute Returns of days that already had Factors changed only for SIKKO, ABINFRA, DELPHIFX and PRAXIS (#0044). Volatility, Beta and Median Turnover changed slightly wherever the window covers 2026-02-01.
- February 2021 of Sharpe Based Momentum was checked against the Raw Files: 2 sales and 2 purchases at the day's open, the cash left, and the value on 26 February.
- `load` takes 2 minutes and `build` 8 min 34 s. A Backtest from January 2021 takes 1.4 to 2.2 s. It took about 9 s before Daily Bars had an index by day.

## Blocked by

None
