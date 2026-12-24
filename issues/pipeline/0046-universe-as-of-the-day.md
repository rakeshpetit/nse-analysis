---
status: ready
type: HITL
blocked_by: ["0044", "0045"]
---

# Count companies that have since left NSE

Part of #0042, which has the decisions and the measurements behind them.

## What to build

The Universe on a day becomes every EQ or BE Security that was a listed company on that day (GLOSSARY.md), instead of those in the newest equity list.

- A Security that isn't in the equity list is a company if the PR Archives don't list it as an ETF and its ISIN is a company's.
- Its name comes from the price-data member.
- The list of added Securities is checked by hand once.
- Remove the "missing companies" limit from the READMEs and the Backtest page.

## Acceptance criteria

- [ ] HDFC and MINDTREE are in the Universe while they traded
- [ ] No ETF, fund or rights-entitlement ticker is in it
- [ ] No Security that was in the Universe drops out, or each one is explained here
- [ ] The user has checked the added Securities
- [ ] The effect on the five default Backtests from October 2025 is recorded here

## Blocked by

- #0044
- #0045
