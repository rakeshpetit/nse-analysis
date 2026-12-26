---
status: done
type: AFK
blocked_by: ["0054"]
---

# Choose the time period a Screen ranks by

## What to build

Sharpe Based Momentum, Low Volatility and Low Beta rank by a 1-year Factor. Let their pages choose a Ranking Window of 12, 9 or 6 months ([GLOSSARY.md](../../GLOSSARY.md), "Screens"). The page calls it "Time period". One choice applies to the whole Screen: its ranking, its filters on Sharpe Return, Volatility and Beta, and its Backtest.

Averaged Sharpe Momentum and Moderate Beta Momentum don't offer it, as they rank by an average over several windows. Nothing about them changes.

### The choice

- A selector of 12, 9 and 6 months, 12 by default. Like the other selects, it submits when changed.
- It is in the URL as `?rankingWindow=9` or `6` ([ADR 0006](../../docs/adr/0006-custom-filters-live-in-the-url.md)). 12 is left out, and anything else is a 404. The other two Screens ignore the parameter.
- It counts as a change to the Screen: the page says so, and "Reset to the fixed Screen" returns to 12.

### Filters

On the three Screens, the panel is in three groups:

| Group | Filters |
| --- | --- |
| Time period (with the selector) | Sharpe Return, Volatility, Beta |
| Always 1 year | Absolute Return, Positive Days, Circuit Hits, Median Turnover, Distance from 52-week High |
| On the day | Market Cap, Close above |

- The first group's filters use the Ranking Window's values, and their labels name it, such as "Volatility 6m (%)".
- Their URL parameters don't change, so `maxVolatility=40` limits 6-month Volatility when `rankingWindow=6`. Switching the window keeps every limit entered.
- The Screens' own limits are all in the other two groups, so they don't change with the window.

### Table

The Sharpe Return, Volatility and Beta columns show the Ranking Window's values, with it in their headings. The 1-year values aren't shown beside them.

### Recently listed companies

At every Ranking Window a Security needs its 1-year Factors to be ranked. One without them is left out and isn't named as missing a value, even with the turnover filter removed. This keeps the windows comparable. On 24 Dec 2026 it leaves out 157 companies that have 6-month Factors.

### Backtest

- The Ranking Window carries over from the Screen page and back, and can be changed beside "Close above".
- It applies to the whole run: each month's ranking, the Exit Rank, and entry and Exit Limits on the three values. Labels and sale reasons name it.
- A Holding without 1-year Factors has no value to rank by at any window, as at 12 months now.
- The earliest start date is the same for all three.

## Acceptance criteria

- [x] With no `rankingWindow`, every Screen Result and default Backtest is unchanged
- [x] Tests cover each of the three Screens ranking and filtering by its 9 and 6 month values
- [x] Tests cover a Security with 6-month but no 1-year Factors: not ranked, and not named
- [x] Tests cover the parameter: 9, 6, a redundant 12, an invalid value, and a Screen that doesn't offer it
- [x] Limits already entered survive a change of window
- [x] A Backtest's ranks, entry limits, Exit Limits and Exit Rank all use the chosen window
- [x] The window survives going from the Screen to the Backtest, a run, and the link back
- [x] The default Backtests of the three Screens at 12, 9 and 6 months are recorded here
- [x] `web/README.md` describes the choice

## Result

The default Backtests on the data to 24 Dec 2026, all from 1 Jan 2021 with 20 stocks and an Exit Rank of 50:

| Screen | Time period | Return | Worst fall | Trades | Sales at a profit |
| --- | --- | --- | --- | --- | --- |
| Sharpe Based Momentum | 12 months | +898.6% | 36.9% | 488 | 50% |
| | 9 months | +682.3% | 40.5% | 646 | 48% |
| | 6 months | +408.2% | 36.3% | 886 | 45% |
| Low Volatility | 12 months | +93.5% | 18.0% | 130 | 76% |
| | 9 months | +101.5% | 17.1% | 184 | 73% |
| | 6 months | +68.8% | 16.9% | 292 | 68% |
| Low Beta | 12 months | +94.0% | 21.6% | 264 | 63% |
| | 9 months | +100.0% | 25.0% | 340 | 56% |
| | 6 months | +117.4% | 26.3% | 588 | 59% |

A shorter window trades more, and costs are left out, which flatters it. At 12 months, the default Backtests of all five Screens and their results on 16 Trading Days are identical to before.

## Out of scope

- A 3 month window: about 60 daily returns is too few
- Combining windows in one ranking. A later way to do it for any Factor: rank by each window separately, then sort by the average of the three ranks
- Separate filters for each window
- Market Health

## Blocked by

- #0054
