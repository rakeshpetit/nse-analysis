---
status: done
type: AFK
blocked_by: ["0013"]
---

# Suspected Breaks after long trading gaps, and symbol reuse

## What we saw

Six breaks sit after a gap of more than 60 days between Daily Bars (`BURNPUR` 2025-01 → 2026-08,
`MBECL` 2024-09 → 2026-09, `SUMEETINDS` 2024-10 → 2025-06, `NEUEON`, `TAKE`, `BFUTILITIE`): suspended
stocks that resumed trading. `MBECL` (+3874%) and `SUMEETINDS` (+990%) look more like NSE reusing a
symbol for another company than like one price series.

## What to build

Report the gap in the review item (days since the previous bar) so a reviewer sees at once that it
is a resumption. Consider a separate item kind for gaps above a threshold, and a way for a Review
Decision to say "different company" (a new Security from that date).

## Acceptance criteria

- [x] A break after a long gap shows the gap
- [x] A reviewer can tell "resumed trading" from "price jumped"
- [x] A symbol reused by another company can be split into its own Security

## Outcome

None of the six is symbol reuse, so no `symbol_reused` row was added. Each has the same company name
in the Market Cap Files either side of the gap, and each ISIN in the September 2024 corporate-action
list has the same issuer code as today's equity list (TAKE, not in that list, kept its Issue Size).
`MBECL`, `SUMEETINDS` and `BURNPUR` came back with a much smaller Issue Size (a capital reduction NSE
lists no Corporate Action for), which accounts for at least part of each jump; `NEUEON` is `NTL` renamed.
