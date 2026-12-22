---
status: ready
type: AFK
blocked_by: ["0026", "0028"]
---

# Averaged Sharpe Momentum screen

## What to build

A fourth Screen, `/screens/averaged-sharpe-momentum`, on the page and list from #0025. It ranks by Averaged Sharpe Return, so one old price spike counts for less than it does in Sharpe Based Momentum. Sharpe Based Momentum itself doesn't change, which keeps it comparable with momoindiascreener (#0027).

- **Filters.** The same as Sharpe Based Momentum (#0025), plus Circuit Hits 1y ≤ 20. Securities with a null Averaged Sharpe Return don't pass.
- **Ranking.** Averaged Sharpe Return, highest first, with ties broken by symbol.
- **Columns.** The same as Sharpe Based Momentum, plus Averaged Sharpe Return (after Absolute Return 1y) and Circuit Hits 1y (last).

Everything else (header, Trading Day selector, top N, row links, empty state) is the same as the other Screens.

## Acceptance criteria

- [ ] `/screens` lists all four Screens
- [ ] The page shows the top 30 and the passing count for the chosen Trading Day
- [ ] A Security with 20 Circuit Hits passes and one with 21 doesn't
- [ ] Data-access tests cover the Circuit Hit filter, the null case, and the ranking and tie-break
- [ ] The other three Screens' filters, ranking and columns are unchanged

## Blocked by

- #0026
- #0028
