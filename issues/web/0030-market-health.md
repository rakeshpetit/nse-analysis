---
status: ready
type: AFK
blocked_by: ["0025", "0028"]
---

# Market Health page

## What to build

`/market-health`, linked from the home page, shows how broadly the market is rising or falling. It's information only: it never changes a Screen Result.

**Which Securities.** For each Trading Day, those in the Universe with Median Turnover 1y ≥ ₹1 crore on that day. A null Median Turnover doesn't qualify, so recent listings are left out.

**Measures**, each per Trading Day:

| Measure | Definition |
| --- | --- |
| % above MA 20, 50, 100, 200 | Share of Securities whose Adjusted close is above that average. Securities with a null average are left out of that percentage |
| Advances, declines | Number whose Adjusted close is above, or below, their previous Adjusted close. Unchanged Securities count as neither |
| % with a positive 1-year return | Share with Absolute Return 1y above 0. Securities with a null return are left out |

**Page.**

- The latest Trading Day's date, its number of Securities and the value of every measure, at the top.
- Three charts below: the four averages as lines, advances and declines, and the 1-year return percentage.
- 3M/6M/1Y ranges, working as on the company page (`?range=`, default 1Y, counted from the latest Trading Day).
- With no Factors yet, say "No Factors yet. Run `yarn build`".

The web derives the measures from the Factors when the page is asked for, as it does Screen Results (ADR 0005).

**Known limit.** The Universe uses NSE's equity list, and the oldest snapshot is from 2026-11-13. Companies delisted before then are missing from earlier days, so those days look slightly healthier than they were. Say so in `web/README.md`. It would need fixing before any backtesting.

## Acceptance criteria

- [ ] The home page links to `/market-health`
- [ ] The page shows the latest day's measures and three charts, and the ranges change all three
- [ ] Data-access tests (real Postgres) cover each measure, an unchanged Security, null averages and returns, and an illiquid Security and an ETF being left out
- [ ] A stock split does not count as a decline
- [ ] The page loads in under a second on the real database over the 1Y range
- [ ] `web/README.md` describes the page and its known limit

## Out of scope

- Market Health per NSE index (needs index constituents)
- Share of Securities near their all-time high (data only starts in September 2024)
- Using Market Health to filter or switch off a Screen

## Blocked by

- #0025
- #0028
