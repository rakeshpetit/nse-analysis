---
status: done
type: HITL
blocked_by: ["0026", "0029"]
---

# Check the Screens against momoindiascreener

## What to build

A one-off comparison, not a feature. Its job is to confirm that our Factor definitions match momoindiascreener's closely enough to trust the screens, or to explain where and why they differ.

- Wait for a Trading Day where our latest Trading Day equals momo's. Their public screen pages (`/screens/1`, `/2`, `/3`) embed the full result list as JSON in the page.
- For each Screen, compare:
  - **The passing count** against momo's, e.g. 234 for Sharpe Based Momentum on 12 Nov 2026.
  - **Overlap of the top 30.**
  - **Per-symbol values** for every Security in both lists: Absolute Return 1y, Volatility 1y, Sharpe Return 1y, Beta, MA 200.
- For a sample of about 20 Securities from Averaged Sharpe Momentum (#0029), compare the Sharpe Return 1y, 9m, 6m and 3m and Circuit Hits 1y with momo's stock pages (`/instruments/<symbol>`). Market Health (#0030) isn't compared: theirs is per index.
- There's no numeric pass mark. Values should be close: roughly within 1% on return, and a few hundredths or points on Beta and Volatility. Each *systematic* gap gets an explanation, and is then fixed (a new issue) or recorded as a known difference in `pipeline/README.md`. Likely causes:
  - their missing days counted as 0
  - their Beta benchmark or return frequency
  - 52-week high from closes rather than intraday highs
  - their liquidity filter meaning something other than Median Turnover
  - Securities in their Universe but not ours (or the reverse)
- Momo's data stays in the scratchpad and is not committed.

Known difference, to record in `pipeline/README.md`: momo's Sharpe Based Momentum only considers Nifty Total Market stocks, while our Universe is every EQ/BE company in NSE's equity list. Compare passing counts and top 30 with that in mind.

Already known (12 Nov 2026): momo's "Sharpe return" is Absolute Return ÷ Volatility with no risk-free rate. For example, CUPID: 568.17 / 58.29 = 9.75.

Seen while building #0024: for that day ours is 588.54 / 58.54 = 10.05. Our window starts on 12 Nov 2025 (close 55.886); momo's return matches a start on 13 Nov 2025 (close 57.592 gives 568.15).

## Acceptance criteria

- [x] The three Screens from #0025 and #0026 compared on one shared Trading Day
- [x] Sharpe Returns and Circuit Hits compared for the sample
- [x] The findings summary is written up in this issue: counts, overlap and per-Factor gaps
- [x] Every systematic gap either has a follow-up issue or a documented known difference

## Findings

Compared on Trading Day 23 Dec 2026. Our definitions match closely enough to trust the Screens. Closes are identical for all 1,383 Securities on their three pages.

### Screens

| Screen | momo passing | ours | in both | top 30 overlap |
| --- | --- | --- | --- | --- |
| Sharpe Based Momentum | 213 | 353 | 205 | 22 |
| Sharpe Based Momentum, ours limited to Nifty Total Market | 213 | 207 | 205 | 30 |
| Low Volatility | 1,383 | 1,374 | 1,374 | 28 |
| Low Beta | 546 | 526 | 524 | 28 |

- **Sharpe Based Momentum.** 146 of our 148 extra passers aren't in Nifty Total Market. The other two are WESTLIFE (their 1y return is under 6.5%) and HEGAM (demerger). The 8 they pass and we don't all miss our 6.5% return filter.
- **Low Volatility.** The 9 they pass and we don't have no 1y Factors for us.
- **Low Beta.** Of the 22 they pass and we don't, 17 fail our MA 200 filter and 5 have no 1y Factors for us. Our 2 extras are TRIVENI and HEGAM, both demerged.

### Per Factor

Ours as built, against theirs, for every Security on their three pages:

| Factor | typical gap (median) | 90th percentile |
| --- | --- | --- |
| Absolute Return 1y (% of theirs) | 5.5% | 36% |
| Sharpe Return 1y | 0.035 | 0.10 |
| Volatility 1y | 0.18 points | 0.38 points |
| Beta | 0.017 | 0.048 |
| MA 200 | 0.13% | 0.94% |

The return and MA 200 gaps are systematic:

- **Dividends.** They adjust past prices for dividends. Recomputing ours that way, with their 1y start, matches 949 of 972 dividend payers on return (none before) and 956 of 974 on MA 200 (28 before).
- **1y start.** They start at the close of 24 Dec 2025, we at 23 Dec 2025.
- **Volatility.** √250 against our √252 (inferred). With their method 1,300 of 1,374 are within 0.5 points. The other 74 are unexplained.
- **52-week high.** Both use intraday highs: exact for all 22 sampled.
- **Median Turnover.** Same meaning: exact for 17 of 22 sampled, worst 2.5% apart.
- **Demergers.** We adjust, they don't (VEDL, VERANDA, BHAGYANGR, INDIAGLYCO and others).
- **History.** They use SME and BZ days and give 1y values on less than a year.
- **Their error.** ZFCVINDIA's 5:1 bonus on 24 Jun 2026 is divided by 5, not 6.

Beta is within the tolerance above, so its cause wasn't pursued.

### Sample from Averaged Sharpe Momentum

22 Securities. With their dividend adjustment, start dates and √250:

| Factor | exact (within 0.01) | largest gap |
| --- | --- | --- |
| Sharpe Return 1y | 17 | 0.11 |
| Sharpe Return 9m | 22 | 0.01 |
| Sharpe Return 6m | 22 | 0.005 |
| Sharpe Return 3m | 21 | 0.012 |

Circuit Hits 1y matched exactly for 16 of 22. Across 163 stock pages and five windows, their counts fit "any close that moved within 0.01 points of 5, 10 or 20%" in 782 of 815 cases, and our rule in 684. Their rule counts closes that weren't at the day's extreme and misses real limit closes rounded to the tick, so ours stays. Two faults on our side turned up: #0032.

### Decisions

- Keep price-only returns, our 1y start, √252 and demerger adjustment. Recorded in `pipeline/README.md`.
- Fix the missed Circuit Hits: #0032.
- `fetch` can't download corporate actions any more: #0033.

## Blocked by

- #0026
- #0029
