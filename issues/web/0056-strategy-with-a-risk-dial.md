---
status: in-progress
type: HITL
blocked_by: []
---

# Find a Strategy that works outside a bull market, with a risk dial

## What to build

A one-off study, not a feature. Sharpe Based Momentum backtests very well. Is that luck with a bull market, and can its Drawdown be brought near the Nifty 50's?

Decided with the user on 27 Dec 2026:

- Risk is the worst Drawdown. The limit is the Nifty 50's over the same dates plus 5 points.
- The Strategy is all equity. A fixed cash share is out, but a market rule that moves to cash is allowed.
- One round of trades a month, 15 to 30 stocks, ₹20 lakh. Costs and taxes are left out for now.
- Settings are chosen on January 2021 to September 2024, and judged by each filter's average effect over many combinations. The finalists then run once on October 2024 onwards, with no re-tuning if they fail.

## Result

Run on 27 Dec 2026, data to 24 Dec 2026.

**The stock picking held up after the bull market. The Drawdown limit was not met.** A cap on Volatility 1y works as a risk dial, but a weaker one than the first period suggested.

### Finalists

Fixed before October 2024 onwards was looked at: Sharpe Based Momentum's own filters, ranked by Sharpe Return 1y, 25 stocks, Exit Rank 50, and a max Volatility 1y both to buy and as an Exit Limit. Returns are per year, and DD is the worst Drawdown.

| | Jan 2021 to Sep 2024 | DD | Oct 2024 onwards | DD | Whole period | DD | 12-month runs at a loss |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Today's default (20 stocks, no cap) | 53.5% | 36.9% | 30.1% | 28.8% | 46.9% | 36.9% | 20% |
| High risk: cap 60% | 63.3% | 26.3% | 26.3% | 30.3% | 47.5% | 31.2% | 17% |
| Medium: cap 45% | 44.3% | 21.8% | 14.2% | 26.3% | 32.0% | 29.0% | 8% |
| Low: cap 40% | 41.7% | 17.7% | 8.4% | 26.4% | 28.9% | 25.7% | 10% |
| Nifty 50 | 17.8% | 17.2% | -0.9% | 15.6% | 10.4% | 17.2% | |

- Low and medium passed the limit in the first period (22.2%) and failed it in the second (20.6%).
- The 12-month runs start in each month from January 2021 to December 2025.
- Trading on the 6th, 11th or 16th Trading Day of the month instead of the 1st gives similar results.
- To repeat one: `/screens/sharpe-momentum/backtest?maxVolatility=40&exitMaxVolatility=40&stocks=25`.

### Is it luck?

3,000 random combinations of the ranking, filters, number of stocks, Exit Rank and market rule, run on both periods:

- After October 2024, 99.8% of the 977 without a market rule made money and all beat the average liquid stock, which lost 11%.
- Fine-tuning did not carry over. Among those 977, return divided by Drawdown in one period says almost nothing about the other (rank correlation 0.08). For return alone it is 0.57, and for Drawdown 0.65.

### What reduced the Drawdown

- **The Volatility cap**, in both periods. Without a market rule, the average Drawdown after October 2024 went from 30% with no cap to 23% at 35%, and the return from 22% to 9% a year.
- **Beta, Circuit Hits, moving average and Distance from 52-week High** barely mattered.

### What didn't work

- **Selling everything while the Nifty 50 is below its 200-day average**, checked weekly. It kept the Drawdown down (17.8% after October 2024 with the 40% cap) but lost 10% there, where the same Strategy without it made 20%. It switched often in 2025 and spent about half the period in cash.
- **Only stopping purchases** below that average: a lower return, and no lower Drawdown after October 2024 (26.8% against 26.3% at the 45% cap).
- **A market rule based on how many Securities are above their 200-day average**: unreliable in a rough first check, and not taken further.

### Why the limit was missed

The Nifty 50 is 50 large companies, and these Screens pick from every liquid one. On month-end values the average liquid stock fell 29% after October 2024 and the Nifty 50 fell 15%.

### Limits

