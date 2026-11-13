---
status: ready
type: HITL
blocked_by: ["0026"]
---

# Check the three Screens against momoindiascreener

## What to build

A one-off comparison, not a feature. Its job is to confirm that our Factor definitions match momoindiascreener's closely enough to trust the screens, or to explain where and why they differ.

- Wait for a Trading Day where our latest Trading Day equals momo's. Their public screen pages (`/screens/1`, `/2`, `/3`) embed the full result list as JSON in the page.
- For each Screen, compare:
  - **The passing count** against momo's, e.g. 234 for Sharpe Based Momentum on 12 Nov 2026.
  - **Overlap of the top 30.**
  - **Per-symbol values** for every Security in both lists: Absolute Return 1y, Volatility 1y, Sharpe Return 1y, Beta, MA 200.
- There's no numeric pass mark. Values should be close: roughly within 1% on return, and a few hundredths or points on Beta and Volatility. Each *systematic* gap gets an explanation, and is then fixed (a new issue) or recorded as a known difference in `pipeline/README.md`. Likely causes:
  - their missing days counted as 0
  - their Beta benchmark or return frequency
  - 52-week high from closes rather than intraday highs
  - their liquidity filter meaning something other than Median Turnover
  - Securities in their Universe but not ours (or the reverse)
- Momo's data stays in the scratchpad and is not committed.

Already known (12 Nov 2026): momo's "Sharpe return" is Absolute Return ÷ Volatility with no risk-free rate. For example, CUPID: 568.17 / 58.29 = 9.75.

## Acceptance criteria

- [ ] All three Screens compared on one shared Trading Day
- [ ] The findings summary is written up in this issue: counts, overlap and per-Factor gaps
- [ ] Every systematic gap either has a follow-up issue or a documented known difference

## Blocked by

- #0026
