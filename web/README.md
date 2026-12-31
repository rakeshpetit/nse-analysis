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

## Commands

Run from `web/`:

| Command          | What it does                                                          |
| ---------------- | --------------------------------------------------------------------- |
| `yarn dev`       | Dev server on http://localhost:5173. Needs `DATABASE_URL`.            |
| `yarn build`     | Production build into `build/`.                                       |
| `yarn start`     | Serves the production build. Needs `DATABASE_URL`.                    |
| `yarn test`      | vitest. Needs a local Postgres; each test file creates and drops its own database, migrated with `../pipeline/migrations`. |
| `yarn typecheck` | `react-router typegen` then `tsc --noEmit`.                           |

`TEST_ADMIN_URL` overrides the database used to create test databases
(default `postgres://localhost/postgres`).

## Layout

- `app/data.server.ts`: the data-access module. Every query lives here, and its connections are
  opened with `default_transaction_read_only=on`, so a write fails. The pipeline stays the only writer.
- `app/routes/`: one file per page. `/` is the Top 30 Securities by Market Cap on the latest Trading Day, with each company's name (the symbol where none is known).
- `app/screens.ts`: each Screen's limits, ranking Factor and direction, which values a page can filter by, and how many Securities it can show. Changing one needs no rebuild.
- `app/routes/screens.tsx` and `screen.tsx`: `/screens` lists the Screens; `/screens/:slug` shows one Screen Result, ranked from the Factors the pipeline built, for the latest Trading Day or `?date=YYYY-MM-DD` (a day with no Factors is a 404). It shows the first 30, or `?show=50` or `?show=100`. A “Filters” panel, hidden until opened, takes a min and a max for Market Cap (₹ Cr), Absolute Return 1y, Sharpe Return 1y, Beta, Volatility 1y, Positive Days 1y, Circuit Hits 1y, Median Turnover 1y (₹ Cr) and Distance from 52-week High, plus Averaged Sharpe Return where the Screen ranks by it. It is filled with the Screen's own limits. Its “Close above” choice (None, MA 200, 100 or 50) is `?aboveMa=`, and the Backtest page offers it too. Sharpe Based Momentum, Low Volatility and Low Beta also offer a “Time period”, their Ranking Window: 12 months, or `?rankingWindow=9` or `6`. It sets which Sharpe Return, Volatility and Beta the Screen ranks by, filters by (under the same parameters) and shows, and applies to a whole Backtest. A Security still needs its 1y Factors to be ranked. Only the changed ones go in the URL, e.g. `?maxBeta=1`; an empty one, e.g. `?minAbsoluteReturn=`, removes the Screen's own ([ADR 0006](../docs/adr/0006-custom-filters-live-in-the-url.md)), and one that isn't a number is a 404. A Security missing a limited value doesn't pass; if it breaks no limit, the page names it above the table. The close and moving averages are Adjusted; Market Cap uses the unadjusted close.
- `app/routes/backtest.tsx`: `/screens/:slug/backtest`, linked from each Screen with its changed limits, runs a Backtest of that Screen on request and stores nothing. `?start=`, `?end=`, `?stocks=`, `?exitRank=` (empty for none), `?trimLimit=` (a percentage, none by default; [#0057](../issues/web/0057-trim-oversized-holdings.md)) and `?seed=` change its settings; the URL leaves out the ones at their default, and an invalid one is explained on the page. The Screen's filters only decide what is bought: Exit Limits, such as `?exitMaxVolatility=60` or `?exitAboveMa=100` (`app/exitLimits.ts`), decide what is sold besides rank ([#0053](../issues/web/0053-optional-exit-rules.md)). The trading rules ([#0040](../issues/web/0040-backtest-a-screen.md)) are in `app/backtest.ts`, which makes no queries itself: `backtestMarket` in the data-access module gives it ranks, prices and Adjustment Factors.
- `app/routes/company.tsx`: `/companies/:symbol`, headed by the company's name (the symbol where none is known; the symbol is shown beneath a name), one Security's Adjusted close as a `lightweight-charts` line (`app/PriceChart.tsx`) with Adjusted daily volume as a histogram pane beneath it, with 3M/6M/1Y/3Y/5Y/All ranges (`?range=`, default 1Y) counted from the latest Trading Day in the database, or between `?start=` and `?end=` (`app/chartDates.ts`; an end alone shows the year up to it). Stock links from a Screen pass its Trading Day as `end`, and those from a Backtest pass the day that purchase was made and the day it was sold (the Backtest's end if it never was). The symbol is the Security's current one; an unknown or retired symbol is a 404.
- `app/routes/market-health.tsx`: `/market-health` shows, for the liquid part of the Universe (Median Turnover 1y of at least ₹1 crore that day), the share above each of MA 20/50/100/200, advances and declines against the previous Adjusted close, and the share with a positive 1-year return: the latest day's values, then three charts (`app/MarketChart.tsx`) with the same 3M/6M/1Y ranges. It only covers days that have Factors.
- `app/DatePicker.tsx`: the calendar for the Screen page's Trading Day and the start and end dates of the Backtest and company pages. Only Trading Days can be picked. Without JavaScript each falls back to a plain browser control.
- `app/format.ts`: Indian digit grouping (`18,07,135 Cr`) and signed percentages.
- `test/`: data-access tests against a real, migrated Postgres.

A pipeline schema change can break the queries; the tests run against the pipeline's migrations so
that shows up as a failure here.
