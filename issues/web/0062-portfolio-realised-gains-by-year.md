---
status: done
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

- [x] Tests cover a sale just under, at and just over the long-term holding period, one split across both, and a sale after a split and after a bonus
- [x] Tests cover sales on 31 March and 1 April
- [x] The note about shares outside the Portfolio is on the page and in the CSV
- [x] The page says why its gains can differ from the profit on `/portfolio`

## Tax rules

From the Income-tax Act, 2025, which applies from 1 April 2026. The wording was read in the [Bill as Lok Sabha passed it](https://prsindia.org/files/bills_acts/bills_parliament/2025/Bill_as_passed_by_LS_Income_Tax_(No.2)_Bill.pdf). The Income Tax Department's [copy of the Act as amended in 2026](https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf) is the one to check against, but it refuses automated downloads, so it wasn't read.

- **Holding period**, section 2(101): a listed security is short-term when held for "not more than" 12 months "immediately preceding the date of its transfer". So a sale on the anniversary of the purchase is short-term, and one the day after is long-term.
- **Oldest first**, section 67(7): cost and holding period of securities held with a depository are matched first in, first out.
- **STT**, section 72(3)(b): not deducted. Section 72(1) allows the cost of the shares and "expenditure incurred wholly and exclusively in connection with such transfer".
- **Bonus shares**, sections 90(6)(d) and 2(101)(c): they cost nothing, and are held from "the date of the allotment".
- **Demerger**, section 2(101)(c): the time the old shares were held counts.

## Decided while building

- A bonus's entry can have the date the shares were allotted. Without one, they count from the ex-date, which can make a sale look long-term a few days too early.
- **DP charges are not deducted, and this is unclear.** No official source was found that says whether they are "wholly and exclusively in connection with" a sale. Leaving them out can only make the gains higher. Brokerage, GST, exchange and SEBI charges and stamp duty are treated as part of the cost or the sale; the Act doesn't name them either.
- The trade date counts as the date bought and sold.
- The page and the CSV have a row for each purchase that the shares of a sale came from.
- The page names the sales that a Corporate Action still to be recorded or checked can make wrong.
- Cash for a fraction of a share isn't included, and intraday trades, which tax treats as business income, aren't picked out. The page says both.
- If a consolidation or demerger leaves a purchase with less than one whole share, its cost and shares join the next purchase, as they do in the profit. That can move a little of an old purchase to a newer date.

## Out of scope

- Calculating the tax due
- Setting off or carrying forward losses
- Tax on dividends

## Blocked by

- #0061
