---
status: ready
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

## To settle when building

- Whether money that moves on a day does so at the NAV before that day's trades or after them. Before, for money added, seems right: it may be invested the same day.
- What happens when everything is taken out and money is added again later: no units are left to have a NAV.
- Entries dated on a day with no closes.

## Acceptance criteria

- [ ] Adding or taking out money never changes the NAV by itself
- [ ] With money added only once and none taken out, the NAV's return is the plain return
- [ ] The example above gives a NAV return of about −1%
- [ ] A split or bonus doesn't move the NAV, and a dividend raises it
- [ ] Tests cover money added and taken out at different times, everything taken out, and a Holding with no close for some days
- [ ] A day valued with an older close is not shown silently

## Out of scope

- Live prices
- Replacing XIRR

## Blocked by

- #0061, since a split or an unrecorded dividend would distort every day after it
