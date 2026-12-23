---
status: done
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

- [x] A Security listed both `H` and `L` that closed at either extreme has one Circuit Hit for that day
- [x] An unlisted 2% close at the extreme counts in BE and doesn't in EQ
- [x] An unlisted 5% close at the extreme still doesn't count
- [x] Report how the Averaged Sharpe Momentum passing count changes on the real database

## Result

On the real database, latest Trading Day 23 Dec 2026:

- **Averaged Sharpe Momentum passing count: 347 before, 344 after.** AAREYDRUGS, AMANTA and TIRUPATIFL drop out.
- 151 of the 2,457 Securities with a count changed, all upwards, adding 2,119 hits (7,145 → 9,264; max 89 → 176). 36 of them went from 20 or fewer to more than 20.
- Using both rows accounts for 99 hits on 64 Securities, matching the figure above. The BE rule adds 2,020 hits on 112 Securities.

Judgement calls:

- "Unlisted" means no row at all for that symbol and Series that day. A BE close at 2% on the side opposite to the one NSE lists is not counted (5 such days in the window).
- The BE rule also applies on a day whose member is missing or empty (2026-01-12: 3 hits). The `review` message for those days now says so.

## Blocked by

- #0028
