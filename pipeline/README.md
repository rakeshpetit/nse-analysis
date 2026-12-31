# NSE data pipeline

Turns the Raw Files under `files/` into queryable Daily Bars in Postgres. See
[GLOSSARY.md](../GLOSSARY.md), [docs/adr](../docs/adr) and [issues](../issues/pipeline).
The older `packages/stockdata` code is untouched.

## Setup

```sh
asdf install                      # Node pinned in .tool-versions
yarn install                      # from the repo root
createdb nse_pipeline
# Google Chrome must be installed: `fetch` uses it (see "Fetch")
export DATABASE_URL=postgres://localhost/nse_pipeline
```

## Commands

Run from `pipeline/`:

| Command        | What it does                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `yarn migrate` | Applies `migrations/NNNN_*.sql` in order; already-applied files are skipped.                       |
| `yarn fetch`   | Brings `files/` and `reference/` up to date from NSE (see "Fetch"). Needs no database.           |
| `yarn load`    | Raw Files dated on/after the start date (2019-10-01) → `staged.bhavcopy_row`; PR Archives → `staged.mcap_row` and `staged.index_row`. Safe to re-run. |
| `yarn build`   | `staged.bhavcopy_row` → `core.security`, its symbol history and current name (`core.security_name`), then `core.daily_bar` (EQ/BE only, typed, unadjusted) plus `core.daily_bar_flag` (Quality Flags), then `adjusted.*` from Daily Bars and Corporate Actions, `core.issue_size` from the Market Cap Files and `core.benchmark_close` from the Index Closes, then the Factors in `adjusted.screen_factor`. All rebuilt from scratch. Fails if Raw Files disagree on a Trading Day; lists Corporate Actions it had to skip. |
| `yarn review`  | Lists every open review item from the last `build` (see "Review queue"), then Market Cap mismatches and Trading Days with no Benchmark close (see "PR Archives"). Read-only. |
| `yarn daily`   | `fetch` → `load` → `build` → `review`, then a short summary (see "Daily run"). Run `yarn migrate` first. |
| `yarn test`    | vitest. Needs a local Postgres; each test file creates and drops its own database.                 |
| `yarn typecheck` |                                                                                                  |

`FILES_DIR` overrides the Raw Files location (default: `../files`).
`REFERENCE_DIR` overrides the reference location (default: `../reference`).
`REVIEW_DIR` overrides the Review Decisions location (default: `../review`).
`TEST_ADMIN_URL` overrides the database used to create test databases
(default `postgres://localhost/postgres`).

## Fetch

`yarn fetch` saves exactly what NSE serves and never converts it:

- **Raw Files.** Every day without a file, from 10 days before the newest Raw File up to today (IST), is
  requested from NSE's `sec_bhavdata_full` archive and saved as `files/YYYY/MON/DDMONYYYY.csv`. A day
  NSE has no file for (404: weekends, holidays, not yet published) is skipped quietly, and so is a
  day for which NSE serves *another day's* file (it does that for some holidays): a Raw File's DATE1
  must be its own day. The 10-day look-back retries a day that failed while a later one succeeded;
  days already on disk cost no request.
- **PR Archives.** NSE's `PR<ddmmyy>.zip` from its `bhavcopy/pr` archive, saved whole and byte for byte as
  `files/pr/YYYY/MON/PR<ddmmyy>.zip`, from the start date on. A 404, or a 200 whose body is not a zip
  (NSE serves HTML pages), is "no file that day". The first run is a backfill of about half an hour.
  Besides the 10-day look-back, any older day with a bhavcopy and no archive is asked for again, so a
  request that failed during the backfill is not lost.
