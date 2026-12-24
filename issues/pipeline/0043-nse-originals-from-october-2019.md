---
status: in-progress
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
- [ ] Every Trading Day from 2019-10-01 to today has NSE's bhavcopy and a PR Archive, or is listed here with the reason
- [ ] Days are cross-checked against the old files and the days in the PR Archives, so a Trading Day NSE no longer serves is noticed
- [ ] For September 2024 to 6 November 2026, every price, volume and turnover that differs from the converted file is listed here
- [ ] After a `build`, unadjusted and Adjusted Prices of the days already loaded are the same, apart from those differences

## Blocked by

None
