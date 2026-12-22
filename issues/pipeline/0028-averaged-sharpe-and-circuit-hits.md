---
status: done
type: AFK
blocked_by: ["0026"]
---

# Averaged Sharpe Return, Circuit Hits and shorter moving averages

## What to build

More Factors in the table from #0024, for the Averaged Sharpe Momentum Screen (#0029) and the Market Health page (#0030). They follow the same rules: Adjusted prices, every Trading Day from `FACTOR_START_DATE`, rebuilt from scratch by `build`.

| Factor | Definition |
| --- | --- |
| Sharpe Return 9m, 6m, 3m | As Sharpe Return 1y in #0024, over a 9, 6 or 3 month Lookback Window: that window's Absolute Return ÷ its annualised Volatility |
| Averaged Sharpe Return | (Sharpe Return 1y + 9m + 6m + 3m) ÷ 4. Null if any of the four is null |
| Circuit Hits 1y | Number of Circuit Hits in the 1y Lookback Window, upper and lower counted together |
| MA 20, MA 50, MA 100 | As MA 200: the simple mean of the last N Adjusted closes, null with fewer than N bars |

The "enough history" rule from #0024 applies to each window separately: a Daily Bar before the window starts, and one on at least 90% of its Trading Days.

**Circuit Hits.** `load` also stages the price-band member of each PR Archive, `bh<date>.csv` in any case (ddmmyy in older archives, ddmmyyyy in newer ones; 2024 files have an extra `INDEX FLAG` column, so read columns by name). A Security has a Circuit Hit on a Trading Day when all three hold:

1. NSE lists it, in Series EQ or BE.
2. It closed at that extreme: close = high for `H`, close = low for `L`.
3. The move from the previous close is within 0.12 percentage points of 2, 5, 10 or 20%. On an ex-date, both closes must be on the same share basis.

NSE's list isn't enough by itself. It counts touches, and some entries contradict the prices: on 2026-12-22 it lists LAURUSLABS as `L`, though the stock closed up 6.3% at its high. On that day, these three rules matched momoindiascreener's 1-year count exactly for 210 of the 242 stocks on its `/screens/55`, and within 1 for 236.

The member can be present but empty, as on 2026-01-12. That day adds no Circuit Hits, and `review` lists it as information, like the Trading Days with no Benchmark close.

## Acceptance criteria

- [x] Hand-computed fixtures check each new Factor, including the average of the four Sharpe Returns
- [x] A Security with a null Sharpe Return for any of the four windows has a null Averaged Sharpe Return
- [x] Circuit Hit tests cover: an upper hit, a lower hit, a touch that closed away from the limit, a listed `L` that closed at its high, a listed close at its extreme on a 6.3% move, and an ex-date
- [x] The price-band member is read for both date styles, with and without `INDEX FLAG`
- [x] `review` lists Trading Days whose price-band member is missing or empty
- [x] The Factors from #0024 are unchanged
- [x] Report the time the Factor step takes on the real database, before and after, in the PR or commit
- [x] `pipeline/README.md` documents the new Factors and the Circuit Hit rule

## Result

On the real database (22 Dec 2026): the Factor step takes about 26s, up from about 13s, since it now computes four windows instead of one. The latest day has 2,982 rows, 2,458 with a Circuit Hits count (max 88).

## Blocked by

- #0026
