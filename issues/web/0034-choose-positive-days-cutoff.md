---
status: ready
type: HITL
blocked_by: ["0031", "0032", "0033"]
---

# Do the new filters help, and does Positive Days need a cutoff?

## What to build

A one-off comparison, not a feature. It answers two questions:

1. Did the top 30 of Moderate Beta Momentum (#0033) do better or worse afterwards than the top 30 of Averaged Sharpe Momentum (#0029)?
2. Within Moderate Beta Momentum, would a minimum Positive Days 1y have helped? Try 48, 50 and 52%.

- Take the first Trading Day of each month from October 2025, as long as enough later days exist. For each top 30, compute the Adjusted close return over the following 1 and 3 months.
- Report the median and the worst Security's return per list and month, how many Securities each cutoff removes, and Nifty 50's return over the same period.
- Say how a Security that stopped trading during the period was handled.

**This is a rough check, not a backtest.** It covers about a year and one market phase, the 3 month periods overlap, and companies delisted before 2026-11-13 are missing. Trading costs are ignored. Small differences mean nothing here, and "no cutoff" is a perfectly good answer.

Scripts and output stay in the scratchpad. Only the summary goes in this issue.

## Acceptance criteria

- [ ] Both questions are answered in this issue, with the numbers and limits behind them
- [ ] The user has decided on a cutoff, or on none
- [ ] If there is a cutoff, a follow-up issue adds it to Moderate Beta Momentum

## Blocked by

- #0031
- #0032
- #0033
