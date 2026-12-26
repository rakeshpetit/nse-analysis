---
status: done
type: AFK
blocked_by: []
---

# Choose what sells a Holding in a Backtest

## What to build

Today a Holding is sold at a Rebalance when it ranks below the Exit Rank or fails any of the Screen's filters. Make the filters decide only what can be bought, and let the Backtest page choose what sells. Terms are in [GLOSSARY.md](../../GLOSSARY.md), "Backtests". This replaces the selling rules in #0040.

### What sells a Holding

Checked only at a Rebalance, on the values of the Trading Day before.

| Rule | Default | Optional |
| --- | --- | --- |
| Ranked below the Exit Rank | 50 | Yes, an empty field turns it off |
| No value to rank by | Sells | Only applies while there is an Exit Rank |
| Breaks an Exit Limit: a min or max on any value the Screen's page can filter by | None | Yes |
| Not above the exit moving average (50, 100 or 200 days) | None | Yes |
| Left the Universe | Sells | No |
| Stopped trading for good (#0047) | Sells at its last close | No |

- Every rule can be off. The Backtest then buys and holds, and still puts idle cash to work at each Rebalance.
- These no longer sell a Holding: failing an entry filter, moving to another Series, not trading on the ranking day, and having no value for an Exit Limit or the exit moving average.
- **Stopped trading for good** applies to every Holding, not only one already due to be sold.
- **Rank:** a Holding outside the Screen Result gets the place its Factor would take there, by the Screen's own order. If 30 passing Securities come before it, it is rank 31. Nobody else's rank changes. One that didn't trade on the ranking day has no rank.
- **A sale still waiting** at the next Rebalance is judged again on these rules. If the Holding didn't trade on the ranking day there is nothing new to judge, so it keeps waiting.

### Buying

Entry filters and ranks work as they do now. A Security that already breaks an Exit Limit or the exit moving average is skipped for the next ranked one, including when replacing a delayed sale. The month's notes list it as "already past an Exit Limit". Having no value doesn't skip it.

### Settings

- The Exit Rank and the new settings are in a collapsible "Exit rules" section of the Backtest page, which opens by itself when any Exit Limit or exit moving average is set. The Screen page doesn't change.
- Each Exit Limit shows the Screen's entry limit, as changed in the URL, beside it.
- "Same as entry" copies the entry limits and moving average into the exit fields once. Later entry changes don't alter the exits.
- All of it is in the URL (ADR 0006): `exitAboveMa`, and `exit` before a limit's own parameter, such as `exitMaxCircuitHits`. An absent `exitRank` means 50 and an empty one means none.
- An Exit Limit that isn't a number, or a min above its max, gets a message like the other settings.
- An Exit Limit on Market Cap doesn't move the earliest start date. Only an entry limit does.

### Results

- A sale's reason lists every rule it broke, such as "rank 63 · Circuit Hits 1y 24, max 20".
- The Held table marks a Holding that doesn't pass the Screen with the first filter it fails, such as "fails entry: Circuit Hits 1y 24, max 20".

Old bookmarks give different results, as their filters no longer sell.

## Acceptance criteria

- [x] With default settings, a Holding that fails an entry filter but ranks within the Exit Rank is kept, and marked
- [x] Tests cover: the rank of a Holding outside the Screen Result, at and just below the Exit Rank; no Exit Rank; every rule off; each kind of Exit Limit at and past its limit; no value for one; several rules broken at once
- [x] Tests cover a Holding that moves Series, misses the ranking day, leaves the Universe, or has no value to rank by, the last with and without an Exit Rank
- [x] Tests cover a Holding with no sale waiting that stops trading for good, and a waiting sale that is judged again
- [x] Tests cover a purchase skipped for an Exit Limit, at a Rebalance and when replacing a delayed sale
- [x] Each invalid exit setting shows its message instead of a result
- [x] "Same as entry" fills the exit fields from the entry limits, and the URL reproduces the run
- [x] Changed entry filters survive a run from the Backtest page, and exit settings survive "Reset to the fixed Screen"
- [x] Cash plus Holdings still always equals the value shown
- [x] The five default Backtests are recorded here before and after, with and without "Same as entry", and the load time after

## Result

The five default Backtests on the data to 24 Dec 2026, all from 1 Jan 2021 except Moderate Beta Momentum (2 Feb 2024):

| Screen | | Return | Worst fall | Trades | Sales at a profit |
| --- | --- | --- | --- | --- | --- |
| Sharpe Based Momentum | Before | +1051.7% | 34.6% | 670 | 49% |
| | Exit Rank only (new default) | +898.6% | 36.9% | 488 | 50% |
| | Same as entry | +1051.7% | 34.6% | 670 | 49% |
| Averaged Sharpe Momentum | Before | +595.1% | 33.8% | 780 | 42% |
| | Exit Rank only | +666.8% | 30.8% | 622 | 45% |
| | Same as entry | +595.1% | 33.8% | 780 | 42% |
| Low Volatility | Before | +93.5% | 18.0% | 130 | 76% |
| | Exit Rank only | +93.5% | 18.0% | 130 | 76% |
| | Same as entry | +93.5% | 18.0% | 130 | 76% |
| Low Beta | Before | +94.8% | 21.7% | 692 | 40% |
| | Exit Rank only | +94.0% | 21.6% | 264 | 63% |
| | Same as entry | +89.9% | 22.5% | 682 | 39% |
| Moderate Beta Momentum | Before | +83.4% | 35.2% | 410 | 35% |
| | Exit Rank only | +68.2% | 32.8% | 300 | 33% |
| | Same as entry | +80.1% | 34.4% | 400 | 35% |

"Same as entry" matches the old results except for the two EQ-only Screens, where a move to Series BE used to sell. Costs are left out, which flatters the rows with more trades.

**Load time:** the simulation takes 0.7 to 2.0s for each Screen, about the same as before. The page took 1.9 to 2.0s for Averaged Sharpe Momentum on a production build.

## Out of scope

- Daily or weekly exits
- Exits based on a Holding's own gain or loss

## Blocked by

None