- Six years, one large fall in smaller companies, and no Backtest through the 2020 crash.
- October 2024 onwards has now been used, so it can't be a clean test of another idea.
- No costs, taxes, dividends or interest on cash. The capped versions trade more: 783 trades at 40%, against 488 today.
- The market rule isn't in the app. It ran in a scratch copy of the engine, which matched the app exactly without it.

### Fewer trades

Asked for after the finalists ran, so both periods had been seen by then. 648 runs varied the cap (40, 45, 60%), the number of stocks (15, 20, 25), the Exit Rank (50, 75, 100, none), whether breaking the cap sells (at the cap, 10 points above it, never), and a Rebalance every 1, 2 or 3 months. A trade is one buy or one sell.

| Change | Trades | Return per year | Drawdown |
| --- | --- | --- | --- |
| Use the cap only to buy, not as an Exit Limit | 315 to 255 | 29.6% to 30.2% | 27.0% to 27.8% |
| Exit Rank 50 to 75 | 420 to 352 | 35.1% to 34.8% | 28.3% to 27.8% |
| Exit Rank 50 to 100 | 420 to 311 | 35.1% to 33.1% | 28.3% to 28.2% |
| 25 stocks to 15 | 355 to 199 | 28.4% to 30.8% | 27.5% to 28.1% |
| Rebalance every 3 months, not 1 | 317 to 260 | 30.9% to 28.4% | 27.7% to 27.6% |
| No Exit Rank, not 50 | 420 to 25 | 35.1% to 14.3% | 28.3% to 25.9% |

These are averages over all the other settings, for the whole period. The rows that don't change the Exit Rank include the runs without one, which lowers them.

Monthly, 20 stocks, Exit Rank 75, and the cap only used to buy:

| Cap | Trades | Whole period | DD | Jan 2021 to Sep 2024 | DD | Oct 2024 onwards | DD |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 40% | 330 | 34.2% | 25.6% | 35.8% | 22.9% | 24.6% | 23.8% |
| 45% | 334 | 42.1% | 26.1% | 44.0% | 21.3% | 31.9% | 26.9% |
| 60% | 400 | 42.9% | 30.0% | 52.7% | 26.0% | 28.4% | 30.3% |

At 45%, the first period matches the finalist with 25 stocks and 793 trades (44.3%, 21.8%), and the second is better. At 40% the first period is worse than its finalist (41.7%, 17.7%), so that gain rests on the second period alone.

### Recommendation (the agent's, not a decision)

Cap 45% to buy only, 20 stocks, Exit Rank 75, monthly, and no market rule: `/screens/sharpe-momentum/backtest?maxVolatility=45&stocks=20&exitRank=75`. Expect falls of 25 to 30%. It still misses the Drawdown limit after October 2024, and was chosen with both periods in view.

### The user's current leaning

On 31 Dec 2026 the user leaned towards `/screens/sharpe-momentum/backtest?minAbsoluteReturn=&maxVolatility=60&maxCircuitHits=4&minMedianTurnoverCr=5&maxBelow52wHigh=&trimLimit=10&aboveMa=&exitRank=75&exitMaxVolatility=65&exitMaxBelow52wHigh=35`, but has not decided. On data to that day, beside the recommendation above:

| | Period | Return | DD | Trades | Largest Holding |
| --- | --- | --- | --- | --- | --- |
| Leaning | From Jan 2021 | 562% | 33.5% | 421 | 13.9% |
| | Jan 2021 to Sep 2024 | 408% | 26.7% | 240 | 12.7% |
| | From Oct 2024 | 37% | 31.9% | 190 | 14.1% |
| | 2026 only | 32% | 13.7% | 82 | 12.0% |
| Recommendation | From Jan 2021 | 543% | 26.1% | 334 | 36.6% |
| | From Oct 2024 | 56% | 27.0% | 130 | 23.3% |

## Acceptance criteria

- [x] The finalists are fixed before October 2024 onwards is used
- [x] Results, limits and what didn't work are recorded here
- [ ] The user has chosen a risk level, or none

## Blocked by

None
