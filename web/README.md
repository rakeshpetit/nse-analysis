# NSE web

The front-end: a React Router v7 app (framework mode) whose server loaders read the pipeline's
Postgres tables directly. See [ADR 0004](../docs/adr/0004-web-reads-pipeline-tables-directly.md),
[GLOSSARY.md](../GLOSSARY.md) and the [web issues](../issues/web). It shares no code with `packages/`.

## Setup

```sh
asdf install                      # Node pinned in .tool-versions
yarn install                      # from the repo root
export DATABASE_URL=postgres://localhost/nse_pipeline
```

The database must already hold pipeline data: from `pipeline/`, run `yarn migrate`, `yarn fetch`
and `yarn build` (or `yarn daily`).

### Portfolio

`/portfolio` records real money in one SQLite file ([ADR 0008](../docs/adr/0008-portfolio-in-its-own-sqlite-file.md)).
It only exists where `PORTFOLIO_FILE` gives that file's path:

```sh
export PORTFOLIO_FILE="$(git rev-parse --show-toplevel)/portfolio/portfolio.sqlite"
```

- Without it, `/portfolio` is a 404 and nothing links to it. Never set it on the public server: there is no login.
  `yarn start` also answers other machines on your network, so with it set use `HOST=127.0.0.1 yarn start`.
- With no file at the path, the page offers to start a new Portfolio and creates nothing until asked.
- `portfolio/` is gitignored and outside the Docker image, so nothing backs it up, and `git clean -fdx` deletes it.
- **Export** downloads a complete, dated copy to keep in Google Drive. The page warns when an entry has been added, changed
  or deleted since, or a Strategy or Rebalance Plan saved. An export counts once the browser has the whole file. The file itself records its exports, so an imported copy counts as backed up.
- **Import** (`/portfolio/import`) replaces the whole Portfolio, even one that is damaged. The replaced file stays in the same
  directory as `portfolio-replaced-<date>-<time>.sqlite`; delete it yourself when you no longer need it.
- **Rebalance Plans** (`/portfolio/plans`) say what the Strategy calls for each month. Paste a Backtest link to set the Strategy,
  then make a plan after `yarn daily` on the month's last Trading Day. The app has no holiday calendar, so you say when: it shows
  the date of its data, and warns when a weekday is missing or left in the month. Nothing is sent to a broker.
- **Export as CSV** is for a spreadsheet and can't be imported: one row for each trade, with its share of the day's charges, and
  one for each other entry. Its last column adds up to the cash, which dividends are not in. It leaves out deleted entries and earlier versions.
- Names and export times use the clock of the machine running the app.

## Commands

Run from `web/`:

| Command          | What it does                                                          |
| ---------------- | --------------------------------------------------------------------- |
| `yarn dev`       | Dev server on http://localhost:5173. Needs `DATABASE_URL`.            |
| `yarn build`     | Production build into `build/`.                                       |
| `yarn start`     | Serves the production build. Needs `DATABASE_URL`.                    |
| `yarn test`      | vitest. Needs a local Postgres; each test file creates and drops its own database, migrated with `../pipeline/migrations`. |
| `yarn typecheck` | `react-router typegen` then `tsc --noEmit`.                           |

Use `yarn test <file>` for one file, not `yarn vitest`: that runs the pipeline's copy of vitest, and the cache
they share then makes `yarn test` fail (`node_modules/.bin/vitest --clearCache` fixes it).

`TEST_ADMIN_URL` overrides the database used to create test databases
(default `postgres://localhost/postgres`).

## Layout

- `app/data.server.ts`: the data-access module. Every query of the pipeline's database lives here, and its connections are
  opened with `default_transaction_read_only=on`, so a write fails. The pipeline stays the only writer.
