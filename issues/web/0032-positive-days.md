---
status: done
type: AFK
blocked_by: ["0029"]
---

# Positive Days on every Screen

## What to build

A new Factor, Positive Days 1y, shown as a column on every Screen. It tells steady climbers apart from Securities that rose on a few big days. It's information only: no Screen filters or ranks by it. Whether it should become a filter is #0034.

- **Factor.** The percentage of the Security's daily returns in the 1y Lookback Window that are above zero. The returns are the ones Volatility 1y uses: Adjusted close against the Security's previous Daily Bar, dated after the window's first day. An unchanged close counts as not positive. Days it didn't trade are left out of both counts. It is null under the same "enough history" rule as the other 1y Factors (#0024).
- **Column.** "Positive Days 1y", as a percentage with one decimal and no plus sign, straight after Volatility 1y on all Screens. A null shows as "–".

On 22 Dec 2026, a one-off query over Averaged Sharpe Momentum gave a median of 54.1% in the top 30 and 49.2% for the other passing Securities. It counted slightly differently at the edge of the window, so use it only as a sanity check.

## Acceptance criteria

- [x] Hand-computed fixtures check the Factor, including an unchanged close, a day not traded, and a split that doesn't count as a negative day
- [x] A Security without enough history has a null Positive Days
- [x] Every Screen shows the column, and their filters, ranking and passing counts are unchanged
- [x] The other Factors are unchanged
- [x] `pipeline/README.md` documents the Factor

## Result

On the real database, the Averaged Sharpe Momentum median on 22 Dec 2026 is 54.1% in the top 30 and 49.2% for the other passing Securities. The other Factors and every Screen Result are identical to a build without this change.

## Out of scope

- Positive Days over 9, 6, 3 and 1 months

## Blocked by

- #0029
