# Web issues

Issues for the front-end in `web/`. Conventions are in [../README.md](../README.md). Architecture: [ADR 0004](../../docs/adr/0004-web-reads-pipeline-tables-directly.md).

| #    | Issue                                                                   | Type | Blocked by |
| ---- | ----------------------------------------------------------------------- | ---- | ---------- |
| 0019 | [Scaffold `web/` and the Top 30 Securities list](0019-web-scaffold-and-top-30-list.md) | AFK  | 0018       |
| 0020 | [Company page with an Adjusted Price chart](0020-company-price-chart.md) | AFK  | 0019       |
| 0021 | [Volume pane under the price chart](0021-volume-pane.md)                | AFK  | 0020       |
| 0022 | [Company names on the list and chart pages](0022-company-names.md)      | AFK  | 0019       |
| 0025 | [Screens list and the Sharpe Based Momentum page](0025-screens-and-sharpe-momentum.md) | AFK  | 0024       |
| 0026 | [Low Volatility and Low Beta screens](0026-low-volatility-and-low-beta.md) | AFK  | 0025       |
| 0027 | [Check the Screens against momoindiascreener](0027-check-screens-against-momo.md) | HITL | 0026, 0029 |
| 0029 | [Averaged Sharpe Momentum screen](0029-averaged-sharpe-momentum.md) | AFK  | 0026, 0028 |
| 0030 | [Market Health page](0030-market-health.md) | AFK  | 0025, 0028 |
| 0032 | [Positive Days on every Screen](0032-positive-days.md) | AFK  | 0029       |
| 0033 | [Moderate Beta Momentum screen](0033-moderate-beta-momentum.md) | AFK  | 0029       |
| 0034 | [Do the new filters help, and does Positive Days need a cutoff?](0034-choose-positive-days-cutoff.md) | HITL | 0031, 0032, 0033 |
| 0035 | [Fine-tune a Screen's filters from its page](0035-custom-filters.md) | AFK  | 0033       |
| 0038 | [Show 30, 50 or 100 Securities of a Screen Result](0038-show-more-of-a-screen-result.md) | AFK  | –          |
| 0039 | [Filter a Screen Result by every number it shows](0039-filter-by-every-column.md) | AFK  | –          |
| 0040 | [Backtest a Screen between two dates](0040-backtest-a-screen.md) | AFK  | –          |
| 0041 | [Choose the moving average filter](0041-choose-the-moving-average-filter.md) | AFK  | –          |
| 0047 | [Sell a Holding that has stopped trading for good](0047-sell-holdings-that-stopped-trading.md) | AFK  | –          |
| 0049 | [Start Backtests in January 2021](0049-backtest-from-january-2021.md) | AFK  | 0044 to 0048 |
| 0050 | [Pick dates from a calendar](0050-date-picker.md) | AFK  | –          |
| 0051 | [Choose the dates on the company page](0051-company-page-dates.md) | AFK  | –          |
| 0052 | [Mark a Backtest's buys and sells on the company chart](0052-backtest-trade-markers.md) | AFK  | 0051       |
| 0053 | [Choose what sells a Holding in a Backtest](0053-optional-exit-rules.md) | AFK  | –          |
| 0055 | [Choose the time period a Screen ranks by](0055-choose-the-ranking-window.md) | AFK  | 0054       |
| 0056 | [Find a Strategy that works outside a bull market](0056-strategy-with-a-risk-dial.md) | HITL | –          |
| 0057 | [Trim a Holding that grows past a limit](0057-trim-oversized-holdings.md) | AFK  | –          |
| 0058 | [Record a Portfolio's transactions and cash](0058-record-portfolio-transactions.md) | AFK  | –          |
| 0059 | [Import, export and back up the Portfolio](0059-import-and-export-the-portfolio.md) | AFK  | 0058       |
| 0060 | [Show a Portfolio's Holdings and performance](0060-portfolio-holdings-and-performance.md) | AFK  | 0058       |
| 0061 | [Record Corporate Actions and dividends in a Portfolio](0061-portfolio-corporate-actions-and-dividends.md) | AFK  | 0060       |
| 0062 | [Show realised gains by financial year](0062-portfolio-realised-gains-by-year.md) | AFK  | 0061       |
| 0063 | [Show a Portfolio's monthly Rebalance Plan](0063-rebalance-plan.md) | HITL | 0056, 0061 |
| 0064 | [Track a Portfolio's daily NAV](0064-portfolio-daily-nav.md) | AFK  | 0061       |
