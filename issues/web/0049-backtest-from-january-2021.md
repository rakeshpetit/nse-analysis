---
status: ready
type: AFK
blocked_by: ["0044", "0045", "0046", "0047", "0048"]
---

# Start Backtests in January 2021

Part of #0042, which has the decisions and the measurements behind them.

## What to build

- Set `FACTOR_START_DATE` to 2020-12-31, so that a Backtest can start on 2021-01-01, and update ADR 0005.
- Measure `build` and the default Backtest. Optimise if `build` takes over 10 minutes or the Backtest over 5 seconds.
- Market Cap Files start in February 2024. A Backtest that has a Market Cap limit and starts before then shows a message instead of an empty result.
- Update the Backtest page's note on limits and both READMEs.

## Acceptance criteria

- [ ] The five default Backtests run from January 2021, and their results are recorded here
- [ ] Factors of days that already had them are unchanged, or each change is explained here
- [ ] One 2021 month of a Backtest, with at least one sale, is checked by hand against the Raw Files
- [ ] `build` and Backtest times are recorded here

## Blocked by

- #0044
- #0045
- #0046
- #0047
- #0048
