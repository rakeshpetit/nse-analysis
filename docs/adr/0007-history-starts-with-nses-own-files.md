# History starts with NSE's own files, in October 2019

Supersedes [ADR 0002](0002-scope-starts-september-2024.md). Backtests over one market phase don't tell us much, so we want more years. We decided that `files/` holds only what NSE itself serves, and that history goes back as far as that does: NSE's archive has `sec_bhavdata_full` from 2019-10-01. The converted and third-party files we had are kept in `files/legacy/` and never read by `load`. A year of Daily Bars is needed before the first 1y Factors, so Backtests can start in January 2021.

## Considered Options

- **Write loaders for the old files.** Rejected: they mix three layouts, some of them third-party, and NSE serves clean ones for almost the same period.
- **Go back to January 2019 with the price data in the PR Archives**, so that Backtests could trade through the 2020 crash. Rejected: it needs a second loader and has no delivery figures.

## Consequences

- No Backtest covers the crash itself. It is only in the first year's Factors.
- Market Cap is unknown before February 2024, when NSE's Market Cap Files start.
- Bhavcopies still carry no ISIN, so identity relies on symbols, NSE's symbol changes and Review Decisions.
