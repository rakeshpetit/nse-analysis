---
status: ready
type: HITL
blocked_by: ["0044", "0045"]
---

# Review October 2019 to August 2024

Part of #0042, which has the decisions and the measurements behind them.

## What to build

Bring the older years to a reviewed state, as #0013 did for September 2024 onwards. About 850 large moves are expected, most of them in 2020.

- The agent drafts a Review Decision for every open item, with its evidence.
- The user goes through all demergers and the items of liquid Securities (Median Turnover of at least ₹1 crore) one by one, and approves the rest as a group.
- Most of the 2020 moves are probably real, because of the COVID crash and recovery. A move is only treated as a Corporate Action when there is evidence for one, and the unclear ones go to the user.

## Acceptance criteria

- [ ] `yarn review` shows no open items
- [ ] The user has approved the decisions, and they are committed
- [ ] Adjusted charts of five randomly chosen Securities with Corporate Actions in the range show no unexplained breaks

## Blocked by

- #0044
- #0045
