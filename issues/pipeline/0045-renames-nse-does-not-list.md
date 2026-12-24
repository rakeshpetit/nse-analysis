---
status: ready
type: AFK
blocked_by: ["0044"]
---

# Renames NSE doesn't list

Part of #0042, which has the decisions and the measurements behind them.

## What to build

NSE's symbol change list lacks some renames, so one company becomes two Securities and its history breaks.

- `build` finds two Securities that are probably one: they share an ISIN, or one stops just as another with a similar company name starts. ISINs come from the Corporate Actions list and from the old files in `files/legacy/`, which have to become a small committed reference file so that a rebuild doesn't depend on them.
- `yarn review` lists each pair with the evidence and the row to paste.
- A new Review Decision, `symbol_renamed`, joins the two from the new symbol's first day. It is validated like the others.

## Acceptance criteria

- [ ] These are each one Security with an unbroken history: PHILIPCARB → PCBL, BURGERKING → RBA, RUCHI → PATANJALI, WABCOINDIA → ZFCVINDIA, SHRIRAMEPC → SEPC, INTEGRA → ESSENTIA, DALALSTCOM → KEEPLEARN, PDSMFL → PDSL
- [ ] The user has confirmed or dismissed every pair found
- [ ] Two companies that traded on the same day are never suggested as one
- [ ] Tests cover a shared ISIN, a similar name with a different ISIN, and a `symbol_renamed` row that doesn't apply

## Blocked by

- #0044
