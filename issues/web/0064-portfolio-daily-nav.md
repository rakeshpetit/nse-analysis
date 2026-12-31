---
status: done
type: AFK
blocked_by: ["0061"]
---

# Track a Portfolio's daily NAV

## Why

XIRR (#0060) depends on when money was added. If ₹100 is added in January and ₹1,00,000 in December, and the second falls 1% in a day, XIRR is about −97% a year. The plain return would explain it, but is only shown in the first year.

A NAV, as a mutual fund has, leaves the timing of the money out. It shows how well the Portfolio itself was run, and can be compared with the NIFTY 50 directly.

## What to build

- **NAV:** starts at 100. Money added buys units at the NAV and money taken out sells them, so neither changes it. Only prices, costs and dividends do.
- **Worked out, never stored:** from the entries and each Trading Day's unadjusted closes, as Holdings and cash are (ADR 0008). A corrected entry corrects every NAV after it.
- **On `/portfolio`:** the latest NAV, its return since the start, and that return per year once a year has passed. XIRR stays, since it answers what the user's own money earned. The page says how the two differ.
- **Chart:** the NAV and the NIFTY 50, both starting at 100, reusing `app/MarketChart.tsx`.
- **Worst Drawdown** of the NAV, as a Backtest shows.

## Acceptance criteria

- [x] Adding or taking out money never changes the NAV by itself
- [x] With money added only once and none taken out, the NAV's return is the plain return
- [x] The example above gives a NAV return of about −1%
- [x] A split or bonus doesn't move the NAV, and a dividend raises it
- [x] Tests cover money added and taken out at different times, everything taken out, and a Holding with no close for some days
- [x] A day valued with an older close is not shown silently

## Decided while building

- Money added buys units at the NAV of the day before, so it shares in the whole of that day's price move. Money taken out sells units at that day's close, after its trades. Valuing at the time of the trade would need prices within the day.
- When everything is taken out the NAV stays where it was, and goes on from there when money is added again. Profit on days with no money in the Portfolio, such as a dividend paid after the last sale, can't be in the NAV, and the page says how much that is.
- An entry dated on a day with no closes counts on the next Trading Day. One dated after the latest prices waits for them, and the page says so.
- A dividend goes to the owner's bank, so it counts as earned and then taken out that day: it raises the NAV once, and is in no later day's value. Cash for a fraction of a share does the same.
- The chart starts on the Trading Day before money was first added, where both lines are 100, so the first day's costs show.
- A Holding with no close that day is valued as in #0060: at its last one, or at cost when it has none. The page lists those days.
- The return per year starts showing when the plain return stops, a year after the start.

## Out of scope

- Live prices
- Replacing XIRR

## Blocked by

- #0061, since a split or an unrecorded dividend would distort every day after it
