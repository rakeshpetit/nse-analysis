---
status: ready
type: AFK
blocked_by: ["0033"]
---

# Fine-tune a Screen's filters from its page

Not prioritised yet: wanted eventually, after the fixed Screens have been used for a while.

## What to build

The simplest version of custom filters. A Screen's page gets a small form with the thresholds that Screen already uses, filled with its own values. Submitting puts the changed ones in the URL, next to `?date=`, and shows the resulting Screen Result. Nothing is saved ([ADR 0006](../../docs/adr/0006-custom-filters-live-in-the-url.md)).

- **What can change.** Only numeric thresholds the Screen already has, such as minimum Absolute Return 1y, maximum Beta or minimum Market Cap. Series, the MA 200 filter, the ranking Factor and direction stay fixed.
- **URL.** It holds only values that differ from the Screen's own, so a plain link always means the fixed Screen. A value that isn't a number gives a 404, like an unknown date.
- **Changed state.** When any threshold differs, the page says so and links back to the fixed Screen. Changing the Trading Day keeps the thresholds.

## Acceptance criteria

- [ ] With no thresholds in the URL, every Screen's result is unchanged
- [ ] Changing a threshold changes the result, and opening the same URL again gives the same result
- [ ] The page shows when thresholds differ from the Screen's own, and one link resets them
- [ ] Changing the Trading Day keeps the thresholds, and the other way round
- [ ] A malformed value gives a 404 and never reaches the query

## Out of scope

- Saved or named Screens
- Adding a filter the Screen doesn't have, changing its ranking, or `A >= B` filters

## Blocked by

- #0033
