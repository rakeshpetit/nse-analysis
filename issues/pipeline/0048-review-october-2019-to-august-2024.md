---
status: done
type: HITL
blocked_by: []
---

# Review October 2019 to August 2024

Part of #0042, which has the decisions and the measurements behind them.

## What to build

Bring the older years to a reviewed state, as #0013 did for September 2024 onwards. About 850 large moves are expected, most of them in 2020.

- The agent drafts a Review Decision for every open item, with its evidence.
- The user goes through all demergers and the items of liquid Securities (Median Turnover of at least ₹1 crore) one by one, and approves the rest as a group.
- Most of the 2020 moves are probably real, because of the COVID crash and recovery. A move is only treated as a Corporate Action when there is evidence for one, and the unclear ones go to the user.

## Acceptance criteria

- [x] `yarn review` shows no open items
- [x] The user has approved the decisions, and they are committed
- [x] Adjusted charts of five randomly chosen Securities with Corporate Actions in the range show no unexplained breaks

## Result

- 349 Review Decisions for the period, which the user approved on 24 Dec 2026.
- The longer history showed 24 more breaks, all but one since September 2024 and mostly Securities that resumed trading. The user approved 25 more decisions for them. Added: SHEKHAWATI's 10:1 consolidation, GRAUWEIL's 1:1 bonus and LANCER's 2:1 bonus.
- 20 dismissals dated 2026-02-02 were removed: 2026-02-01 splits those moves in two.
- KESORAMIND, SHAREINDIA, VINNY, IMFA and COMPINFO were drawn at random. None has an unexplained break.
- For about a month, a year after a Security resumes trading, its 1y return is measured from its last close before the gap. This affects 14 Securities with a Median Turnover of at least ₹1 crore. Left as it is.

## Blocked by

None