- `app/routes/`: one file per page. `/` is the Top 30 Securities by Market Cap on the latest Trading Day, with each company's name (the symbol where none is known).
- `app/screens.ts`: each Screen's limits, ranking Factor and direction, which values a page can filter by, and how many Securities it can show. Changing one needs no rebuild.
- `app/routes/screens.tsx` and `screen.tsx`: `/screens` lists the Screens; `/screens/:slug` shows one Screen Result, ranked from the Factors the pipeline built, for the latest Trading Day or `?date=YYYY-MM-DD` (a day with no Factors is a 404). It shows the first 30, or `?show=50` or `?show=100`. A “Filters” panel, hidden until opened, takes a min and a max for Market Cap (₹ Cr), Absolute Return 1y, Sharpe Return 1y, Beta, Volatility 1y, Positive Days 1y, Circuit Hits 1y, Median Turnover 1y (₹ Cr) and Distance from 52-week High, plus Averaged Sharpe Return where the Screen ranks by it. It is filled with the Screen's own limits. Its “Close above” choice (None, MA 200, 100 or 50) is `?aboveMa=`, and the Backtest page offers it too. Sharpe Based Momentum, Low Volatility and Low Beta also offer a “Time period”, their Ranking Window: 12 months, or `?rankingWindow=9` or `6`. It sets which Sharpe Return, Volatility and Beta the Screen ranks by, filters by (under the same parameters) and shows, and applies to a whole Backtest. A Security still needs its 1y Factors to be ranked. Only the changed ones go in the URL, e.g. `?maxBeta=1`; an empty one, e.g. `?minAbsoluteReturn=`, removes the Screen's own ([ADR 0006](../docs/adr/0006-custom-filters-live-in-the-url.md)), and one that isn't a number is a 404. A Security missing a limited value doesn't pass; if it breaks no limit, the page names it above the table. The close and moving averages are Adjusted; Market Cap uses the unadjusted close.
- `app/routes/backtest.tsx`: `/screens/:slug/backtest`, linked from each Screen with its changed limits, runs a Backtest of that Screen on request and stores nothing. `?start=`, `?end=`, `?stocks=`, `?exitRank=` (empty for none), `?trimLimit=` (a percentage, none by default; [#0057](../issues/web/0057-trim-oversized-holdings.md)) and `?seed=` change its settings; the URL leaves out the ones at their default, and an invalid one is explained on the page. The Screen's filters only decide what is bought: Exit Limits, such as `?exitMaxVolatility=60` or `?exitAboveMa=100` (`app/exitLimits.ts`), decide what is sold besides rank ([#0053](../issues/web/0053-optional-exit-rules.md)). The trading rules ([#0040](../issues/web/0040-backtest-a-screen.md)) are in `app/backtest.ts`, which makes no queries itself: `backtestMarket` in the data-access module gives it ranks, prices and Adjustment Factors.
- `app/routes/company.tsx`: `/companies/:symbol`, headed by the company's name (the symbol where none is known; the symbol is shown beneath a name), one Security's Adjusted close as a `lightweight-charts` line (`app/PriceChart.tsx`) with Adjusted daily volume as a histogram pane beneath it, with 3M/6M/1Y/3Y/5Y/All ranges (`?range=`, default 1Y) counted from the latest Trading Day in the database, or between `?start=` and `?end=` (`app/chartDates.ts`; an end alone shows the year up to it). Stock links from a Screen pass its Trading Day as `end`, and those from a Backtest pass the day that purchase was made and the day it was sold (the Backtest's end if it never was). The symbol is the Security's current one; an unknown or retired symbol is a 404.
- `app/routes/market-health.tsx`: `/market-health` shows, for the liquid part of the Universe (Median Turnover 1y of at least ₹1 crore that day), the share above each of MA 20/50/100/200, advances and declines against the previous Adjusted close, and the share with a positive 1-year return: the latest day's values, then three charts (`app/MarketChart.tsx`) with the same 3M/6M/1Y ranges. It only covers days that have Factors.
- `app/routes/portfolio.tsx` and `portfolio-entry.tsx`: `/portfolio` shows a Portfolio's value, profit, costs, Holdings, past sales and every entry; `/portfolio/entries/new?kind=trades` (or another of `ENTRY_KINDS` in `app/portfolioForm.ts`) and `/portfolio/entries/:id` add, edit and delete one ([#0058](../issues/web/0058-record-portfolio-transactions.md)). They open the file through `app/portfolioAccess.server.ts`, which makes them a 404 without `PORTFOLIO_FILE`.
- `app/routes/portfolio-import.tsx`, `portfolio-export.ts` and `portfolio-csv.ts`: import, export and the CSV ([#0059](../issues/web/0059-import-and-export-the-portfolio.md)). `app/portfolioImport.server.ts` checks a file and swaps it in, and `app/portfolioCsv.ts` writes the CSV.
- `app/routes/portfolio-gains.tsx` and `portfolio-gains-csv.ts`: `/portfolio/gains` lists the sales of each financial year with their short-term and long-term gains, and `/portfolio/gains.csv` exports them ([#0062](../issues/web/0062-portfolio-realised-gains-by-year.md), which links the tax rules). The rules are in `app/realisedGains.ts`.
- `app/routes/portfolio-plans.tsx` and `portfolio-plan.tsx`: `/portfolio/plans` sets the Strategy and makes and lists the Rebalance Plans, and `/portfolio/plans/:id` shows one as it was saved beside the trades entered since ([#0063](../issues/web/0063-rebalance-plan.md)). `app/strategy.ts` turns a Backtest link into a Strategy with every setting in full, `app/rebalancePlan.ts` makes a plan, compares it and works its purchases out again, and `app/planPreparation.server.ts` reads what a plan starts from.
- `app/tradingRules.ts`: the rules that a Backtest and a Rebalance Plan share. Change them here, so that both change.
- `app/portfolioFile.server.ts`: the only module that opens the Portfolio file. An entry is stored as JSON, and each edit or deletion adds a version. The file has a schema version (`user_version`), and one from an older version is upgraded when it is opened: to change the schema, add to `SCHEMA_UPGRADES`.
- `app/pendingActions.ts`: which Corporate Actions of the Holdings are still to be recorded, from `adjusted.corporate_action` ([#0061](../issues/web/0061-portfolio-corporate-actions-and-dividends.md)). `app/CorporateActionsToCheck.tsx` shows them on `/portfolio`, to confirm, correct or dismiss. An answer is an entry like any other, so deleting a dismissal brings the suggestion back.
- `app/portfolioPerformance.ts`: values the Holdings at the latest unadjusted closes, which `portfolioMarket` in the data-access module reads, and works out profit and returns ([#0060](../issues/web/0060-portfolio-holdings-and-performance.md)). `app/xirr.ts` solves the yearly return.
- `app/portfolioNav.ts`: works out the NAV of every Trading Day from the entries and the closes `navMarket` reads, and lists the days valued at an older close ([#0064](../issues/web/0064-portfolio-daily-nav.md)). `app/PortfolioNavSection.tsx` shows it on `/portfolio`.
- `app/shareLots.ts`: matches each sale to the oldest shares, for both the profit and the gains for tax. What differs between them is in its `CostRules`.
- `app/portfolio.ts`: works out cash and quantities from the entries, and splits a day's charges across its trades. `app/portfolioForm.ts` reads a submitted entry. Money is in whole paise and trade prices in ten-thousandths of a rupee (`app/money.ts`), so nothing is rounded by floating point.
- `app/DatePicker.tsx`: the calendar for the Screen page's Trading Day and the start and end dates of the Backtest and company pages. Only Trading Days can be picked. Without JavaScript each falls back to a plain browser control.
- `app/format.ts`: Indian digit grouping (`18,07,135 Cr`) and signed percentages.
- `test/`: data-access tests against a real, migrated Postgres, and Portfolio tests against temporary files.

A pipeline schema change can break the queries; the tests run against the pipeline's migrations so
that shows up as a failure here.
