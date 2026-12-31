---
status: done
type: AFK
blocked_by: ["0058"]
---

# Show a Portfolio's Holdings and performance

## What to build

Show what the Portfolio owns and how it is doing, using the latest unadjusted closes in the database.

- **Summary:** current value (Holdings and cash), cash, total profit in ₹, total costs by type, and the yearly return as XIRR, which accounts for when money went in and out. Under a year, show the plain return as well, since a yearly rate from a few weeks misleads.
- **Nifty 50 comparison:** the same money added and taken out on the same dates, invested in the Benchmark at its closes. It has no costs or dividends, and the page says so.
- **Holdings:** quantity, average cost including charges, latest close, value, gain in ₹ and %, and share of the Portfolio. Each links to its company page.
- **Sold:** each past sale with its gain after costs.

Returns are labelled "after costs, before capital gains tax". The page shows the date of the prices, and a Holding with no close that day shows the date of its own.

Selling part of a Holding uses its oldest shares first, as tax does (#0062).

## Acceptance criteria

- [x] Realised gains, unrealised gains and charges not tied to a trade add up to the value less the net money put in
- [x] Tests cover XIRR with money added and taken out at different times, a partial sale, a Holding bought twice, and a Portfolio with only cash
- [x] The Benchmark comparison uses the Portfolio's own cash dates
- [x] A stale or missing price is shown with its date, never silently

## Decided while building

- Money added or taken out moves through the Benchmark at its last close on or before that day. If more is taken out than the Benchmark would be worth, the page says so and compares nothing.
- The plain return is the profit as a percentage of all the money added.
- Returns run to the date of the prices, or to the last entry if that is later.
- XIRR is blank when all the money moved on the final day, when nothing is left of it, or above 9,900% a year.
- A Holding with no close at all is counted at cost, with a warning and no gain shown.
- A DP charge is not tied to a trade even when its entry names a Security, so it is in the total profit but not in the sale's gain.

## Out of scope

- A chart of value over time
- Live prices

## Blocked by

- #0058
