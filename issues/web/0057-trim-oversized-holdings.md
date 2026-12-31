---
status: done
type: AFK
blocked_by: []
---

# Trim a Holding that grows past a limit in a Backtest

## What to build

A Holding that stays is never cut back today, so one winner can take over the portfolio. CUPID was 35% to 37% of three Backtests on 1 Dec 2026, then fell 23% and 32% on 30 and 31 Dec and took 18% to 20% off their value. Let the Backtest page set an optional Trim Limit. Terms are in [GLOSSARY.md](../../GLOSSARY.md), "Backtests". This changes the "never trimmed" rule in #0040.

The aim is to limit the damage one company can do, such as after a fraud. It isn't expected to improve the worst Drawdown, and it lowers returns while no large Holding crashes.

### Trading rules

- Checked only at a Rebalance, in this order: full sales, then Trims, then purchases. A Holding being sold is not trimmed.
- A Holding's share is its value at that day's open, as a percentage of all Holdings and cash. One that isn't trading that day counts at its last close.
- A Holding above the Trim Limit is sold down to it, in whole shares, ending at or just under the limit. One exactly at the limit is left alone.
- The money joins the cash that buys that Rebalance's new Holdings. If there is nothing to buy, it stays in cash until the next purchase. No Holding is topped up.
- No purchase may be larger than the Trim Limit, including one that replaces a delayed sale. What is left over stays in cash. This is the simple rule for now; the user wants to explore a better one later.
- A Trim that can't be made, because the Holding is on a Locked Day below its previous close or has no Daily Bar, is skipped and noted. It is judged afresh at the next Rebalance and never waits, unlike a full sale.
- A Holding's last share is never trimmed, even when that one share is above the limit. The month's notes say so.
- Without a Trim Limit, every result is the same as today.

### Profits

Every rupee of gain is counted exactly once.

- A Trim takes its share of what the Holding cost: trimming 30% of the shares takes 30% of the remaining cost. Its gain is its proceeds less that cost.
- After a Trim, the Holding's cost, its gain in the Held table and its gain when sold cover only the shares still held.
- At the end, the gains of all sales and Trims, plus the unrealised gains of the Holdings left, equal the final value less the seed.

### Settings

- "Trim Limit (%)" sits outside "Exit rules", as a Trim doesn't end a Holding. It is empty by default, which means none.
- It is `trimLimit` in the URL (ADR 0006), and is left out when empty.
- It must be above 100 ÷ the number of stocks, so above 5 with 20 stocks, and below 100. Decimals are allowed. Anything else gets a message like the other settings.

### Results

- Each month has a "Trimmed" table, apart from "Sold": share before and after, buy date and price, price, quantity, amount, and gain in ₹ and %.
- The month's heading counts Trims separately from sales.
- A Trim counts as one trade. It doesn't count in "Sales at a profit".
- The "(was 100)" beside a sold quantity still means a Corporate Action changed it. A Trim must not look like one.
- The summary shows the largest Holding: the highest share any Holding had at a day's close, with its symbol and the date. It shows with or without a Trim Limit.

## Rough trial

Run on 31 Dec 2026 in a scratch copy of the engine, from January 2021, with the default settings. DD is the worst Drawdown.

| Screen | Trim Limit | Return | Return to 29 Dec 2026 | Last 2 days | DD | Trims |
| --- | --- | --- | --- | --- | --- | --- |
| Sharpe Based Momentum | None | 677% | 863% | -19.4% | 36.9% | 0 |
| | 20% | 710% | 824% | -12.3% | 36.9% | 5 |
| | 15% | 699% | 792% | -10.4% | 36.7% | 11 |
| | 10% | 708% | 784% | -8.6% | 36.0% | 29 |
| | 7.5% | 705% | 774% | -7.9% | 35.3% | 77 |
| Averaged Sharpe Momentum | None | 490% | 637% | -20.0% | 30.8% | 0 |
| | 20% | 510% | 608% | -13.7% | 30.8% | 6 |
| | 15% | 502% | 583% | -11.8% | 30.8% | 7 |
| | 10% | 475% | 538% | -9.9% | 31.1% | 24 |
| | 7.5% | 453% | 504% | -8.6% | 32.4% | 76 |

