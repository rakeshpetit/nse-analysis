---
status: ready
type: HITL
blocked_by: ["0043"]
---

# Load from October 2019

Part of #0042, which has the decisions and the measurements behind them.

## What to build

- Set `START_DATE` to 2019-10-01 and fetch a Corporate Actions snapshot from that date.
- Make `load` read the older bhavcopies and PR Archives, whatever small differences their headers have.
- Interpret the new descriptions with `/interpret-corporate-actions`: about 1,691, of which about 178 look like they affect prices. The user reads the diff of the price-affecting ones.
- A symbol change now applies from October 2019. Check that a symbol NSE gave to another company since then doesn't join the two.
- Update `pipeline/README.md`.

`FACTOR_START_DATE` stays as it is until #0049.

## Acceptance criteria

- [ ] Every Trading Day from 2019-10-01 has Daily Bars and a Benchmark close, or is listed here with the reason
- [ ] No Corporate Action description lacks an Action Interpretation
- [ ] Adjusted Prices from September 2024 on are unchanged, or each change is explained here
- [ ] The number of open review items is recorded here

## Blocked by

- #0043
