---
status: done
type: AFK
blocked_by: []
---

# Filter a Screen Result by every number it shows

## What to build

A Screen's page could only change the thresholds that Screen already had, and "Min close ÷ 52-week high" was hard to read. Offer the same filters on every Screen ([ADR 0006](../../docs/adr/0006-custom-filters-live-in-the-url.md)).

- **Filters.** Market Cap (₹ Cr), Absolute Return 1y, Sharpe Return 1y, Beta, Volatility 1y, Positive Days 1y, Circuit Hits 1y, Median Turnover 1y (₹ Cr) and Distance from 52-week High (%). Averaged Sharpe Return only where the Screen ranks by it. None for prices (Close, MA 200), Series or names. The MA 200 rule and Series stay fixed.
- **Min and max.** Every filter has both. The Screen's own limits are filled in; an empty box means no limit. "Distance from 52-week High" replaces the share of the high (0.75 is now a max of 25).
- **Columns.** Circuit Hits shows on every Screen. Distance from 52-week High and Median Turnover are new columns.
- **Missing values.** A Security with no value for a limited field doesn't pass, and is named if it breaks no limit.
- **Panel.** Hidden until "Filters (n)" is pressed, one filter per row, left of the table (above it on a narrow screen), and still open after Apply.

## Acceptance criteria

- [x] With no limits in the URL, every Screen's result is unchanged
- [x] Every filtered value is a column, and every filter takes a min and a max
- [x] Emptying a Screen's own limit removes it, and one link restores the fixed Screen
- [x] A malformed value gives a 404

## Out of scope

- Saved Screens, changing a ranking, and the home page and Market Health
