---
status: ready
type: AFK
blocked_by: ["0018"]
---

# Keep whole PR Archives and load the Benchmark

## What to build

Beta needs NIFTY 50's daily closes. They're already in the PR zip that `fetch` downloads for the Market Cap File (#0018), which today keeps only the mcap member and throws the rest away. Keep the whole zip instead, backfill it to the start of scope, and load the Benchmark from it.

- **Fetch.** For every Trading Day from `START_DATE` (2024-09-01), save NSE's `PR<ddmmyy>.zip` byte for byte as a PR Archive, e.g. `files/pr/YYYY/MON/PR121126.zip`. Same rules as now: never overwrite, a 404 or a 200 whose body isn't a zip means "no file that day", and the 10-day look-back retries recent misses. This replaces the extracted Market Cap Files under `files/mcap/` and `MCAP_START_DATE`. The one existing extracted file can go, because its zip gets downloaded again.
- **Pacing.** Every NSE request `fetch` makes (bhavcopies, PR Archives, Reference Snapshots) is at least 2 seconds after the previous one. The first backfill is ~545 zips, about 18 minutes, at ~0.5–0.7 MB each.
- **Load.** Read members straight from the zip, without extracting anything to disk:
  - The Market Cap File, as now: the member named `mcap<ddmmyyyy>.csv`, in any case (`MCAP…` in 2024).
  - The price-data member, `pd<date>.csv` in any case. Its date format changed over time: `Pd020924.csv` (ddmmyy) in 2024, `pd12112026.csv` (ddmmyyyy) in 2026. Stage its index rows, those with `IND_SEC` = `Y` and a blank Symbol, where `SECURITY` is the index name. These are the Index Closes.
  - A zip with neither member is a failure.
- **Build.**
  - Record the Benchmark close (NIFTY 50) per Trading Day. Index names are display text in mixed case (`Nifty 50`, `NIFTY TOTAL MKT`), so match the name case-insensitively and exactly, not by prefix: `Nifty 50` must not match `Nifty50 Value 20`. Keep the Benchmark's index name in config, since we may switch to Nifty 500 later.
  - Issue Size is now recorded for every Trading Day since 2024-09, not only from 2026-11-12.
- **Review.** List each Trading Day that has Daily Bars but no Benchmark close, as an informational section like the Market Cap mismatches. The Market Cap mismatch section now covers the whole backfill, so summarise it (a count plus the worst N) if it gets long.

## Acceptance criteria

- [ ] `fetch` saves PR Archives verbatim from 2024-09-01 on, and a second run downloads nothing new
- [ ] Consecutive NSE requests in `fetch` are at least 2 seconds apart (checked with the stubbed sleep)
- [ ] A 404 and an HTML body with status 200 are both "no file that day"
- [ ] Market Cap and Issue Size come from the mcap member inside the zip, for both the 2024 (`MCAP…`) and 2026 (`mcap…`) member names
- [ ] After `build`, every Trading Day with a PR Archive has a NIFTY 50 close, read from both the 2024 (`Pd<ddmmyy>`) and 2026 (`pd<ddmmyyyy>`) member names
- [ ] `Nifty50 Value 20`, `NIFTY50 EQL Wgt` and the like are never taken for the Benchmark
- [ ] `review` lists Trading Days missing a Benchmark close
- [ ] The Top 30 list on the home page is unchanged
- [ ] Tests use a stubbed HTTP layer and fixture zips (one per member-name style), never NSE itself
- [ ] `pipeline/README.md` and GLOSSARY (PR Archive, Market Cap File, Index Closes) agree with what was built

## Blocked by

- #0018
