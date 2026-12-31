---
status: ready
type: AFK
blocked_by: ["0061"]
---

# Show realised gains by financial year

## What to build

For each financial year (April to March), list the Portfolio's sales with their short-term and long-term gains and the totals of each, with a CSV export. It doesn't calculate the tax.

- Sales are matched to the oldest shares first. One sale can have both short-term and long-term parts.
- Tax counts some things differently from the profit in #0060: STT isn't deducted, and bonus shares have their own purchase date and no cost. Check these rules and the holding period against an official source when building, and link it here.
- The page says that the demat account also holds shares outside the Portfolio. If the same Security is among them, tax matches the oldest shares in the whole account and these figures are wrong. File from the broker's tax statement.

## Acceptance criteria

- [ ] Tests cover a sale just under, at and just over the long-term holding period, one split across both, and a sale after a split and after a bonus
- [ ] Tests cover sales on 31 March and 1 April
- [ ] The note about shares outside the Portfolio is on the page and in the CSV
- [ ] The page says why its gains can differ from the profit on `/portfolio`

## Out of scope

- Calculating the tax due
- Setting off or carrying forward losses
- Tax on dividends

## Blocked by

- #0061
