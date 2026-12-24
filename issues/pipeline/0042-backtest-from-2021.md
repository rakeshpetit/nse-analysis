---
status: in-progress
type: HITL
blocked_by: ["0043", "0044", "0045", "0046", "0047", "0048", "0049"]
---

# Backtest from January 2021

The overall plan, decided with the user on 24 Dec 2026. The work is in #0043 to #0049.

Current state and next steps: [0042-handoff/README.md](0042-handoff/README.md).

## Why

Factors start on 2025-10-01, so every Backtest covers about one market phase, and companies that left NSE before 2026-11-13 are missing from it. This adds almost five years, with the companies that existed then.

## What we intend to do

### 1. Reach

Only NSE's own clean files are used, and the earliest is for 2019-10-01. A Security needs a year of Daily Bars before it gets 1y Factors.

| | From |
| --- | --- |
| Daily Bars (`START_DATE`) | 2019-10-01 |
| Factors (`FACTOR_START_DATE`) | 2020-12-31 |
| Earliest Backtest | 2021-01-01, ranked on the day before |

The 2020 crash is in the first year's Factors, but no Backtest trades through it. Going back to January 2020 was rejected: it needs data from January 2019, which NSE only has in the PR Archives, without delivery figures.

ADR 0002 is superseded by a new ADR, and ADR 0005's Factor start date is updated.

### 2. Files

- Move the old files for January 2020 to August 2024 to `files/legacy/`, which `load` and `fetch` ignore. Nothing is deleted.
- Download the clean files and the PR Archives with `fetch`, at the usual gap of 2 seconds.
- `fetch` starts near the newest Raw File today, so it needs a way to fill an older range.
- Check that each file holds the day it is named after: NSE serves some days under another day's name.
- Do the same for September 2024 to 6 November 2026. Those 551 files aren't NSE's own but converted by `packages/stockdata/fetchBhavcopy.js`. 425 of them have no delivery figures, and 11 are copies of another day.

### 3. Corporate Actions

- Take the Corporate Actions list from the new start date.
- Interpret the new descriptions with `/interpret-corporate-actions`.

### 4. Renames NSE doesn't list

- Find symbols that share an ISIN but aren't joined by NSE's symbol changes. ISINs come from the files in `files/legacy/` and the Corporate Actions list.
- List each one in `yarn review`. A new Review Decision, `symbol_renamed`, joins them into one Security.
- A shared ISIN proves a rename, but a different ISIN doesn't rule one out: a split changes it. So also list a symbol that stops just as another with a similar company name starts.

### 5. Companies that have left NSE

- The Universe on a day becomes every EQ/BE Security that was a listed company **on that day**, not only those in the newest equity list.
- A Security missing from the equity list is a company if the PR Archives don't list it as an ETF and its ISIN is a company's. The resulting list is checked by hand once.
- Its name comes from the price-data member.
- This also changes Screen Results, Market Health and Backtests from October 2025 onwards.

### 6. Holdings that stop trading for good

Today such a Holding's sale waits forever, so its place and money are stuck. New rule: at the first Rebalance after 30 calendar days without a Daily Bar, it is sold at its last close, and the page says so. If the Security trades again later, it can be bought again like any other.

### 7. Review

The agent drafts a Review Decision for every open item, with its evidence. The user goes through the ones for liquid Securities (Median Turnover of at least ₹1 crore) and all demergers one by one, and approves the rest as a group. Most of the 2020 moves are probably real, because of the COVID crash and recovery, so a move is only treated as a Corporate Action when there is evidence for one.

### 8. Speed

Measure `build` and the default Backtest on the full history. Optimise if `build` takes over 10 minutes or the Backtest over 5 seconds.

### 9. Pages and docs

- The Backtest page's note on limits, `web/README.md`, `pipeline/README.md` and GLOSSARY.md describe the new range.
- Market Cap is blank before February 2024. A Backtest that has a Market Cap limit and starts before then shows a message instead of an empty result.

## What we know

Checked on 24 Dec 2026.

**What NSE serves**

- `sec_bhavdata_full` starts on 2019-10-01. The weekdays tried from July to September 2019 gave a 404, except 2019-09-30, which holds 27 June 2019's data.
- PR Archives exist for the Trading Days tried in 2019 to 2024. They include the price data, the Benchmark and the price bands.
- Market Cap Files start on 2024-02-01 or 2024-02-02.
- The download is about 3,800 requests, weekends and holidays included, so about 3 hours at the pace of the first backfill.
- For 2 June 2025, the converted file and NSE's own have the same 2,331 EQ and BE rows, with the same prices, volumes and turnover.

**Corporate Actions, October 2019 to August 2024**

- 11,338 rows, with 1,691 descriptions not interpreted yet. About 178 of those look like they affect prices; most of the others are dividends and meetings.
- About 53 rows are demergers or schemes of arrangement.

**Large moves, January 2020 to August 2024, from the old files**

- 1,201 moves over 20%. A listed Corporate Action explains 350, which leaves about 850, of which 595 are in 2020. We have made 118 Review Decisions so far.
- About 83 of the 850 look like unlisted splits. This is an estimate: October to December 2019 isn't counted, and no Adjustment Factors were applied.

**Companies missing from the newest equity list**

- Of 2,387 company symbols seen between 2020 and August 2024, 340 don't lead to a company listed today, even after following NSE's symbol changes. Among them are HDFC, MINDTREE, IDFC and DHFL.
- At least 8 of the 340 are renames NSE's list lacks, found by ISIN: PHILIPCARB → PCBL, BURGERKING → RBA, RUCHI → PATANJALI, WABCOINDIA → ZFCVINDIA, SHRIRAMEPC → SEPC, INTEGRA → ESSENTIA, DALALSTCOM → KEEPLEARN, PDSMFL → PDSL.
- The other 332 or so mostly merged, delisted or left EQ and BE. Some may be renames whose ISIN also changed.
- 145 of the 1,259 old files have no ISIN column.

**Size today**

- `build` takes 142s with 303 days of Factors, 94s of it for Factors. From 2020-12-31 it is about 1,480 days.
- The default Backtest takes 0.67 to 0.80s for 15 months. From January 2021 it is 72 months.

## Acceptance criteria

- [ ] #0043 to #0049 are done

## Out of scope

- Trading costs, taxes and dividends (a separate issue)
- Converting a Holding into the shares of the company it merged into
- Market Cap before February 2024
