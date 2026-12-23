---
status: ready
type: AFK
blocked_by: ["0011"]
---

# Fetch corporate actions through Chrome

## What to build

`yarn fetch` can no longer download the corporate actions list: on 2026-12-23 it failed three times with `fetch failed`, while the other downloads worked. A real Chrome window gets it. Use one for this snapshot only; the other downloads stay as they are.

What worked by hand on 2026-12-23:

- Start the installed Google Chrome with a throwaway profile and a visible window.
- Open `https://www.nseindia.com/companies-listing/corporate-filings-actions`, which redirects to `www.nseindia.in`, and give it about 10 seconds.
- From inside that page, fetch the relative path `/api/corporates-corporateActions?index=equities&from_date=..&to_date=..`.

Save the response body byte for byte, as `fetch` does now. A headless window was not tried.

## Acceptance criteria

- [ ] `yarn fetch` saves `reference/corporate-actions/<today>.json` from a real NSE run
- [ ] Chrome is closed afterwards, also when the download fails
- [ ] A missing Chrome or a failed download is reported as other fetch failures are, and the rest of the run carries on
- [ ] An error page is never saved as a snapshot
- [ ] `pipeline/README.md` says that fetch needs Chrome

## Blocked by

- #0011
