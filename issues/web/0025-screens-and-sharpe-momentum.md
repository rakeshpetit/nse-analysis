---
status: done
type: AFK
blocked_by: ["0024"]
---

# Screens list and the Sharpe Based Momentum page

## What to build

The first Screen, modelled on momoindiascreener's "Sharpe Based Momentum" with its defaults. It reads the Factors from #0024. The Screen's definition (its filters, ranking Factor and direction) lives in `web/` code, so changing a filter needs no rebuild.

- **`/screens`.** A list of the Screens, only this one for now, each linking to its page. The home page gets a link to it.
- **`/screens/sharpe-momentum`.** The Screen Result for one Trading Day:
  - **Filters.** In the Universe; Series EQ or BE; Median Turnover 1y ≥ ₹1 crore; Absolute Return 1y ≥ 6.5%; Adjusted close above MA 200; Adjusted close at least 75% of the 52-week high. Securities with null 1y Factors don't pass.
  - **Ranking.** Sharpe Return 1y, highest first, with ties broken by symbol. Every passing Security is ranked, and the page shows the first N, where N is one shared constant set to 30. The 30 is presentation only, and pagination comes later.
  - **Header.** "Sharpe Based Momentum · 12 Nov 2026 · top 30 of 234 passing", with the total passing count.
  - **Columns** (momo's defaults, so pages can be checked side by side): rank, symbol and company name, Series, Market Cap (₹ crore, Indian grouping, using the most recent Issue Size on or before the day, the same rule as the Top 30 list), Absolute Return 1y, Sharpe Return 1y, Beta, Volatility 1y, MA 200, close. Each row links to the company page.
  - **Trading Day selector.** Every Trading Day that has Factors, newest first, defaulting to the latest. The day is in the URL (`?date=2026-11-13`). An unknown or out-of-range date gives a 404.
  - **Empty state.** With no Factors yet, say "No Factors yet. Run `yarn build`".

## Acceptance criteria

- [x] `/screens` lists Sharpe Based Momentum, and the home page links to `/screens`
- [x] The page shows the top 30 passing Securities for the latest Trading Day, with the count of all passers
- [x] `?date=` shows that Trading Day's Screen Result, and the selector moves between days
- [x] Data-access tests (real Postgres, as in #0019) cover each filter excluding a Security, the ranking and tie-break, the passing count, and Market Cap carry-forward on a past day
- [x] Changing the shared N from 30 to 50 changes only presentation, with no rebuild needed

## Out of scope / later

Parked from the momoindiascreener bucket list, not prioritised yet:

- Other averaged returns (e.g. Sharpe 12-6-3; 12-9-6-3 is #0029) and 12-minus-1 / 12-minus-2 month returns
- 1 month Sharpe Return, and 1, 3, 6 and 9 month Absolute Return and Volatility as columns or filters (3, 6 and 9 month Sharpe Returns are #0028)
- RSI factors
- Return ÷ Beta and Sharpe ÷ Beta
- % positive days filter
- Index Universes (Nifty 500, Total Market, …)
- Market cap and price range filters; cap on Beta or Volatility
- Screen builder: editable and saved Screens, a second and third sort Factor, "apply filters on top decile/top N", custom `A >= B` filters, column picker
- ETF screen (from the PR Archive's ETF member)
- Pagination, and Joined/Left markers between two days
- P/E (no data; NSE dropped the P/E member from the PR Archive after 2024)

## Result

On the real database (22 Dec 2026), 351 Securities pass on the latest Trading Day. 400 pass on
12 Nov 2026, well above momo's 234 quoted above; #0027 is where that gets explained.

## Blocked by

- #0024
