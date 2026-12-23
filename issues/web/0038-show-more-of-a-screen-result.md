---
status: ready
type: AFK
blocked_by: []
---

# Show 30, 50 or 100 Securities of a Screen Result

## What to build

A Screen's page shows only the first 30 of its Screen Result (`SCREEN_SHOWN_COUNT`). Add a choice of 30, 50 or 100 next to the Trading Day. The result is already ranked in full and cut in the page's loader, so filters and ranking don't change.

- **URL.** `?show=50` or `?show=100`, next to `?date=`. Without it the page shows 30. Any other value gives a 404, like an unknown date.
- **Heading.** It keeps saying how many are shown and how many pass. When fewer pass than were asked for, all of them are shown.
- Changing the Trading Day keeps the choice, and the other way round.

The home page's Top 30 Securities by Market Cap is not a Screen and doesn't change.

## Acceptance criteria

- [ ] Every Screen offers 30, 50 and 100, and shows 30 by default
- [ ] The ranks and order of the first 30 are the same whichever is chosen
- [ ] The choice and the Trading Day are both kept when the other changes, also without JavaScript
- [ ] An unsupported value gives a 404
