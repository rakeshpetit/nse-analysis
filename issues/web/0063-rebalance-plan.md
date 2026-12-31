---
status: ready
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

### To decide: when the month ends

The repo has no calendar of upcoming market holidays, so the app can't tell that today is the month's last Trading Day, or that the latest data is a day behind. The simplest answer is for the user to say when to make the plan, with the date of its data always shown. The user has not decided yet.

### Afterwards

- The plan is saved in the Portfolio file as it was shown, since later data fixes can change past ranks (ADR 0005).
- It is shown beside the trades actually entered, with an optional reason for each difference.
- A sale that couldn't be made stays listed until it is made or dismissed.
- The next plan starts from what is really held, not from the last plan.

## Acceptance criteria

- [ ] The user has chosen a Strategy (#0056)
- [ ] The user has decided how the app knows when to make the plan, and the plan shows the date of its data
- [ ] With the same Holdings, cash and prices, and no cash held back, the plan matches what the Backtest does that day
- [ ] Backtests give the same results as before
- [ ] Tests cover a first purchase, a sale with its replacement, a Trim, a sale still waiting from last month, a skipped purchase and added money with no empty place
- [ ] A saved plan doesn't change when the ranks behind it do
- [ ] Changing a default in code doesn't change a saved Strategy

## Out of scope

- Placing orders
- Topping up Holdings with new money: the user may add money occasionally but has no plans to
- Reminders

## Blocked by

- #0056
- #0061
