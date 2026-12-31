---
status: done
type: AFK
blocked_by: []
---

# Record a Portfolio's transactions and cash

## What to build

A `/portfolio` page where the user types in what happened to their real money. Terms are in [GLOSSARY.md](../../GLOSSARY.md), "Real money". The storage decision is [ADR 0008](../../docs/adr/0008-portfolio-in-its-own-sqlite-file.md).

### The file

- Its path comes from `PORTFOLIO_FILE`. Without it, `/portfolio` is a 404 and nothing links to it, as on the public server.
- The default place for it is a gitignored `portfolio/` directory at the repo root, which is also outside the Docker image.
- If the path is set but no file is there, the page offers to start a new Portfolio. It never creates one unasked, as a missing file may be a lost one.
- One file holds one Portfolio. It records its own schema version, so later issues can upgrade it.

### What is entered

- **A day's trades:** one or more purchases and sales (Security, quantity, price), then that day's charges by type, as printed on the contract note: brokerage, exchange transaction charges, clearing charges, CGST, SGST, IGST, STT, SEBI turnover fees, stamp duty, other.
- **Other charges**, such as DP charges and account fees, on their own date, with an optional Security.
- **Cash:** money added to the Portfolio or taken out of it. The Portfolio keeps its own cash balance, because the broker's also covers the user's other investments.

### Rules

- A day's charges are split across its trades by value. The split adds up to the charges exactly.
- Purchases, sales and charges change the cash balance. Entries that would take it below zero are saved with a warning, since the broker's statement is the authority.
- A sale of more shares than were held on that date is refused.
- Any entry can be edited or deleted. The file keeps each earlier version.
- An entry can be dated in the past. Everything after it is worked out again.
- A Security is picked from those the pipeline knows. The event stores its Security ID and its symbol that day.

The charge types are the lines of the user's own contract note, in its order. A charge the note doesn't list goes under "other".

A contract note doesn't say which of a day's trades came first, so a day counts as a whole: shares bought and money added that day can be used that day. An edit or deletion that would leave a later sale without its shares is refused too.

## Acceptance criteria

- [x] A day with several trades and one set of charges can be entered in one go
- [x] Cash and quantities held are worked out from the events, never stored
- [x] Tests cover the split of charges adding up to the paisa, a sale of more than is held, a back-dated entry, and an edit and a deletion that keep the earlier version
- [x] Without `PORTFOLIO_FILE`, `/portfolio` is a 404 and there is no link to it
- [x] With a path to a missing file, nothing is created until the user asks
- [x] The Portfolio file is gitignored and is not in the Docker image
- [x] The connection to the pipeline's tables is still read-only
- [x] `web/README.md` covers `PORTFOLIO_FILE`

## Out of scope

- Importing a broker's files, a later feature
- A login
- More than one Portfolio in a file

## Blocked by

None
