---
status: ready
type: AFK
blocked_by: ["0051"]
---

# Mark a Backtest's buys and sells on the company chart

## What to build

A stock opened from a Backtest charts the time one purchase was held, so other buys and sales of it,
and the price around them, are out of view. Mark a Backtest's buys and sales on the chart.

A Backtest is run on request and stored nowhere (ADR 0005), so decide how its trades in this
Security reach the company page.

## Acceptance criteria

- [ ] Each buy and sale of the Security in that Backtest is marked on its Trading Day
- [ ] A company page not opened from a Backtest has no markers

## Blocked by

- #0051
