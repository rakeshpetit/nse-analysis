# Where #0042 stands (24 Dec 2026)

Temporary. Delete this folder when #0042 closes. Nothing is pushed. Commit on `main`.

## Done

- #0047 is closed. The code for #0045, #0046 and #0049's Market Cap message is committed.
- All NSE files from 2019-10-01 are in `files/legacy/incoming/` (1,793 bhavcopies, 1,795 PR Archives). They match the current files on every shared row, except GTLINFRA's volume on 2020-07-13. 2026-02-01 is a new day. Every weekday with no file is a holiday. 2021-11-04 and 2022-08-08 have only a PR Archive, because NSE serves a wrong file for them.
- On 24 Dec 2026 the user approved everything in `approved-review.md`: the renames, demergers, missed actions, large moves, the small items as a group, and the companies added to the Universe.

## In progress

A trial `load build review` in the throwaway database `nse_pipeline_rehearsal`, with the live and approved decisions together and Factors from 2020-12-31. Its log and inputs are in the temporary folder below. If that folder is gone, run it again with `rehearse.mts` after fixing its paths. The live prices and Factors from before the change are in that database's `before` schema.

Temporary folder: `/private/tmp/claude-501/-Users-rakesharunachalam-Documents-projects-personal-nse-analysis/fc367f9a-ff3e-4a99-a710-2fdcfdd91500/scratchpad` (reference and decision copies in `ref/`, trial log in `../tasks/bwj17fcda.output`).

## Next

1. Get the trial to build. An existing decision may no longer fit: 2026-02-01 is a new day, so a break dated 2026-02-02 (AXISILVER, for one) may now fall on the 1st. Shares that resumed trading after September 2024 may show new breaks, such as TIL on 2024-10-07. Those are not covered by the approval, so show them to the user.
2. Run `compare-with-before.sql` on the trial database. Prices since September 2024 may change only for the corrected rights issues (NARMADA, SIKKO, ABINFRA, DELPHIFX), PRAXIS, JUBLCPL and LEAPIND now being whole, and 2026-02-01. Explain anything else.
3. Swap the files: move `files/2020` to `files/2026` into `files/legacy/`, then the years in `files/legacy/incoming/` into `files/`, and add the PR Archives `files/pr/` lacks. First check for files a `yarn daily` has added since. Delete nothing but the hard-linked duplicates in `incoming/`.
4. Apply the start dates: `git stash pop` (or `start-dates.patch`). Append `approved-decisions.csv` to `review/decisions.csv`, without its header. Do this only together with the swap: the old files don't build with it.
5. `yarn fetch` for a Corporate Actions list from 2019-10-01, then `yarn load`, `yarn build`, `yarn review` with `DATABASE_URL=postgres://localhost/nse_pipeline`.
6. Run `run-backtests.mts` from October 2025 and from January 2021. Before the change, from 3 Oct 2025: Sharpe +102.6%, Averaged Sharpe +71.6%, Low Volatility +0.7%, Low Beta +9.0%, Moderate Beta +70.1%. The rest of #0049's checks: one 2021 month by hand, `build` under 10 minutes, a Backtest under 5 seconds.
7. Record the results in #0043 to #0049, close them, drop `nse_pipeline_rehearsal`, and delete this folder.
