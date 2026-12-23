---
status: ready
type: AFK
blocked_by: ["0028"]
---

# Start Factors on 2025-10-01, as decided

## What to build

ADR 0005 and #0024 both say Factors start on 2025-10-01. `FACTOR_START_DATE` in `pipeline/src/config.ts` was set to 2026-10-01, and `pipeline/README.md` repeats that. So only the Trading Days since October 2026 have Factors, and Screen Results and Market Health have no history before then. The commit for #0024 gives no reason, so treat it as a mistake: the decision stands and the code changes.

- Set `FACTOR_START_DATE` to 2025-10-01 and correct `pipeline/README.md`.
- `screenFactors.test.ts` relies on the configured default in "has a row for every Trading Day from 1 Oct 2026". Its fixture days start on 2025-09-01, so update what it expects.
- Rebuild the real database. Check first that no other `build` or `daily` is running against it.

**Build time.** The Factor step took about 26s for 56 Trading Days (#0028). This change gives it roughly 300, so expect a few minutes if the time grows in proportion. Measure it before deciding whether to optimise.

**Known limit, unchanged.** The oldest equity list snapshot is from 2026-11-13, so companies delisted before then are missing from earlier days. The longer history makes this matter more: comparing Screens over past days will look somewhat better than it really was.

## Acceptance criteria

- [ ] After `build`, there are Factor rows for every Trading Day from 2025-10-01 to the latest, and none before
- [ ] The Factors of days that already had them are unchanged
- [ ] 1y Factors on 2025-10-01 are present for Securities with enough history, not all null
- [ ] The time the Factor step takes on the real database, before and after, is recorded in this issue
- [ ] `/market-health` still loads in under a second over the 1Y range (#0030), now that the range is full; record the time here
- [ ] `config.ts`, `pipeline/README.md`, #0024 and ADR 0005 all give the same date

## Blocked by

- #0028
