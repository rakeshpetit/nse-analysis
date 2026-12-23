---
status: ready
type: AFK
blocked_by: ["0028"]
---

# Count the Circuit Hits we miss

## What to build

Two fixes to Circuit Hits (#0028), both found in #0027.

- **Two rows on one day.** NSE's price-band member can list a symbol and Series twice on one Trading Day, once `H` and once `L`. `build` keeps only the first row, so a close at the other extreme is lost. Use both. ANTELOPUS on 2026-07-28 is an example.
- **Unlisted 2% closes in BE.** NSE leaves most of these out of the member. For Series BE only, also count an unlisted day when the close is at the day's high after a rise, or at its low after a fall, and the move is 2% within the existing band tolerance. GCSL on 2026-02-11 is an example. EQ and every other band still need NSE to list the Security.

On 23 Dec 2026, using both rows changes the 1y count of 64 Securities (99 hits). Of the closes within 0.02 points of 2% at the day's extreme since 24 Dec 2025, the member omitted 1,652 of 1,937 in BE.

Update the Circuit Hit rule in `pipeline/README.md`.

## Acceptance criteria

- [ ] A Security listed both `H` and `L` that closed at either extreme has one Circuit Hit for that day
- [ ] An unlisted 2% close at the extreme counts in BE and doesn't in EQ
- [ ] An unlisted 5% close at the extreme still doesn't count
- [ ] Report how the Averaged Sharpe Momentum passing count changes on the real database

## Blocked by

- #0028
