---
status: done
type: AFK
blocked_by: []
---

# Replace every file with NSE's own, from October 2019

Part of #0042, which has the decisions and the measurements behind them.

## What to build

`files/` should hold only what NSE serves, for every Trading Day from 2019-10-01.

- `fetch --from <date> --to <date>` asks for every day in the range without a file, then for the PR Archive of each day that has a bhavcopy. It leaves the Reference Snapshots alone. An interrupted run carries on where it stopped.
- `load` and `fetch` ignore `files/legacy/`.
- `load` drops the Staged Rows of files that are gone. Otherwise the 11 misdated copies would stay staged and could contradict NSE's file for the same day.
- Download into `files/legacy/incoming/`, check it, and only then swap: the old files go to `files/legacy/`, the new ones take their place. Nothing is deleted, and `daily` keeps working throughout.

## Acceptance criteria

- [x] Tests cover filling a range, carrying on after a failure, ignoring `files/legacy/` and dropping Staged Rows
- [x] Every Trading Day from 2019-10-01 to today has NSE's bhavcopy and a PR Archive, or is listed here with the reason
- [x] Days are cross-checked against the old files and the days in the PR Archives, so a Trading Day NSE no longer serves is noticed
- [x] For September 2024 to 6 November 2026, every price, volume and turnover that differs from the converted file is listed here
- [x] After a `build`, unadjusted and Adjusted Prices of the days already loaded are the same, apart from those differences

## Result so far

**October 2019 to December 2021**, checked on 24 Dec 2026:

- All 560 days downloaded have a bhavcopy and a PR Archive.
- From January 2020, 842,480 of the 842,481 EQ and BE rows shared with the old files have the same prices and volume. The other is GTLINFRA's volume on 13 July 2020: 6,161,122,183 in NSE's bhavcopy, 1,573,668 in the old file and in the PR Archive.
- For 4 November 2021 NSE serves the previous day's bhavcopy. Its PR Archive exists.
- NSE's bhavcopy leaves out 6,600 EQ and BE rows that the old files have, from 295 symbols and Series, mostly illiquid companies. 135 are on 28 September 2020 and 124 on 13 April 2020, in Series BE, including DMART. The day's PR Archive has every one of them, so `load` takes them from there.

## Result

The swap was made on 24 Dec 2026. The old files are in `files/legacy/`.

- 1,796 Trading Days from 2019-10-01 to 2026-12-24 have Daily Bars. Each has NSE's bhavcopy and a PR Archive, except 2021-11-04 and 2022-08-08: NSE serves a wrong bhavcopy for them, so their prices come from the PR Archive.
- Every weekday without a file is a holiday. 24 old files since May 2023 were copies of another day and have no new file.
- 2026-02-01, a Sunday, is a Trading Day the old files lacked.
- For September 2024 to November 2026, no price, volume or turnover on a shared row differs from the converted files.
- Adjusted Prices of the days already loaded changed only for the reasons in #0044.

## Blocked by

None
