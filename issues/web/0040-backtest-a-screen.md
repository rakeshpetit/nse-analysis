---
status: done
type: AFK
blocked_by: []
---

# Backtest a Screen between two dates

## What to build

A page that shows what would have happened if you had traded a Screen with a sum of money between two past dates: which Securities were held each month, every buy and sell and why, and the result against NIFTY 50. Terms are in [GLOSSARY.md](../../GLOSSARY.md), "Backtests".

Nothing is stored. The Backtest is recalculated from the pipeline's tables on each request (ADR 0004, 0005), and all its settings are in the URL (ADR 0006).

### Settings

The page is `/screens/<slug>/backtest`, linked from each Screen page. The link carries over the Screen's changed limits.

| Setting | Default | Rule |
| --- | --- | --- |
| Start date | The first Trading Day after the earliest one with Factors (3 Oct 2025 today) | Any date from the default on. A date that isn't a Trading Day means the next one |
| End date | The latest Trading Day | Any date on or after the start |
| Number of stocks | 20 | 1 to 50 |
| Exit Rank | 50 | Higher than the number of stocks |
| Seed | ₹20,00,000 | Above zero |

An invalid setting gets a message on the page that says what is wrong with it.

### Trading rules

#0053 has since changed what sells a Holding, and #0057 added an optional Trim Limit.

- **Ranks** always come from the Screen Result of the Trading Day before the trade, and trades are at the open.
- **First purchase**, on the start date: the best ranked Securities, with the seed split equally.
- **Rebalance**, on the first Trading Day of each later month, up to and including the end date:
  1. Sell each Holding ranked below the Exit Rank or not in the Screen Result. With an Exit Rank of 50, rank 50 stays and rank 51 is sold.
  2. Buy the best ranked Securities not already held, splitting all the cash equally across the empty places.
- Holdings that stay are never topped up, and are trimmed only when there is a Trim Limit (#0057).
- Only whole shares are bought. What is left over stays in cash and earns nothing.
- If too few Securities pass the Screen, the share of the places left empty stays in cash until the next purchase. It is not spread over the others.
- **A buy skips to the next ranked Security** when the Security is on a Locked Day above its previous close, has no Daily Bar that day, or costs more per share than the place's money.
- **A sale waits** when the Holding is on a Locked Day below its previous close or has no Daily Bar. It is made at the open of the first later Trading Day it can be. Its replacement is bought that same day, by the same buying rules, using that day's previous Screen Result. If it is still unsold at the next Rebalance, it is judged again on its new rank.
- On the end date, Holdings are valued at their last close and not sold.
- Trading costs, taxes and dividends are ignored. The Benchmark is a price index, so it leaves out dividends too.

### Prices and quantities

- Trades and values use unadjusted prices, so they match what would have been paid that day.
- On an ex-date, a Holding's quantity is multiplied by its Adjustment Factor. The gain is measured against what was paid in total, so a split doesn't change it. Rights issues and confirmed demergers work the same way, which can leave fractions of a share.
- A Holding that has stopped trading keeps its last close as its value and is marked as such.

### Page

- **Summary:** final value, return, NIFTY 50's return with the same seed over the same period (bought at the close before the start date, as only its closes are loaded), worst fall (the largest drop from a peak, on daily closes), number of trades, and the percentage of sales made at a profit.
- **Chart:** daily value of the Backtest against NIFTY 50.
- **Months:** oldest first, as a Backtest is for testing a Screen from its start, not for managing a portfolio. Only the first is expanded. It is labelled "First purchase", and a link in the summary jumps to it. Each heading gives the value, the month's return, NIFTY 50's return, how many were sold and bought, and the cash.
  - **Sold:** rank when bought and now, reason, buy date and price, sell price, quantity, gain in ₹ and %. The reason is the rank ("rank 63") or the filter it failed ("below MA 200").
  - **Bought:** rank, price, quantity, amount.
  - **Held**, right after that month's Rebalance: rank, buy date and price, quantity, value, share of the portfolio, gain so far.
  - **Notes:** skipped buys, delayed sales and their later replacements, and quantity changes ("quantity ×5 for a Corporate Action, 100 → 500 shares").
- **A short note** on the limits: the history is short and covers about one market phase, companies delisted before 2026-11-13 are missing so results look somewhat better than they were, and costs, taxes and dividends are ignored.

## Acceptance criteria

- [x] Each Screen page links to its Backtest, and changed limits carry over
- [x] The same URL gives the same Backtest, and nothing is written to the database
- [x] Each invalid setting shows its message instead of a result
- [x] Tests cover: a start mid-month and on a holiday; an end on a Rebalance day; ranks at and just below the Exit Rank; a Holding that leaves the Screen Result; too few Securities passing; a share dearer than its place's money; a skipped locked buy; a delayed sale with its replacement; a sale still waiting at the next Rebalance; a split while held; a Holding that stops trading
- [x] In every test, cash plus Holdings always equals the value shown, and cash is never negative
- [x] One month of a real Backtest, with at least one sale, is checked by hand against the Screen page and the Raw Files, and recorded here
- [x] The load time of the default Backtest, on a production build, is recorded here

## Result

Checked on the real database on 23 Dec 2026, with the default settings (3 Oct 2025 to 23 Dec 2026).

**By hand: Sharpe Based Momentum, 1 Dec 2025.** It sold AGIIL (rank 74), SRM (rank 71), APOLLO, GABRIEL and VIMTALABS (not in the Screen Result), and bought LTF, GRMOVER, KRISHANA, RBLBANK and ABCAPITAL (ranks 6, 10, 12, 14 and 15). The ranks match the Screen page for 28 Nov 2025, and all ten prices match the opens in `files/2025/DEC/01DEC2025.csv`.

**Every trade.** The gain on each of the 265 sales across the five Screens matches the one worked out separately from Adjusted opens. Replaying the trades and pricing what is left from Adjusted closes gives the same final value for all five.

| Screen | Return | Worst fall | Trades | Sales at a profit |
| --- | --- | --- | --- | --- |
| Sharpe Based Momentum | +102.6% | 13.4% | 128 | 39% |
| Averaged Sharpe Momentum | +71.6% | 14.3% | 156 | 37% |
| Moderate Beta Momentum | +70.1% | 13.8% | 148 | 33% |
| Low Beta | +9.0% | 14.8% | 158 | 22% |
| Low Volatility | +0.7% | 17.2% | 40 | 80% |
| NIFTY 50 | +2.8% | | | |

These cover one market phase and leave out costs, so they don't show that a Screen works.

**Load time**, production build: 0.67 to 0.80s for each Screen.

The type of a Corporate Action isn't in the database, only its Adjustment Factor, so the page says "quantity ×5" rather than "5:1 split".

## Out of scope

- History before October 2025
- Trading costs and taxes
- Saving or comparing Backtests

## Blocked by

None
