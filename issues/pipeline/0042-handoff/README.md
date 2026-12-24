# Where #0042 stands (24 Dec 2026)

Temporary. Delete this folder when #0042 closes. Nothing is pushed. Commit on `main`.

## Done

- #0047 is closed. The code for #0045, #0046 and #0049's Market Cap message is committed.
- All NSE files from 2019-10-01 are in `files/legacy/incoming/` (1,793 bhavcopies, 1,795 PR Archives). They match the current files on every shared row, except GTLINFRA's volume on 2020-07-13. 2026-02-01 is a new day. Every weekday with no file is a holiday. 2021-11-04 and 2022-08-08 have only a PR Archive, because NSE serves a wrong file for them.
- On 24 Dec 2026 the user approved everything in `approved-review.md`: the renames, demergers, missed actions, large moves, the small items as a group, and the companies added to the Universe.
- The trial builds in 8 min 22 s with Factors from 2020-12-31. Its prices since September 2024 differ only for ABINFRA, DELPHIFX, PRAXIS and SIKKO, plus the new day 2026-02-01. NARMADA's price doesn't change, because its Review Decision overrides the text.
- A Backtest from January 2021 took 9 s and takes 2 to 3 s with migration 0016.
- February 2021 of Sharpe Based Momentum (2 sales, 2 purchases) matches the Raw Files: prices, cash and month-end value.

Backtests in the trial:

| Screen | From 3 Oct 2025, before | After | From 1 Jan 2021 |
|---|---|---|---|
| Sharpe Based Momentum | +102.6% | +102.3% | +1055.9% |
| Averaged Sharpe Momentum | +71.6% | +71.0% | +597.3% |
| Low Volatility | +0.7% | +1.8% | +95.5% |
| Low Beta | +9.0% | +6.8% | +95.3% |
| Moderate Beta Momentum | +70.1% | +67.7% | no Market Caps before 2 Feb 2024 |
| Nifty 50 | +2.8% | +2.8% | +82.6% |

The changes since October 2025 come from companies that have since left NSE and from 2026-02-01, now the first Trading Day of that month.

## Waiting for the user

`draft-decisions-since-september-2024.csv`: 25 rows for the 24 breaks the longer history shows. Also remove the 20 `dismiss_break` rows dated 2026-02-02 from `review/decisions.csv`: 2026-02-01 splits those moves in two, so there is no break left and the build fails on them.

## Next

3. Swap the files: move `files/2020` to `files/2026` into `files/legacy/`, then the years in `files/legacy/incoming/` into `files/`, and add the PR Archives `files/pr/` lacks. First check for files a `yarn daily` has added since. Delete nothing but the hard-linked duplicates in `incoming/`.
4. Apply the start dates: `git stash pop` (or `start-dates.patch`). Append `approved-decisions.csv` and, once approved, the drafts above to `review/decisions.csv`, without their headers, and remove the 20 rows. Do this only together with the swap: the old files don't build with it.
5. `yarn fetch` for a Corporate Actions list from 2019-10-01, then `yarn migrate`, `yarn load`, `yarn build`, `yarn review` with `DATABASE_URL=postgres://localhost/nse_pipeline`.
6. Run `run-backtests.mts` from October 2025 and from January 2021. They should match the table above.
7. Record the results in #0043 to #0049, close them, drop `nse_pipeline_rehearsal`, and delete this folder.
