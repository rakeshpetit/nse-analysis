---
status: done
type: AFK
blocked_by: ["0058"]
---

# Import, export and back up the Portfolio

## What to build

Let the user move the Portfolio file between machines and back it up to Google Drive by hand ([ADR 0008](../../docs/adr/0008-portfolio-in-its-own-sqlite-file.md)).

- **Export** downloads a complete copy named with the date and time, such as `portfolio-2026-12-31-1830.sqlite`. Dated names matter because Drive doesn't keep every old version of a file.
- **Export as CSV** downloads the events, to open in Google Sheets. It can't be imported.
- **Import** replaces the whole Portfolio with a chosen file. It first shows what both files hold (number of events, latest event date), and asks to confirm. The current file is set aside under a dated name, not deleted.
- **Backup reminder:** `/portfolio` shows when it was last exported, and warns when entries have been added, changed or deleted since.

The CSV is one file, with a row for each trade and one for each other entry. The file records its own exports, so an imported copy knows it is backed up. An edit or deletion from a page opened before an import is refused, as its entry number may now be another entry’s.

## Acceptance criteria

- [x] A file exported and then imported gives the same events, earlier versions, Holdings and cash
- [x] An export made right after an entry includes it
- [x] Importing something that isn't a Portfolio file, is damaged, or has a newer schema version is refused, and the current file is untouched
- [x] A file with an older schema version is upgraded on import
- [x] An import that fails part way leaves the current file in use
- [x] The reminder appears after an entry is added, edited or deleted, and goes after an export

## Out of scope

- Uploading to Google Drive
- A live Google Sheet
- Merging two files

## Blocked by

- #0058
