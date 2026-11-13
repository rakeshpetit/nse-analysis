# Screen Results are recomputed, never frozen

We want a history of Screen Results, so we can open the Sharpe Based Momentum top 30 for any past Trading Day and see which Securities have moved in or out. We decided that every `build` recomputes Factors from scratch for every Trading Day from a configured start date (2026-10-01) to the latest, the same way it derives everything else (ADR 0001). The web derives each Screen Result from that day's Factors when the page is asked for. Nothing is saved once and kept. The PR Archives and Bhavcopies behind every in-scope day are kept on disk, so any day can always be recreated.

The cost is that a past Screen Result can change after you've seen it. If a Review Decision later adds a Corporate Action that NSE left out, the Adjusted prices before it change, and so can the Factors and rankings of past days. The 13 Nov list opened on 20 Dec shows what the list *should* have been on 13 Nov, not a record of what the page showed that day.

## Considered Options

- **Freeze each day's Screen Result when it's first computed.** Rejected: it keeps known data errors forever, it is the only state a rebuild from `files/`, `reference/` and `review/` couldn't reproduce, and it breaks ADR 0001. It also can't be added later for days already gone. If we ever need a record of exactly what was shown, that's a separate snapshot feature, not a change to this one.

## Consequences

- Moving the start date earlier is a config change, limited only by how far back Raw Files go and the 1-year Lookback Window.
- `build` time grows with every Trading Day after the start date. Recomputing a few hundred days of window-function SQL is expected to stay cheap. If it doesn't, cache by input rather than freeze.
