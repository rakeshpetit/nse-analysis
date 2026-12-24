---
status: done
type: AFK
blocked_by: []
---

# Choose the dates on the company page

## What to build

The company page's chart stops at one year back, though prices go back to October 2019, and a stock
opened from a Backtest doesn't show the Backtest's dates.

- Start date and End date calendars offering only Trading Days, and 3M, 6M, 1Y, 3Y, 5Y and All
  buttons counting back from the latest Trading Day. The default stays 1 year.
- The dates are in the URL.
- A stock link on a Backtest page (Sold, Bought, Held) opens the time that purchase was held, from
  its buy to its sale, or to the Backtest's end if it was never sold. This replaces opening the
  whole Backtest period, tried first.
- A stock link on a Screen page opens the 1 year ending on the Screen's Trading Day.
- A Security listed late or no longer trading shows the prices it has. Bad dates are explained on
  the page.

## Acceptance criteria

- [x] Any start and end Trading Day can be charted, with and without JavaScript
- [x] The buttons chart their window up to the latest Trading Day
- [x] Stock links from a Backtest and a Screen open the dates above
- [x] Bad dates show a message instead of a chart