- **Reference Snapshots.** Corporate actions from the start date up to today
  (`reference/corporate-actions/YYYY-MM-DD.json`, named by today's date), `symbolchange.csv` (`reference/symbol-changes/`) and
  `namechange.csv` (`reference/name-changes/`) and `EQUITY_L.csv` (`reference/equity-list/`), named by date.
  Nothing reads the name changes yet.
- **An older range.** `yarn fetch --from 2019-10-01 --to 2024-08-31` asks for every day in the range that has
  no file, and for the PR Archive of each day that has a bhavcopy. It saves no Reference Snapshots. If it is
  interrupted, run it again.
- `files/legacy/` holds replaced files that didn't come from NSE as they are. Neither `fetch` nor `load` reads it.
- Existing files are never overwritten, so a second run straight after downloads nothing new.
- Requests carry a browser-like User-Agent and are at least two seconds apart.
- **Chrome.** NSE refuses the corporate actions list to other clients, so `fetch` needs Google Chrome for
  it: a window opens for about 10 seconds, with a throwaway profile, and closes again. The other downloads
  don't use it. `CHROME_PATH` overrides the macOS default.
- A network failure or an unexpected body (an HTML error page) is reported per day or snapshot; the
  rest still run. Re-run `fetch` to retry. `yarn fetch` exits non-zero if anything failed.

`packages/stockdata/fetchBhavcopy.js` (which converts NSE's UDiFF files) is left as it is.

## Daily run

`yarn daily` is the one command for the day:

1. **fetch** brings Raw Files and Reference Snapshots up to date (see "Fetch"). If it cannot reach NSE
   it says so and the run carries on with what is on disk.
2. **load** stages the Raw Files, **build** rebuilds every derived table, **review** counts the open items.

It ends with a summary:

```
Daily summary:
  3 new Trading Day(s) loaded
  12 Corporate Action ex-date(s) applied
  0 text(s) waiting for /interpret-corporate-actions
  4 open review item(s)
Run `yarn review` to see the open items, ...
```

"Corporate Action ex-dates applied" counts Security and ex-date pairs that have an Adjustment Factor
(several actions on one ex-date are one). With no snapshot under `reference/corporate-actions/` it is 0.

Every step is safe to re-run: `load` re-stages each file, and `build` derives everything from scratch,
so a second `daily` leaves the database unchanged. The database holds nothing that is not in
`files/`, `reference/` and `review/`: to start over, `dropdb nse_pipeline && createdb nse_pipeline &&
yarn migrate && yarn daily` gives the same Adjusted layer. Scheduling it (launchd/cron) is up to you.
If a step fails (e.g. Raw Files disagree on a Trading Day), `daily` stops there with its error and the
later steps do not run.

### The review loop

After `daily`, the summary says what needs you:

- **Texts waiting for interpretation**: run `/interpret-corporate-actions` in Claude Code, read the diff
  of `reference/action-interpretations.csv`, commit it.
- **Open review items**: run `yarn review`, decide each item and add a row to `review/decisions.csv`
  (see "Review Decisions"), commit it.

Then run `yarn daily` again. The cycle ends when the summary says nothing needs your attention.

## Raw File layout

Bhavcopies are NSE's `sec_bhavdata_full` files as served (ADR 0007): `SYMBOL, SERIES, DATE1,
PREV_CLOSE, …, DELIV_PER`, with values padded by a leading space and `-` or blank for missing values.
`load` reads that layout and rejects any other header. The files used before, in other layouts, are
in `files/legacy/`, which is never read.

## PR Archives

`load` reads three members straight from each zip, extracting nothing to disk. A zip with neither is a
failure. Their Staged Rows name the archive as `source_file`, with the line number in the member.

- The **Market Cap File**, `mcap<ddmmyyyy>.csv` in any case (`MCAP…` in 2024). Every line goes to
  `staged.mcap_row`: values space-padded, dates like `11 NOV 2026`, three totals lines at the end.
- The price-data member, `pd<ddmmyy>.csv` in 2024 and `pd<ddmmyyyy>.csv` later. Only its index lines
  (`IND_SEC` = `Y`, blank `SYMBOL`, the name in `SECURITY`) go to `staged.index_row`: the **Index
  Closes**. The line has no date, so `trade_date` is the one in the member's name. EQ and BE lines whose
  symbol is missing from that day's bhavcopy go to `staged.omitted_price_row`, and `build` makes Daily Bars
  of them without a last price, average price or delivery figures. NSE's bhavcopy leaves out a few illiquid
  companies on most days up to 2021 at least, most of Series BE on 13 April and 28 September 2020, and the
  whole of 4 November 2021.

`build` fills `core.issue_size`: one row per Security and Trading Day (the date inside the file) with
its Issue Size and the file's `Market Cap(Rs.)`, for EQ and BE only. The symbol resolves to a Security
as for Daily Bars, so a rename keeps it the same Security; a symbol that never has a Daily Bar is not a
Security and is dropped, and so are the totals lines (Symbol `Listed`/`Permitted`/`Total`, blank Series)
and every other series. Security Name is ignored for now.

It also fills `core.benchmark_close`, one close per Trading Day, from the index named
`BENCHMARK_INDEX_NAME` (`src/config.ts`: `Nifty 50`). The name is matched whole, ignoring case, so
`Nifty50 Value 20` and the like are never taken for it.

Our Market Cap is Issue Size × our unadjusted close. `yarn review` lists the Security-days where that
differs from the file's by more than 0.5% of the file's figure (`marketCapMismatches`), showing only the
worst 20 when there are more. It then lists the Trading Days that have Daily Bars but no Benchmark
close, and those with no price-band lines (see Factors). All are informational: no Review Decision is needed.

```sql
SELECT symbol, trade_date, issue_size FROM core.issue_size ORDER BY trade_date DESC, symbol LIMIT 10;
SELECT trade_date, close FROM core.benchmark_close ORDER BY trade_date DESC LIMIT 10;
```

## Messy Raw Files

- The Trading Day is the date inside the file; the file name is ignored. About 11
  files are misdated (e.g. `08SEP2024.csv` is a copy of `06SEP2024.csv`,
  `02OCT2024.csv` holds 1-Oct data).
- `load` stages every file as received, so duplicates sit side by side in
  `staged.bhavcopy_row`. `build` collapses files that agree on a (symbol, series,
  Trading Day) into one Daily Bar.
- If two files claim the same Trading Day and differ on any row they share,
  `build` fails, naming both files and lines and the columns that differ. Nothing
  in `core.daily_bar` changes. Fix it by removing or correcting the bad file's
  source, never by editing a Raw File.
- Both quoting styles (`" SERIES"` and unquoted ` SERIES`) load the same.

## Securities and renames

Every symbol with an EQ/BE Daily Bar belongs to a **Security**, whose `security_id` (`sec_` and a hash
of the first symbol it had, or of the symbol and date for a reused one, so a rebuild gives the same ID) is not the symbol. `core.security_symbol`
holds each Security's dated symbol history: a symbol is held from `from_date` (inclusive,
`-infinity` for the first) to `to_date` (exclusive, `infinity` for the current one). Series is never
part of identity, so a move between EQ and BE stays the same Security. Daily Bars, the Adjusted
layer, Suspected Breaks and the `prev_close_mismatch` flag are all keyed by Security, with `symbol`
kept as the symbol the Security traded under on that date. Items for the review queue and Review
Decisions still name `SYMBOL`, whichever symbol the Security held on the date given.

`reference/symbol-changes/*.csv` holds NSE's `symbolchange.csv` verbatim (columns
`NAME OF THE COMPANY,OLD SYMBOL,NEW SYMBOL,EFFECTIVE DATE`). The newest file by name is used; `yarn fetch`
saves one. The loader accepts NSE's quirks: rows are unsorted, values have
leading spaces, dates are dd-MON-yyyy, and the last line is blank-looking. Without a snapshot no
renames are known and every symbol is its own Security.

- A change effective on or after the start date makes the Security holding the old symbol that day
  take the new one. Two changes on one day (A→B, B→C) are followed to the end, in whatever order NSE
  lists them. A change from before the window is ignored: it can join no bar in the window, and NSE
  has since reused some of those symbols for other companies.
- A change whose old symbol has no Daily Bars is ignored: it joins nothing, and NSE sometimes dates it
  after the new symbol's first bars (JACPL → JUBLCPL), which would cut one company in two.
- A Corporate Action is attached to the Security that held its listed symbol, so one listed under the
  old symbol with a later ex-date, or the new symbol with an earlier one, still applies. An action
  NSE lists under both symbols counts once.
- A Corporate Action for a symbol with no EQ/BE Daily Bars is ignored: it is not applied, skipped,
  pending interpretation or in the review queue.
- If a Security has bars under two symbols on one Trading Day (wrong change dates), `build` fails and
  names the day, the Security and the symbols. A symbol NSE reuses for another company *inside* the
  window, after renaming it away, is only caught this way when the two overlap on a day; otherwise
  the new company's bars join the old Security. Check such cases by hand.
- NSE publishes no list of symbols it gives to another company, so a person says so with a
  `symbol_reused` Review Decision: bars under that symbol from its date on are a new Security, which
  shares no prices, Corporate Actions or Factors with the old one. The old Security no longer holds
  the symbol, so it has no company name and is not in the Universe.
  A capital reduction or a new company name alone is not a reuse; the ISIN's issuer code (characters
  4 to 7) stays the same for the same company.
- NSE's symbol change list lacks some renames. `yarn review` lists two Securities as
  `rename:OLD:NEW:DATE` when one's Daily Bars end before the other's begin and their ISINs name the same
  company's equity (`INE`, the issuer code, `01`). ISINs come from the newest Equity List and from
  `reference/past-companies.csv`, which keeps those of symbols that are gone. `symbol_renamed` joins the
  pair; `reject_rename` keeps it apart, for shares cancelled or relisted at another price.
- A Security's ID is derived from its first symbol, so it can change if a newer snapshot reveals an
  earlier rename inside the window.

```sql
SELECT * FROM core.security_symbol ORDER BY security_id, from_date;
-- one continuous series per Security, across renames:
SELECT trade_date, symbol, close FROM adjusted.daily_bar
WHERE security_id = (SELECT security_id FROM core.security_symbol WHERE symbol = 'ABREL') ORDER BY trade_date;
```

## Quality Flags

`build` attaches flags to implausible Daily Bars in `core.daily_bar_flag`
(one row per bar and flag; a bar can carry several). Flagged bars are kept and
never corrected; analyses choose whether to exclude them.

| Flag                     | Raised when                                                        |
| ------------------------ | ------------------------------------------------------------------ |
| `high_below_low`         | high < low                                                         |
| `open_outside_range`     | open is outside low–high (only checked when high >= low)          |
| `close_outside_range`    | close is outside low–high (only checked when high >= low)         |
| `last_outside_range`     | last is outside low–high (only checked when high >= low)           |
| `zero_qty_nonzero_price` | traded quantity is 0 but some price is non-zero                    |

```sql
SELECT * FROM core.quality_flag_count;   -- bars per flag name, across all bars
```

`prev_close_mismatch` is raised in the later step of `build`, once Adjustment Factors are
known: a bar whose prev close is not the previous Daily Bar's close (more than 0.005 apart).
NSE never adjusts prev close on ex-dates, so a bar whose gap from the previous bar contains
the ex-date of an applied, price-changing action is allowed to differ. The first bar of a
Security is never flagged. `adjusted.daily_bar_flag` is a view of the same flags, since
they describe the bar as traded.

## Adjusted layer

`build` also fills `adjusted.daily_bar` (same keys as `core.daily_bar`), derived
from Daily Bars and Adjustment Factors. Nothing ever UPDATEs Daily Bars or Raw
Files (ADR 0001).

Inputs live under `reference/` (never edited by the pipeline; the snapshots `fetch` saves are
git-ignored, `action-interpretations.csv` is tracked):

- `symbol-changes/*.csv`: NSE's symbol changes (see "Securities and renames").
- `equity-list/*.csv`: NSE's `EQUITY_L.csv`, the companies listed when it was fetched.
- `past-companies.csv` (tracked): the companies that left the list, or changed symbol, before the first
  list was fetched, collected from NSE's Corporate Actions and older Raw Files.
  `build` writes each company's name to `core.security_name`, by the symbol it last traded under, from
  this file and the last equity list of every month; the newest name wins. A Security in none of them,
  such as an ETF, has no name.
- `corporate-actions/*.json`: verbatim NSE corporate-actions API responses (a JSON
  array with `symbol`, `subject`, `exDate`). The newest file by name is used, e.g.
  `2025-09-01.json`; `yarn fetch` saves one. Only ex-dates
  on/after the start date matter. An action NSE lists twice counts once.
- `action-interpretations.csv`: one row per exact `subject` text, with columns
  `description,type,ratio,old_face_value,new_face_value,issue_price`.
  `type` is `bonus` (`ratio` `a:b`), `split` or `consolidation` (old/new face
  value), or `not_price_relevant`. `rights` (`ratio` `a:b`, `issue_price` = face
  value + premium) is adjusted using TERP; a `demerger` row (no other fields) is adjusted
  only once a Review Decision confirms its estimated factor (see "Demergers").

| Action                 | Adjustment Factor                        |
| ---------------------- | ---------------------------------------- |
| Split / consolidation  | old face value ÷ new face value          |
| Bonus a:b              | (a+b) ÷ b                                |
| Rights a:b at price I  | prior close ÷ TERP, TERP = (b · prior close + a · I) ÷ (a + b) |
| Same ex-date           | factors multiply                         |

Bars strictly before the ex-date are adjusted (a non-Trading-Day ex-date works the
same way). Prices (incl. prev close, average price) are divided by the cumulative
factor of all later ex-dates; traded and delivery quantities are multiplied;
turnover, trades and delivery % are unchanged. Values keep full precision.

Prior close for a rights issue is the last Daily Bar close before the ex-date. A rights
issue with no earlier Daily Bar is skipped and reported, like an uninterpreted action. An issue
price at or above the prior close gives a factor of 1 or less: it is applied and recorded, but
no price jump is expected for it, so it is never reported as an action with no visible jump
(`adjusted.adjustment_factor.jump_num / jump_den` holds the part of the factor that should show
as a jump).

`adjusted.corporate_action` lists each action with its type, as the factor combines those on one ex-date and
doesn't say what they were. `share_ratio_num / share_ratio_den` is how many shares each one held became. It is
null for a rights issue or demerger, whose factors only change prices. A demerger is listed even while unconfirmed,
and a `reject_action` for either only removes its factor: holders were still offered or given shares.
An action with no interpretation is not listed. The web app's Portfolio reads it.

### Demergers

NSE publishes a demerger with no ratio, so none is ever taken from the text. For each in-window
demerger the pipeline estimates a factor: the Security's last Daily Bar close before the ex-date
÷ the open of the first Daily Bar on or after it (NSE's price-discovery session). The estimate is
**never applied on its own**: until a `confirm_demerger` Review Decision names the demerger,
`build` lists it as skipped and `yarn review` shows it as `demerger:SYMBOL:EX_DATE` with the
estimate and the bars around the ex-date. With no Daily Bar on both sides of the ex-date there
is no estimate, and only an explicit factor can confirm it.

A Corporate Action with no interpretation row is never guessed: `build` prints it
(`Skipped N Corporate Action(s)`) and applies no adjustment for it.

### Interpreting new descriptions

`build` never calls an LLM or the network (ADR 0003). Descriptions with no row in
`action-interpretations.csv` are written to `reference/pending-interpretations.txt`
(one per line, git-ignored, removed when nothing is pending) and `build` warns
`N texts need interpreting`. Run the project skill `/interpret-corporate-actions` in
Claude Code: it appends one row per description (fields and an example per type are in
`.claude/skills/interpret-corporate-actions/SKILL.md`), then you review the diff of
`reference/action-interpretations.csv` and commit it.

`build` also checks each row's shape: a known `type`, positive `a:b` ratios and
face/issue values, the fields that type requires (bonus: `ratio`; split/consolidation:
both face values, lowered/raised respectively; rights: `ratio` and `issue_price`).
A row with the wrong shape is not applied, is printed as `Rejected ... Action
Interpretation(s)`, and is returned as `rejectedInterpretations` and listed by `yarn review`.

```sql
SELECT trade_date, close, factor FROM adjusted.daily_bar WHERE symbol = 'RELIANCE' ORDER BY trade_date;
SELECT * FROM adjusted.adjustment_factor ORDER BY symbol, ex_date;
```

## Factors

`build` fills `adjusted.screen_factor`: one row per Security and Trading Day it traded on, from
`FACTOR_START_DATE` (`src/config.ts`: 2020-12-31) to the latest (ADR 0005). Nothing ranks or filters
here. Every Factor uses Adjusted Prices, so it measures price only, not dividends.

A 1y Lookback Window starts at the last Trading Day on or before the same date a year earlier and ends
on the row's day. A daily return is the change from the Security's previous Daily Bar; the window's
returns are those dated after its first day.

| Column | Definition |
| --- | --- |
| `absolute_return_1y` | % change from the close on the window's first day (or the last one before it) to the day's close |
| `volatility_1y` | Sample standard deviation of the window's daily returns × √252, as a % |
| `positive_days_1y` | % of the window's daily returns that are above zero (**Positive Days**). An unchanged close is not positive, and a day the Security did not trade has no return. Nothing ranks or filters by it |
| `sharpe_return_1y` | `absolute_return_1y` ÷ `volatility_1y`, no risk-free rate |
| `beta_1y` | Covariance of the Security's and Benchmark's returns ÷ the Benchmark's variance. Both returns run between consecutive days on which both have a close |
| `sharpe_return_9m`, `_6m`, `_3m` | As `sharpe_return_1y`, over a 9, 6 or 3 month Lookback Window |
| `volatility_9m`, `_6m` | As `volatility_1y`, over a 9 or 6 month Lookback Window |
| `beta_9m`, `beta_6m` | As `beta_1y`, over a 9 or 6 month Lookback Window |
| `averaged_sharpe_return` | (`sharpe_return_1y` + 9m + 6m + 3m) ÷ 4. NULL if any of the four is NULL |
| `circuit_hits_1y` | Circuit Hits in the 1y window, upper and lower together (see below) |
| `ma_20`, `ma_50`, `ma_100`, `ma_200` | Mean of the Security's last N closes, ending on the day |
| `high_52w` | Highest intraday high in the window |
| `median_turnover_1y` | Median daily traded value in the window, in rupees |

The window columns (all but the `ma_` ones) are NULL unless the Security has a Daily Bar before that
window starts and on at least 90% of its Trading Days, judged for each window separately. An `ma_N`
is NULL with fewer than N bars.

**Circuit Hits.** `load` stages the price-band member of each PR Archive (`bh<date>.csv`, dated ddmmyy
or ddmmyyyy; some have an `INDEX FLAG` column, some don't) in `staged.price_band_row`. A Security has a
Circuit Hit on a Trading Day, at most one, in either of these cases:

- NSE lists it there as `H` or `L` in the same Series, it closed at that extreme (close = high for `H`,
  close = low for `L`), and its move from the previous close is within 0.12 percentage points of 2, 5, 10
  or 20%. The member can list it twice on a day, once each way, and either extreme then counts.
- It is in Series BE, NSE doesn't list it in that Series that day, it closed at the high after a rise or at
  the low after a fall, and the move is within 0.12 percentage points of 2%. NSE leaves most of these out
  of the member.

The move uses Adjusted closes, so an ex-date doesn't distort it. NSE's list alone isn't used because it
counts touches and sometimes contradicts the prices. A day whose member is missing or empty adds only the
BE 2% hits, and `yarn review` lists it as information.

Each row also carries that day's Adjusted `close` and `series`, and `in_universe`: whether the Security
is or was a listed company (it has a `core.security_name`), which keeps ETFs and other funds out.
A company that has since left NSE is in the Universe on the days it traded.

```sql
SELECT symbol, sharpe_return_1y, beta_1y FROM adjusted.screen_factor
WHERE trade_date = '2026-11-12' AND in_universe ORDER BY sharpe_return_1y DESC NULLS LAST LIMIT 30;
```

## Differences from momoindiascreener

Measured on 23 Dec 2026 (#0027). These are deliberate or theirs, so don't "fix" them to match.

| Area | Ours | momoindiascreener |
| --- | --- | --- |
| Dividends | Price only | Past prices adjusted down for each dividend, so returns, Sharpe Returns and MA 200 differ for payers |
| 1y start for 23 Dec 2026 | Close of 23 Dec 2025 | Close of 24 Dec 2025 |
| Volatility | Annualised with √252 | √250 (inferred from their numbers) |
| Demergers | Adjusted | Not adjusted |
| History | EQ and BE Daily Bars; no 1y Factor under a year of history | Also uses SME and BZ days, and gives 1y values on less than a year |
| Universe of Sharpe Based Momentum | Every EQ or BE Security in NSE's equity list | Nifty Total Market only |
| Circuit Hit | Listed by NSE (not needed for 2% in BE), closed at that extreme, move near a price band (see "Factors") | Appears to be any close that moved almost exactly 5, 10 or 20% |

## Review queue

`build` also looks for leads to review, in `adjusted.suspected_break` and
`adjusted.action_without_jump`; `yarn review` prints them with the other open items.
Nothing here changes prices; Review Decisions (below) are how a person rules on an item.

- **Suspected Break**: after applying every Adjustment Factor, the open or close is more than
  the jump threshold (20% by default, up or down; `JUMP_THRESHOLD` env, `build`'s `jumpThreshold`
  option, or `JUMP_THRESHOLD` in `src/config.ts`) away from the previous Daily Bar's close.
  Reported on the later day.
  **Rights-entitlement tickers** (symbol ending `-RE` or `-RE<n>`, e.g. `SILGO-RE1`) are never
  Suspected Breaks: they trade for a few weeks at most around a rights issue, often at tiny prices, so
  large daily moves are genuine. No company's own symbol ends that way; symbols that only contain
  `-RE`, or have another hyphenated ending (`BAJAJ-AUTO`), are not affected. Their Daily Bars are kept,
  and a `dismiss_break` row for one fails the build like any other with no break to dismiss.
  **One price step**: a move of Rs 0.05 or less at that day's prices (`PRICE_STEP` in `src/config.ts`) is
  never a Suspected Break. In a share trading at Rs 0.20 it is a 25% change and says nothing.
  **After a gap**: when the previous Daily Bar is more than 14 days older (`RESUMED_TRADING_GAP_DAYS`
  in `src/config.ts`), the item says the Security resumed trading rather than jumped, shows the gap
  and offers the `symbol_reused` row. Its ID is still `break:SYMBOL:DATE`.
  **Looks like a split**: when previous close ÷ open (Adjusted) is within 8% of 2, 5, 10 or 100
  (`UNLISTED_SPLIT_RATIOS`, `SPLIT_RATIO_TOLERANCE` in `src/config.ts`), the item says
  "looks like an N:1 split" and gives the `add_action` row to paste into `decisions.csv`. NSE's list
  lacks ETF unit splits. It is only a suggestion: check the prices (a bad opening print with a flat close
  can look the same) before pasting. Consolidations get no suggestion.
  **Dividends**: they are not Corporate Actions and never adjust a price (GLOSSARY.md). When NSE lists one
  going ex after the previous Daily Bar, up to and including the break's date, the item quotes it, so a
  large payout can be dismissed.
  **Rights issues**: an item for a break or a missing jump over a rights ex-date shows the TERP factor
  beside the observed one (previous close ÷ ex-date open, unadjusted), and the factor applied that day if
  other actions share it. A deep-discount issue often moves far less than TERP says: to use the market's
  factor, add a `reject_action` and an `add_action` for the ex-date. `reject_action` drops every action
  listed that day, so the `add_action` factor must cover them all, which the observed factor does. Its
  type is still `rights`, so a Portfolio points it out without suggesting a new number of shares. A split
  or bonus it also covers is then not suggested to a Portfolio.
- **Action with no visible jump**: an applied action that changes prices (factor other than 1)
  where, on unadjusted bars, the first bar on/after the ex-date shows no jump of about that
  factor: neither (previous close ÷ open) nor (previous close ÷ close) is within the jump
  threshold (20%) of the factor, relative to the factor. Small factors therefore pass easily.
  Actions with no bar on one side of the ex-date are not reported, nor are those that went ex while the
  Security didn't trade for more than 14 days: a move the factor doesn't explain is a Suspected Break.
- **No interpretation** / **rejected interpretation**: from #0005.

Each item has an ID built only from what it is about, so it survives rebuilds:
`break:SYMBOL:DATE`, `no-jump:SYMBOL:EX_DATE`, `no-interpretation:<hash>` and
`rejected-interpretation:<hash>` (first 10 hex of the SHA-1 of the exact description).
Each shows the unadjusted and adjusted prices two bars before and after the date.

## Review Decisions

`review/decisions.csv` (git-tracked, never written by the pipeline) is the only way a
person changes the output (ADR 0001). The next `build` applies it, and `yarn review`
stops listing what was decided. Columns: `decision,item,symbol,date,factor,type,note`.
Name what a row is about either by its review item ID in `item`, or by `symbol` and
`date` (not both). `note` is free text for your future self.

| `decision`       | Needs                                         | Effect                                                                                  |
| ---------------- | --------------------------------------------- | --------------------------------------------------------------------------------------- |
| `add_action`     | `break:SYMBOL:DATE` or symbol + ex-date, `factor`, `type` | Applies an Adjustment Factor NSE's list lacks; bars before the ex-date are divided by it. |
| `reject_action`  | `no-jump:SYMBOL:EX_DATE` or symbol + ex-date  | Ignores every Corporate Action NSE lists for that Security on that ex-date.             |
| `dismiss_break`  | `break:SYMBOL:DATE` or symbol + date          | Drops a Suspected Break that is a genuine price move. Prices are unchanged.             |
| `confirm_demerger` | `demerger:SYMBOL:EX_DATE` or symbol + ex-date; `factor` optional | Applies a demerger NSE lists. A blank `factor` accepts the estimate (previous close ÷ ex-date open); a `factor` replaces it. |
| `symbol_reused`  | `break:SYMBOL:DATE` or symbol + the new company's first date | Starts a new Security for the symbol from that date (see "Securities and renames"). |
| `symbol_renamed` | `rename:OLD:NEW:DATE`                         | Makes one Security of the two symbols; NEW takes over on that date, its first Daily Bar. |
| `reject_rename`  | `rename:OLD:NEW:DATE`                         | Keeps the two Securities apart and stops listing the pair.                              |

`factor` is a positive number or a ratio, not 1 (blank is allowed only for `confirm_demerger`): `2` (bonus 1:1), `10` (10→1 split),
`1/10` (consolidation). It multiplies with any factor NSE lists on the same ex-date.
`type` is for `add_action` only: `split`, `bonus`, `consolidation` (also for shares cancelled in a capital
reduction), `rights` or `demerger`. For the first three the factor is also how many shares each one became.

```csv
decision,item,symbol,date,factor,type,note
add_action,break:RELIANCE:2024-10-28,,,2,bonus,Bonus 1:1 missing from the NSE list
reject_action,,SUNEX,2024-11-03,,,NSE listed it in error
dismiss_break,break:UPCO:2024-10-11,,,,,F&O stock with no price band
symbol_reused,,NEWOWNER,2025-06-02,,,Another company's ISIN
symbol_renamed,rename:RUCHI:PATANJALI:2022-07-13,,,,,Renamed to Patanjali Foods
confirm_demerger,demerger:SIEMENS:2025-04-07,,,,,Estimate matches the price discovery open
confirm_demerger,,RAYMOND,2025-05-14,3,,Ratio from the scheme document
```

A row that does not apply makes `build` fail, naming the row, and nothing changes:
an unknown decision, bad date or factor, an item of the wrong kind, a symbol with no bars
on both sides of an added ex-date, an action to reject that NSE does not list, a demerger
to confirm that NSE does not list (or that was rejected), an estimate to accept when there
is none, a break to dismiss that is not there, a reused symbol with no bars on both sides of the
date, or the same thing decided twice. A `reject_action` or
`dismiss_break` going stale (NSE drops the action, an interpretation now explains the break)
fails the same way, so delete the row. An `add_action` is only checked for bars on both
sides of its ex-date, not against the break it was named after, and it multiplies with any
factor NSE lists on that ex-date: if NSE later lists the action you added, delete your row.
Decisions are applied in this order: reused symbols split Securities, rejected actions leave the list, confirmed demergers
get their factor, added actions join it, then breaks are found and dismissals applied, so a dismissal refers to a break as it
stands after the other two. `yarn review` re-reads `decisions.csv` only for rejected
actions and confirmed demergers; breaks come from the last `build`, so re-run it after editing decisions.
Deleting `decisions.csv` and rebuilding restores the undecided state; the database keeps
nothing that is not in git.

## Queries

```sql
SELECT trade_date, series, open, high, low, close, traded_qty
FROM core.daily_bar WHERE symbol = 'RELIANCE' ORDER BY trade_date;
```

Every Staged Row traces to its source: `source_file` (relative to `files/`) and
`line_number` (1-based, header is line 1).
