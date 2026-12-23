---
status: done
type: HITL
blocked_by: ["0031", "0032", "0033"]
---

# Do the new filters help, and does Positive Days need a cutoff?

## What to build

A one-off comparison, not a feature. It answers two questions:

1. Did the top 30 of Moderate Beta Momentum (#0033) do better or worse afterwards than the top 30 of Averaged Sharpe Momentum (#0029)?
2. Within Moderate Beta Momentum, would a minimum Positive Days 1y have helped? Try 48, 50 and 52%.

- Take the first Trading Day of each month from October 2025, as long as enough later days exist. For each top 30, compute the Adjusted close return over the following 1 and 3 months.
- Report the median and the worst Security's return per list and month, how many Securities each cutoff removes, and Nifty 50's return over the same period.
- Say how a Security that stopped trading during the period was handled.

**This is a rough check, not a backtest.** It covers about a year and one market phase, the 3 month periods overlap, and companies delisted before 2026-11-13 are missing. Trading costs are ignored. Small differences mean nothing here, and "no cutoff" is a perfectly good answer.

Scripts and output stay in the scratchpad. Only the summary goes in this issue.

## Result

**Decided on 2026-12-23: no cutoff.** Positive Days 1y stays information only. Run on 2026-12-23, data to that day.

### Method

- Lists are `screenResult`'s own Screen Results from the local database, ranked on the first Trading Day of each month. A cutoff is "Positive Days 1y at least X", applied to the whole Moderate Beta Momentum result before taking the top 30, so the next-ranked Securities move up.
- Return is Adjusted close, from the ranking day's close to the close on the first Trading Day 1 or 3 months later. Price only, equal weight.
- 1 month: 14 months, Oct 2025 to Nov 2026. 3 months: 12, Oct 2025 to Sep 2026. Every sample day has Factors.
- **Stopped Securities:** the rule was to take the last EQ or BE close on or before the exit day. It was never needed: every pick had a bar on its exit day.

### 1. Moderate Beta Momentum against Averaged Sharpe Momentum

**No difference that this data can show.** The two top 30s share 14 to 22 names (18 on average).

| Average across months, % | 1m Averaged | 1m Moderate | 3m Averaged | 3m Moderate |
|---|---|---|---|---|
| Median Security | +1.6 | +1.8 | +3.1 | +3.0 |
| Mean of the 30 | +2.9 | +2.9 | +8.2 | +7.4 |
| Worst Security | -20.6 | -19.5 | -31.1 | -31.7 |
| Nifty 50 | +0.4 | +0.4 | -1.5 | -1.5 |

- Moderate's median was higher in 8 of 14 months over 1 month, and in 7 of 12 over 3 months.
- The monthly gap in medians (1 month) averaged +0.2 points with a standard deviation of 2.8 (range -6.1 to +4.1).
- The single worst return was -28.7% for both over 1 month; over 3 months -42.1% Averaged, -49.5% Moderate.
- Chaining the 14 monthly means: Averaged +45%, Moderate +46%, Nifty 50 +4% (no costs).

### 2. A minimum Positive Days 1y

**No sign that any of 48, 50 or 52% would have helped; 50 and 52% did worse, mostly over 3 months.**

| Against no cutoff | ≥48% | ≥50% | ≥52% |
|---|---|---|---|
| Removed from the whole result | 30% | 54% | 77% |
| Removed from the top 30, per month | 2.4 (0 to 7) | 6.5 (2 to 10) | 14.1 (6 to 20) |
| 1m median, average gap in points | +0.1 | -0.5 | 0.0 |
| 1m mean, average gap | -0.2 | -1.1 | -0.9 |
| 1m worst Security, average gap | +0.1 | -1.7 | -0.1 |
| 3m median, average gap | -0.7 | -1.4 | -2.7 |
| 3m mean, average gap | -1.2 | -3.2 | -3.0 |
| 3m worst Security, average gap | +1.0 | -4.2 | -1.6 |
| Months with a higher 3m median (of 12; the rest lower or equal) | 1 | 2 | 2 |
| Chained monthly means (no cutoff: +46%) | +43% | +26% | +30% |

- The top-30 names a cutoff would have dropped were not clearly worse than the ones kept. Median 1 month return, dropped against kept: +5.6 against +2.0% (48%), +3.3 against +2.0% (50%), +2.0 against +3.0% (52%). Over 3 months the dropped ones had the higher median at all three. A slightly larger share of the dropped ones fell more than 15% in a month (8 to 9% against 7%).
- ≥52% left only 22 Securities in Oct 2025.

### Recommendation (the agent's, not a decision)

Add no cutoff. Keep showing Positive Days 1y as information. If one is wanted anyway, 48% changes the least, but nothing here says it helps.

### Limits

- One year, one market phase. The 3 month periods overlap; using only the four that don't (Oct, Jan, Apr, Jul) Moderate trails Averaged (median -2.0 points, 2 of 4 higher) and every cutoff trails no cutoff, but four periods prove nothing.
- Companies delisted before 2026-11-13 are missing, which is also why no pick stopped trading. On the seven sample days checked (every other month), up to 4 such Securities would have passed the Averaged Sharpe filters in series EQ; whether they would have made a top 30 was not checked.
- Entry is at the close the ranking is computed from, which could not be traded in practice. No costs, taxes or slippage. Dividends are not counted.
- Four demergers NSE lists are unconfirmed, so unadjusted (DALMIASUG, HINDUNILVR, GENUSPOWER, INOXGREEN). No pick was held across their ex-dates, but their Factors can include the unadjusted move.
- Checks: every return was recomputed from unadjusted Daily Bars and Adjustment Factors and matched; TATAINVEST (10:1 split), AGIIL (5:1 split) and GRMOVER (2:1 bonus) were checked by hand against the Raw Files.

### 1 month, median / worst Security, %

A number in brackets is a list shorter than 30.

| Month | Nifty 50 | Averaged | Moderate | ≥48% | ≥50% | ≥52% |
|---|---|---|---|---|---|---|
| 2025-10-01 | +3.7 | -0.7 / -24.5 | +3.4 / -24.5 | +3.4 / -24.5 | +2.3 / -24.5 | +3.0 / -14.6 (22) |
| 2025-11-03 | +1.6 | -2.1 / -22.3 | -0.7 / -27.0 | -0.7 / -17.3 | -0.5 / -19.4 | +0.3 / -12.5 |
| 2025-12-01 | -0.1 | +2.6 / -15.0 | +2.1 / -11.3 | +2.1 / -11.3 | +2.1 / -11.3 | +1.1 / -16.7 |
| 2026-01-01 | -4.0 | -7.3 / -22.3 | -5.8 / -22.3 | -5.8 / -22.3 | -5.8 / -22.3 | -5.3 / -22.3 |
| 2026-02-02 | -0.9 | +4.8 / -16.3 | +6.7 / -7.3 | +7.0 / -13.2 | +6.7 / -36.3 | +7.0 / -36.3 |
| 2026-03-02 | -8.8 | -6.1 / -28.7 | -9.5 / -28.7 | -9.5 / -28.7 | -11.5 / -28.7 | -11.5 / -28.7 |
| 2026-04-01 | +6.3 | +15.3 / -9.8 | +9.2 / -9.8 | +12.3 / -9.8 | +9.9 / -9.8 | +10.6 / -6.5 |
| 2026-05-04 | -3.1 | +5.9 / -26.8 | +7.4 / -26.8 | +7.4 / -26.8 | +6.9 / -12.3 | +5.9 / -11.9 |
| 2026-06-01 | +2.7 | +8.0 / -22.9 | +5.7 / -22.9 | +3.9 / -22.9 | +8.0 / -22.9 | +3.9 / -22.9 |
| 2026-07-01 | +3.2 | -0.4 / -22.8 | +2.5 / -26.9 | +1.4 / -21.7 | -1.2 / -34.7 | +4.3 / -34.7 |
| 2026-08-03 | -2.9 | +1.6 / -16.1 | +3.2 / -8.8 | +3.2 / -8.8 | +2.9 / -9.9 | +0.7 / -9.9 |
| 2026-09-01 | -6.8 | +2.0 / -18.5 | +1.7 / -18.5 | +1.7 / -18.5 | -0.2 / -18.5 | -2.1 / -18.7 |
| 2026-10-01 | +4.5 | -6.9 / -24.9 | -9.2 / -24.9 | -6.7 / -24.9 | -6.7 / -24.9 | +1.7 / -24.9 |
| 2026-11-02 | +10.5 | +6.2 / -17.7 | +8.5 / -13.5 | +6.7 / -21.3 | +6.1 / -21.3 | +5.6 / -13.5 |

### 3 months, median / worst Security, %

| Month | Nifty 50 | Averaged | Moderate | ≥48% | ≥50% | ≥52% |
|---|---|---|---|---|---|---|
| 2025-10-01 | +5.3 | +0.6 / -34.2 | +2.1 / -34.2 | +2.1 / -34.2 | -1.2 / -34.2 | -0.3 / -21.4 (22) |
| 2025-11-03 | -2.6 | -7.8 / -37.6 | -7.0 / -42.5 | -7.0 / -27.5 | -7.0 / -28.4 | -5.0 / -27.5 |
| 2025-12-01 | -5.0 | +2.0 / -42.0 | +0.3 / -25.2 | +0.3 / -25.2 | -0.2 / -41.4 | -1.0 / -36.9 |
| 2026-01-01 | -13.3 | -10.7 / -28.3 | -8.4 / -26.2 | -8.4 / -26.2 | -9.7 / -29.9 | -11.6 / -26.2 |
| 2026-02-02 | -3.9 | +4.6 / -23.0 | +7.5 / -17.3 | +5.0 / -17.3 | +3.3 / -41.4 | -0.8 / -41.4 |
| 2026-03-02 | -6.0 | +7.1 / -28.3 | -1.5 / -28.3 | -1.5 / -28.3 | -2.6 / -28.3 | -7.7 / -28.3 |
| 2026-04-01 | +5.8 | +27.6 / -31.2 | +19.6 / -41.2 | +19.0 / -41.2 | +18.7 / -41.2 | +17.6 / -41.2 |
| 2026-05-04 | +2.7 | -1.9 / -24.1 | +9.1 / -20.0 | +8.8 / -20.0 | +6.6 / -21.3 | +5.0 / -11.4 |
| 2026-06-01 | +2.9 | +8.3 / -31.2 | +6.2 / -49.5 | +1.2 / -49.5 | +6.3 / -49.5 | +2.1 / -49.5 |
| 2026-07-01 | -6.6 | +7.9 / -28.3 | +4.3 / -31.8 | +0.8 / -34.4 | -1.3 / -46.5 | +0.3 / -46.5 |
| 2026-08-03 | -5.4 | +0.1 / -25.7 | +2.1 / -25.7 | +2.1 / -25.7 | +1.9 / -30.7 | -0.1 / -30.7 |
| 2026-09-01 | +7.6 | -0.2 / -38.8 | +1.3 / -38.8 | +5.2 / -38.8 | +4.2 / -38.8 | +5.1 / -38.8 |

### Securities removed by each cutoff

From the whole result, with the number from the top 30 in brackets.

| Month | Moderate passes | ≥48% removes | ≥50% removes | ≥52% removes |
|---|---|---|---|---|
| 2025-10-01 | 144 | 37 (1) | 81 (10) | 122 (20) |
| 2025-11-03 | 203 | 53 (2) | 99 (9) | 163 (20) |
| 2025-12-01 | 178 | 40 (0) | 93 (2) | 139 (13) |
| 2026-01-01 | 162 | 41 (0) | 84 (3) | 125 (9) |
| 2026-02-02 | 131 | 35 (3) | 57 (7) | 88 (14) |
| 2026-03-02 | 173 | 35 (0) | 63 (2) | 101 (6) |
| 2026-04-01 | 100 | 28 (5) | 46 (9) | 66 (12) |
| 2026-05-04 | 250 | 83 (3) | 141 (9) | 193 (11) |
| 2026-06-01 | 201 | 72 (2) | 105 (4) | 151 (13) |
| 2026-07-01 | 221 | 78 (7) | 133 (10) | 172 (16) |
| 2026-08-03 | 264 | 80 (2) | 155 (7) | 204 (15) |
| 2026-09-01 | 294 | 93 (3) | 170 (8) | 239 (18) |
| 2026-10-01 | 253 | 86 (2) | 148 (5) | 211 (18) |
| 2026-11-02 | 209 | 66 (3) | 119 (6) | 170 (13) |

## Acceptance criteria

- [x] Both questions are answered in this issue, with the numbers and limits behind them
- [x] The user has decided on a cutoff, or on none
- [x] If there is a cutoff, a follow-up issue adds it to Moderate Beta Momentum (none needed)

## Blocked by

- #0031
- #0032
- #0033
