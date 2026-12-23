---
status: done
type: AFK
blocked_by: []
---

# Choose the moving average filter

## What to build

The "close above MA 200" rule is fixed in code and shown nowhere. Make it a "Close above" dropdown: None, MA 200, MA 100 or MA 50, in the Screen page's Filters panel and in the Backtest's settings.

It starts at the Screen's own (MA 200, or None for Low Volatility). A change goes in the URL as `?aboveMa=` ([ADR 0006](../../docs/adr/0006-custom-filters-live-in-the-url.md)): empty means no moving average filter, and any other value than 200, 100 or 50 is a 404.

## Acceptance criteria

- [x] Both pages show the Screen's own choice and can change it
- [x] A changed choice carries between a Screen and its Backtest
- [x] A Backtest sale's reason names the chosen average, e.g. "not above MA 50"

## Out of scope

- MA 150, which the pipeline doesn't compute
