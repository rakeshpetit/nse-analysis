# Custom filters live in the URL, not in saved Screens

Screens are fixed definitions in `web/` code, and their limits can be fine-tuned from the page, including by limiting a value the Screen itself doesn't. The changes go in the page's URL, on top of the fixed Screen's own limits, and nothing is stored. A variation is kept by bookmarking it. This is the simplest way to get there, and it keeps the web app read-only (ADR 0004). A variation worth keeping for good becomes a fixed Screen in code.

The same goes for a Screen's Ranking Window (`rankingWindow`). It decides which window the limits on Sharpe Return, Volatility and Beta apply to, so those limits keep one parameter each instead of one per window.

## Considered Options

- **Named, saved Screens**, as momoindiascreener has. Rejected for now: the web app would need somewhere to write, which ADR 0004 rules out, and the saved Screens would be state that a rebuild can't reproduce (ADR 0001).

## Consequences

- A parameter that is absent means the Screen's own limit, and one that is empty means no limit. So changing a Screen in code also changes what old bookmarks show, except for the limits they name.
- Renaming or removing a limit's URL parameter breaks bookmarks that use it: they silently lose that limit. This happened to `minShareOf52wHigh` and `minMedianTurnover` (in rupees) when they became `maxBelow52wHigh` and `minMedianTurnoverCr`.
- There is no list of variations in the app.