The data ends on the crash, which flatters trimming. Also tried, and not chosen:

- **Checking daily** at 10%: 182 Trims instead of 29 on Sharpe Based Momentum, and about the same last two days (-8.3%).
- **Trimming to 5%** once past 10%: fewer Trims (13), but a lower return on both Screens.
- **Topping up the other Holdings** with the money: almost the same results, with 132 more small purchases at 10%.

## Acceptance criteria

- [x] Without a Trim Limit, the five default Backtests are the same as before, recorded here
- [x] Tests cover a Holding just below, at and just above the limit; several trimmed at once; one trimmed at two Rebalances; and one past the limit that is sold instead
- [x] Tests cover Trims with places to fill, with none, and with a purchase held to the limit, at a Rebalance and when replacing a delayed sale
- [x] Tests cover a Trim skipped on a Locked Day and with no Daily Bar, and judged afresh at the next Rebalance
- [x] Tests cover the gains of a Holding trimmed and later sold, trimmed and still held, and trimmed before and after a split
- [x] In every test, cash plus Holdings equals the value shown, cash is never negative, and all gains add up to the final value less the seed
- [x] The gains also add up on the five default Backtests with a 10% limit, recorded here with their returns
- [x] Trims count as trades and not in "Sales at a profit"
- [x] Each invalid Trim Limit shows its message instead of a result, and the URL reproduces the run
- [x] The largest Holding is shown with and without a Trim Limit
- [x] The rules in #0040 point to this issue, and `web/README.md` covers the setting

## Result

The five default Backtests on the data to 31 Dec 2026. Without a Trim Limit, each one is identical to the engine before this change.

| Screen | Trim Limit | Return | Worst fall | Trades | Trims | Largest Holding |
| --- | --- | --- | --- | --- | --- | --- |
| Sharpe Based Momentum | None | +676.9% | 36.9% | 488 | 0 | CUPID, 38.5% on 10 Dec 2026 |
| | 10% | +708.0% | 36.0% | 517 | 29 | CUPID, 15.2% on 31 Dec 2025 |
| Averaged Sharpe Momentum | None | +489.8% | 30.8% | 622 | 0 | CUPID, 37.7% on 10 Dec 2026 |
| | 10% | +475.0% | 31.1% | 646 | 24 | CUPID, 14.5% on 31 Dec 2025 |
| Low Volatility | None | +92.8% | 18.0% | 130 | 0 | TITAN, 10.4% on 15 Apr 2026 |
| | 10% | +92.8% | 18.0% | 130 | 0 | TITAN, 10.4% on 15 Apr 2026 |
| Low Beta | None | +95.4% | 21.6% | 264 | 0 | JSWDULUX, 15.2% on 3 Aug 2023 |
| | 10% | +93.7% | 21.3% | 273 | 9 | AURUM, 13.5% on 26 Nov 2021 |
| Moderate Beta Momentum | None | +30.0% | 32.8% | 300 | 0 | CUPID, 35.8% on 10 Dec 2026 |
| | 10% | +28.9% | 32.7% | 316 | 16 | CUPID, 14.0% on 30 Jun 2026 |

A Holding can still grow well past the limit between Rebalances, up to 15.2% here with a limit of 10%.

**Profits:** on all five, with and without the limit, the realised and unrealised gains add up to the value less the seed on every Rebalance day, to well under a paisa. The cost of each purchase also equals the costs used by its Trims and its sale.

**Load time:** the Sharpe Based Momentum page with a 10% limit took 2.1s on a production build.

## Out of scope

- A better way to size new purchases
- Choosing a Trim Limit for a Strategy
- Checking the limit between Rebalances
- Trims on the company chart (#0052)

## Blocked by

None
