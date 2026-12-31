---
status: ready
type: AFK
blocked_by: ["0060"]
---

# Record Corporate Actions and dividends in a Portfolio

## What to build

**Corporate Actions.** A split, bonus or consolidation changes the shares held without a trade. When an Adjustment Factor's ex-date falls while a Security is held, `/portfolio` suggests the change ("100 shares become 200, bonus 1:1, ex-date 12 Mar"). The user checks it against their demat and confirms it, corrects the quantity or dismisses it. Only then is it recorded as an event.

- Until it is dealt with, the Holding is marked, because its value and gain are wrong.
- Fractions of a share are not issued. The user can enter the cash received for one.
- Demergers and rights issues are pointed out but entered by hand: a demerger moves part of the cost to a new Security, and a rights issue is a choice to pay.

**The type of each action is missing from the database.** `adjusted.adjustment_factor` has only a combined ratio per Security and ex-date. Rights issues and demergers have factors too, but theirs change prices, not the number of shares held, so a suggestion can't be made from the ratio alone. The types are known only to the pipeline, from `reference/action-interpretations.csv`, `reference/corporate-actions/` and Review Decisions. This probably needs `build` to store them, with a migration. Settle how before starting.

**Dividends.** An optional entry: Security, date, amount received. They are paid to the bank, not the broker, so they count as profit and in the return but not in the Portfolio's cash. One that is reinvested is entered as money added.

## Acceptance criteria

- [ ] Tests cover a split, a bonus, a consolidation, two actions on one Holding, and shares bought on or after the ex-date, which don't change
- [ ] A rights issue or demerger never suggests a new quantity, including one with the same ex-date as a split or bonus
- [ ] A suggestion never changes anything until it is confirmed, and a dismissed one doesn't come back
- [ ] The total cost of a Holding is the same before and after a split or bonus
- [ ] A demerger entered by hand keeps the total cost across both Securities
- [ ] A dividend raises the profit and XIRR and leaves the cash as it was

## Out of scope

- Fetching dividends from NSE
- Mergers, beyond entering them by hand

## Blocked by

- #0060
