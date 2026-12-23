---
status: ready
type: AFK
blocked_by: ["0029"]
---

# Moderate Beta Momentum screen

## What to build

A fifth Screen, `/screens/moderate-beta-momentum`. It is Averaged Sharpe Momentum (#0029) narrowed to Securities that are easier to hold, with limits taken from momoindiascreener's "Viraj's Momentum Screen" (`/screens/55`). The other four Screens keep their filters, so Sharpe Based Momentum stays comparable with momo (#0027) and any difference from Averaged Sharpe Momentum comes only from the new filters.

- **Filters.** Every filter of Averaged Sharpe Momentum, with these changes:
  - Series EQ only. BE is trade-to-trade, so there is no intraday exit.
  - Beta 1y ≤ 1.25
  - Market Cap ≥ ₹900 crore, using the same Market Cap the page shows
- **Ranking and columns.** The same as Averaged Sharpe Momentum.
- **Missing values.** A Security with no Beta or no Market Cap doesn't pass. If it passes every other filter, the page names it above the table, because the gap is probably a data bug: "Left out because Beta or Market Cap is missing: ABC, XYZ". With none, the line isn't shown. One missing a value and failing another filter isn't named.

There is no price floor, though momo's screen has one (₹90). A low price alone doesn't make a stock worse, and Median Turnover already covers liquidity.

**Expected size.** On 22 Dec 2026, of the 346 Securities passing Averaged Sharpe Momentum, 41 have a Beta above 1.25, 6 a Market Cap below ₹900 crore, and 5 are in BE. In the top 30 the new filters should remove BLISSGVS, KABRAEXTRU, KAPSTON and ICIL. On three days sampled, no liquid EQ Security with an Averaged Sharpe Return was missing Beta or Market Cap, so the line should normally be hidden.

## Acceptance criteria

- [ ] `/screens` lists all five Screens
- [ ] A Security with a Beta of exactly 1.25, or a Market Cap of exactly ₹900 crore, passes
- [ ] A BE Security doesn't pass
- [ ] A Security missing Beta or Market Cap doesn't pass, and is named on the page only if it passes every other filter
- [ ] Data-access tests cover the above on the latest and a past Trading Day
- [ ] The other four Screens' filters, ranking and passing counts are unchanged

## Blocked by

- #0029
