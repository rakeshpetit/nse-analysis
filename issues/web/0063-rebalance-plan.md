---
status: done
type: HITL
blocked_by: ["0056", "0061"]
---

# Show a Portfolio's monthly Rebalance Plan

## What to build

Tell the user what their Strategy calls for each month, and keep a record of what they did about it. It never sends anything to a broker.

### The Strategy

- The Portfolio's Strategy is set by pasting a Backtest link. Every setting is saved in full, including those the link leaves out because they are the default, so changing a default in code doesn't change it (ADR 0006). The dates and seed are ignored.
- Each change is a new entry with the date it takes effect, so past plans show the rules they used.

### The plan

- It follows the Backtest's rules (#0040, #0053, #0057), reusing `app/backtest.ts` rather than copying them, but starts from the Portfolio's real Holdings and cash.
- It is made after `yarn daily` on the month's last Trading Day, to trade the next morning. The first purchase can follow any Trading Day. Nothing calls for a sale between Rebalances.
- It warns when the latest data isn't from the last Trading Day, or a Corporate Action is waiting to be confirmed (#0061).
- Sales and Trims come first, then purchases. Quantities use the last close, and 1% of the cash is held back for costs and price moves. Once the actual sales are entered, the purchase quantities are worked out again.
- The next few ranked Securities are listed too, for when one can't be bought.
- Money added waits as cash for an empty place, as in a Backtest, and idle cash is shown. Existing Holdings aren't topped up. Money taken out uses cash first, and the user chooses what to sell if that isn't enough.

### When the month ends

The repo has no calendar of upcoming market holidays, so the app can't tell that today is the month's last Trading Day, or that the latest data is a day behind. Decided with the user on 31 Dec 2026: they press a button to make a plan, and the date of its data is always shown. The page warns when the data is older than the last weekday whose market hours are over, or when the month has weekdays left, and says that those may be holidays.

### Added while building

- There are two kinds of plan. A Rebalance is the monthly one. One for empty places, between Rebalances, judges no Holding: it repeats the sales still waiting and buys for the empty places. It is for a sale made late, or a first purchase that wasn't finished.
- "Won't do" beside a sale stops it waiting. Beside a purchase or a next ranked Security, it brings in the next ranked Security.
- A Holding that didn't trade on the day of the data can still be on the list of sales, but the purchases don't count on its money or its place. This includes one that stopped trading for good, which a Backtest sells at its last close: that money may never come.
- A link with a setting the app doesn't know is refused, since a Backtest ignores it.

### Limits

- A plan can't know about Locked Days, or a split or bonus with its ex-date on the morning of the trades. Check the quantity against the price before ordering.
- Once there are newer prices, the purchases left are no longer worked out from an old plan. Make a new one.

### Afterwards

- The plan is saved in the Portfolio file as it was shown, since later data fixes can change past ranks (ADR 0005).
- It is shown beside the trades actually entered, with an optional reason for each difference.
- A sale that couldn't be made stays listed until it is made or dismissed.
- The next plan starts from what is really held, not from the last plan.

## Acceptance criteria

- [x] The user has chosen a Strategy (#0056)
- [x] The user has decided how the app knows when to make the plan, and the plan shows the date of its data
- [x] With the same Holdings, cash and prices, and no cash held back, the plan matches what the Backtest does that day, except for a Holding that stopped trading for good (see above). Also checked on real data with the chosen Strategy: all 27 Rebalances since January 2023 that had no Locked Day, change of quantity, late sale or stopped Holding match
- [x] Backtests give the same results as before
- [x] Tests cover a first purchase, a sale with its replacement, a Trim, a sale still waiting from last month, a skipped purchase and added money with no empty place
- [x] A saved plan doesn't change when the ranks behind it do
- [x] Changing a default in code doesn't change a saved Strategy

## Out of scope

- Placing orders
- Topping up Holdings with new money: the user may add money occasionally but has no plans to
- Reminders

## Blocked by

- #0056
- #0061
