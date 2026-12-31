---
status: done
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

- [x] Tests cover a split, a bonus, a consolidation, two actions on one Holding, and shares bought on or after the ex-date, which don't change
- [x] A rights issue or demerger never suggests a new quantity, including one with the same ex-date as a split or bonus
- [x] A suggestion never changes anything until it is confirmed, and a dismissed one doesn't come back
- [x] The total cost of a Holding is the same before and after a split or bonus
- [x] A demerger entered by hand keeps the total cost across both Securities
- [x] A dividend raises the profit and XIRR and leaves the cash as it was

## Decided while building

- `build` fills a new table, `adjusted.corporate_action`: one row per action, with its type and, for a split, bonus or consolidation, what one share became. A demerger is in it even before a Review Decision confirms it, and a demerger or rights issue even if one rejects its factor.
- `review/decisions.csv` has a `type` column, required for `add_action`, as some of the actions added by hand are rights issues.
- An action is suggested once there are prices from its ex-date or later.
- Each type on an ex-date is confirmed or dismissed by itself, so a bonus can be recorded and the rights issue beside it dismissed. The split of an ex-date comes before its bonus. #0062 needs them apart, as tax gives bonus shares no cost.
- A later action of the same Security waits for the earlier one, which changes how many shares it applies to.
- An entry keeps the quantity before and after. If an earlier entry is corrected later, the change is applied in proportion and the page asks for it to be checked.
- Cash for a fraction of a share goes to the bank, so it is treated as a dividend is. The cost all stays with the shares left.
- For a demerger the user enters the shares received and the percentage of the cost that moves. One into several companies has an entry for each, and each percentage is of the whole cost. Recording the first ends the reminder, since the data doesn't say how many there are. The new shares count as bought when the old ones were.
- If a consolidation leaves no whole share, enter a sale for the cash received, the same amount as cash taken out, and dismiss the suggestion. If a demerger gives only cash, enter it as a dividend and dismiss it.
- A rights issue is pointed out but doesn't mark the Holding, whose value and gain are still right.
- Dividends don't change the Benchmark comparison: its money moves only with the Portfolio's cash.

## Out of scope

- Fetching dividends from NSE
- Mergers, beyond entering them by hand

## Blocked by

- #0060
