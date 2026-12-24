---
status: done
type: AFK
blocked_by: []
---

# Renames NSE doesn't list

Part of #0042, which has the decisions and the measurements behind them.

## What to build

NSE's symbol change list lacks some renames, so one company becomes two Securities and its history breaks.

- `yarn review` finds two Securities that are probably one: one stops before the other starts, and their ISINs name the same company's equity (the ISIN changes with a capital change, the issuer part doesn't). ISINs come from the Equity List and `reference/past-companies.csv`, collected from the Corporate Actions list and the old files. Similar company names are not used: on this data they only added a false pair, PSL and EPL.
- It lists each pair with the evidence and the rows to paste.
- Two new Review Decisions, validated like the others: `symbol_renamed` joins the two from the new symbol's first day, and `reject_rename` keeps them apart.

## Acceptance criteria

- [x] These are each one Security with an unbroken history: PHILIPCARB → PCBL, BURGERKING → RBA, RUCHI → PATANJALI, WABCOINDIA → ZFCVINDIA, SHRIRAMEPC → SEPC, INTEGRA → ESSENTIA, DALALSTCOM → KEEPLEARN, PDSMFL → PDSL
- [x] The user has confirmed or dismissed every pair found
- [x] Two companies that traded on the same day are never suggested as one
- [x] Tests cover a shared ISIN, a new ISIN of the same company, and a `symbol_renamed` row that doesn't apply

## Result

28 pairs were found: 12 are joined and 16 kept apart, as the user approved on 24 Dec 2026.

## Blocked by

None
