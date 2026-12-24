---
status: done
type: AFK
blocked_by: []
---

# Pick dates from a calendar

## What to build

The Screen page chooses its Trading Day from a dropdown of every day, and the Backtest page uses the browser's own date inputs. Use one calendar picker for all three.

## Acceptance criteria

- [x] Only Trading Days can be picked; a Backtest offers none before its earliest start date
- [x] Picking a Trading Day on a Screen shows it at once, keeping the filters and the number shown
- [x] A month and year can be jumped to directly
- [x] Both pages still work without JavaScript
