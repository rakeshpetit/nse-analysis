# Custom filters live in the URL, not in saved Screens

Screens are fixed definitions in `web/` code, and we want to fine-tune their thresholds from the page eventually. When we do, the changed thresholds go in the page's URL, on top of a fixed Screen's own values, and nothing is stored. A variation is kept by bookmarking it. This is the simplest way to get there, and it keeps the web app read-only (ADR 0004). A variation worth keeping for good becomes a fixed Screen in code.

## Considered Options

- **Named, saved Screens**, as momoindiascreener has. Rejected for now: the web app would need somewhere to write, which ADR 0004 rules out, and the saved Screens would be state that a rebuild can't reproduce (ADR 0001).

## Consequences

- Renaming or removing a threshold's URL parameter breaks bookmarks that use it.
- There is no list of variations in the app.
