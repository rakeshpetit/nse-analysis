# The Portfolio lives in its own SQLite file

A Portfolio records real money, and no rebuild can recreate it, unlike everything else here (ADR 0001). We decided it is one SQLite file on the owner's Mac, and the only thing the web app writes to. The file holds events (purchases, sales, costs, dividends, movements of cash, confirmed Corporate Actions), and Holdings, cash and profit are always worked out from them. It also keeps each Strategy followed and each Rebalance Plan as it was shown, which no rebuild can recreate either. Everything is in the one file, so it can be exported, backed up in Google Drive and imported wherever the app runs.

## Considered Options

- **Google Sheets as the source.** Rejected: a mistyped cell or a sorted column can corrupt the record unnoticed, and the app would need Google credentials and a connection. A CSV export opens in Sheets instead.
- **The pipeline's Postgres database.** Rejected: `deploy/publish-data.sh` replaces the server's whole database on every publish, and a database is harder to back up and move than a file.
- **Storing current Holdings.** Rejected: a wrong figure couldn't be traced to its cause.

## Consequences

- The file is gitignored, so git doesn't protect it, and `git clean -fdx` deletes it. Backing it up is up to the owner, and the app says when anything has been saved since the last export.
- There is no login. The Portfolio pages only exist where the app is given a Portfolio file, and the public server must never be given one.
- One copy at a time takes entries. Importing replaces the whole file and never merges.
- Holdings refer to the pipeline's Security IDs, which come from a Security's first known symbol. Loading older data can change one, so each event also keeps the symbol of the day.
