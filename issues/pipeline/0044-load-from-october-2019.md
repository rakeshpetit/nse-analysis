---
status: done
type: HITL
blocked_by: []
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

- [x] Every Trading Day from 2019-10-01 has Daily Bars and a Benchmark close, or is listed here with the reason
- [x] No Corporate Action description lacks an Action Interpretation
- [x] Adjusted Prices from September 2024 on are unchanged, or each change is explained here
- [x] The number of open review items is recorded here

## Decided so far

- The user approved the 168 price-affecting interpretations on 24 Dec 2026. 430 of the 477 bonuses, splits and rights issues of the period fit that day's price move within 8%.
- NSE's `faceVal` is today's, not the one on the ex-date. Four existing rights rows used it by mistake and are corrected: SIKKO 98, ABINFRA 37.5, DELPHIFX 191 and NARMADA 15.
- Rights issues the text can't settle become Review Decisions (`reject_action` and `add_action`), which can only be added once the period is loaded:
  - no price in the text, issued at ₹10: PATINTLOG (17 Feb 2021 and 28 Oct 2021), SIGMAADV (12 Jul 2021), TFL (4 Nov 2022)
  - text shared with a company whose price differs: HERITGFOOD (20 Jan 2023, ₹5), GATECH and GATECHDVR (16 Jul 2024, ₹1), VINNY (14 Aug 2024, ₹2)

## Result

- 3,719,206 Daily Bars. Every Trading Day has a Benchmark close.
- Adjusted Prices since September 2024 changed for four Securities: SIKKO, ABINFRA and DELPHIFX, whose rights issues used the wrong face value, and PRAXIS (by 0.5%). NARMADA's didn't, because its Review Decision overrides the text.
- No description lacks an interpretation, and no review items are open.

## Blocked by

None
