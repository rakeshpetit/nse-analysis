---
status: ready
type: AFK
blocked_by: ["0025"]
---

# Low Volatility and Low Beta screens

## What to build

Two more Screens on the page and list from #0025, again using momoindiascreener's defaults. Everything else (header, columns, Trading Day selector, top N, row links, empty state) is the same as Sharpe Based Momentum.

| | Low Volatility (`/screens/low-volatility`) | Low Beta (`/screens/low-beta`) |
| --- | --- | --- |
| Series | EQ or BE | EQ only |
| Median Turnover 1y | ≥ ₹1 crore | ≥ ₹1 crore |
| Other filters | none | Adjusted close above MA 200 |
| Ranking | Volatility 1y, lowest first | Beta 1y, lowest first |

As before: Universe only, Securities with a null ranking Factor don't pass, and ties are broken by symbol.

## Acceptance criteria

- [ ] `/screens` lists all three Screens
- [ ] Each page shows its top 30 and passing count for the chosen Trading Day
- [ ] No ETF or liquid fund appears in Low Volatility
- [ ] A BE Security is in Low Volatility but never in Low Beta
- [ ] Data-access tests cover each Screen's filters and ranking direction

## Blocked by

- #0025
