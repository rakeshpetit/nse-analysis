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
- `app/screens.ts`: each Screen's filters, ranking Factor and direction, which thresholds a page can change, and how many Securities it can show. Changing one needs no rebuild.
- `app/routes/screens.tsx` and `screen.tsx`: `/screens` lists the Screens; `/screens/:slug` shows one Screen Result, ranked from the Factors the pipeline built, for the latest Trading Day or `?date=YYYY-MM-DD` (a day with no Factors is a 404). It shows the first 30, or `?show=50` or `?show=100`. A form changes the thresholds the Screen has; only the changed ones go in the URL, e.g. `?maxBeta=1` ([ADR 0006](../docs/adr/0006-custom-filters-live-in-the-url.md)), and one that isn't a number is a 404. Every Screen's table includes Positive Days 1y, which is information only. Where a Screen limits Beta or Market Cap, a Security missing that value doesn't pass; if it passes every other filter, the page names it above the table. The close and MA 200 are Adjusted; Market Cap uses the unadjusted close.
- `app/routes/company.tsx`: `/companies/:symbol`, headed by the company's name (the symbol where none is known; the symbol is shown beneath a name), one Security's Adjusted close as a `lightweight-charts` line (`app/PriceChart.tsx`) with Adjusted daily volume as a histogram pane beneath it, with 3M/6M/1Y ranges (`?range=`, default 1Y) counted from the latest Trading Day in the database. The symbol is the Security's current one; an unknown or retired symbol is a 404.
- `app/routes/market-health.tsx`: `/market-health` shows, for the liquid part of the Universe (Median Turnover 1y of at least ₹1 crore that day), the share above each of MA 20/50/100/200, advances and declines against the previous Adjusted close, and the share with a positive 1-year return: the latest day's values, then three charts (`app/MarketChart.tsx`) with the same 3M/6M/1Y ranges. It only covers days that have Factors. Known limit: the Universe uses NSE's equity list, whose oldest snapshot is from 2026-11-13, so companies delisted before then are missing from earlier days and those days look slightly healthier than they were. This would need fixing before any backtesting.
- `app/format.ts`: Indian digit grouping (`18,07,135 Cr`) and signed percentages.
- `test/`: data-access tests against a real, migrated Postgres.

A pipeline schema change can break the queries; the tests run against the pipeline's migrations so
that shows up as a failure here.
