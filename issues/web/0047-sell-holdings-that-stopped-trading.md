---
status: done
type: AFK
blocked_by: []
---

# Sell a Holding that has stopped trading for good

Part of #0042, which has the decisions and the measurements behind them.

## What to build

A Holding with no more Daily Bars waits forever to be sold, so its place and its money are stuck.

At the first Rebalance that is more than 30 calendar days after its last Daily Bar, the Backtest sells it at its last close and buys a replacement as usual. The sale's reason is "stopped trading", with the date of the last close. If it trades again later, it can be bought like any other Security.

This is slightly generous for a company that collapsed, and it ignores shares received in a merger. The page's note on limits says so.

## Acceptance criteria

- [x] Tests cover a Holding whose last bar is 30 and 31 days before a Rebalance, one already waiting to be sold, and one that trades again after being sold
- [x] Only Daily Bars up to the Rebalance are used, never the knowledge that it won't trade again
- [x] Cash plus Holdings still always equals the value shown

## Result

The five default Backtests on the data to 23 Dec 2026 give the same results as in #0040: no Holding in them stopped trading.

## Blocked by

None
