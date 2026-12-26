---
status: done
type: AFK
blocked_by: []
---

# Volatility and Beta over 9 and 6 months

## What to build

Four more Factors in `adjusted.screen_factor`, so a Screen can choose its Ranking Window (#0055). Sharpe Return over 9 and 6 months is already there (#0028).

| Column | Definition |
| --- | --- |
| `volatility_9m`, `volatility_6m` | As `volatility_1y`, over a 9 or 6 month Lookback Window. The build already computes these for the Sharpe Returns and discards them |
| `beta_9m`, `beta_6m` | As `beta_1y`, over a 9 or 6 month Lookback Window |

The "enough history" rule applies to each window separately, as it does for the others.

## Acceptance criteria

- [x] Hand-computed fixtures check each new Factor, including a day with no Benchmark close
- [x] A Security with 6 months of history but not 9 has only the 6 month values
- [x] For every row, Sharpe Return 9m and 6m times the matching Volatility gives that window's Absolute Return
- [x] The existing Factors are unchanged on the real database
- [x] The time the Factor step takes and the table's size are recorded here, before and after (732 MB before, on 24 Dec 2026)
- [x] `pipeline/README.md` documents the new columns

## Result

On the real database, to 24 Dec 2026:

- **Existing Factors:** identical on all 3,201,954 rows.
- **Sharpe Return times Volatility:** equals the window's Absolute Return on every row that has both, to floating-point precision.
- **Factor step:** 409s, from 400s.
- **Table size:** 825 MB, from 732 MB.

## Out of scope

- Volatility and Beta over 3 months, and any other Factor over a shorter window
