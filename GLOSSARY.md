# NSE Equity Data Pipeline

Turns daily NSE bhavcopy files into a clean, split- and bonus-adjusted price history for listed equities, without ever modifying the source files.

## Sources

**Raw File**:
One daily NSE file under `files/` (a Bhavcopy or a PR Archive), kept exactly as received. The pipeline only reads it.
_Avoid_: input file, data dump

**Bhavcopy**:
NSE's end-of-day summary of every instrument traded on one trading day, published in several layouts over the years.
_Avoid_: daily report

**PR Archive**:
NSE's daily zip of end-of-day files for one Trading Day. It is kept whole, and the pipeline reads the members it needs straight from the zip. Its members include the Market Cap File, the Index Closes, the price-band hits and ETF prices.
_Avoid_: PR file, PR zip, mcap zip

**Market Cap File**:
The member of a PR Archive listing every listed Security's Issue Size, close and Market Cap for that Trading Day.
_Avoid_: MCAP file, shares file

**Index Closes**:
The rows of a PR Archive's price-data member that give each NSE index's open, high, low and close for that Trading Day.
_Avoid_: index file, ind_close_all

**Trading Day**:
A date on which NSE held a trading session, including special sessions (e.g. Saturday Budget or Muhurat sessions). It is the date written inside the bhavcopy, not the date in the file name.
_Avoid_: business day, file date

**Reference Snapshot**:
A dated, verbatim copy of an NSE reference list (corporate actions, symbol changes, name changes, the equity list with company names). Like a Raw File, it is never edited; newer snapshots supersede older ones.
_Avoid_: master data, lookup file

**Staged Row**:
One line of a Raw File loaded as-is, remembering the file and line it came from. Nothing is filtered or corrected at this stage.
_Avoid_: raw row, import row

## Instruments

**Security**:
One listed company's equity, followed across its whole history. It has a stable ID that is not its symbol, and a dated history of the symbols it has traded under, so a rename keeps it the same Security. A symbol NSE later gives to another company belongs to a different Security from then on. Series is not part of its identity.
_Avoid_: stock (when precision matters), ticker, scrip

**Series**:
NSE's code for the trading segment a symbol trades in on a given day (EQ, BE, SM, GS, ...). Only EQ and BE are in scope; a Security moving between them stays the same Security.
_Avoid_: segment, category

**Rights Entitlement**:
The right to subscribe to a rights issue, traded for a short while under its own ticker (the company's symbol cut to fit, then `-RE` or `-RE<n>`). It is not the company's shares, so its price moves are never Suspected Breaks.
_Avoid_: rights share, RE stock

## Prices

**Daily Bar**:
One Security's unadjusted prices and quantities for one Trading Day, in a single consistent shape regardless of which bhavcopy layout it came from.
_Avoid_: candle, OHLC row, clean row

**Quality Flag**:
A named reason a Daily Bar looks implausible (e.g. high below low). A flagged bar is kept, never deleted.
_Avoid_: error, bad row

## Size

**Issue Size**:
The total number of a Security's shares in issue on a Trading Day, as NSE reports it. It counts every share, including promoter holdings, so it is not the free float.
_Avoid_: shares outstanding, share count, free float

**Market Cap**:
A Security's total value on one Trading Day: its Issue Size times that day's unadjusted close.
_Avoid_: market capitalisation, valuation, free-float market cap

## Adjustments

**Corporate Action**:
A company event that changes the number or value of its shares without changing what holders own in total: split, bonus, rights issue, demerger, consolidation. Only a split, bonus or consolidation changes how many shares a holder has. Dividends are not corporate actions here.
_Avoid_: event, split (when meaning any action)

**Action Interpretation**:
The structured meaning of one Corporate Action's free-text description (type, ratio, face values, issue price, or "not price-relevant"). Recorded once per distinct description and reused on every build.
_Avoid_: parsed action, LLM output

**Adjustment Factor**:
The ratio derived from one Corporate Action that historical prices are divided by, and quantities multiplied by, on dates before its ex-date.
_Avoid_: split ratio, multiplier

**Adjusted Price**:
A price expressed on today's share basis, derived from an unadjusted price and all later Adjustment Factors. It is always derived, never stored as an edit to the original.
_Avoid_: clean price, corrected price

**Suspected Break**:
A day-over-day price jump in the data that no recorded Corporate Action explains. It is a lead to review, never a change to the data on its own.
_Avoid_: anomaly, potential split

**Review Decision**:
A human ruling on a flagged case: add a missing Corporate Action, reject a wrong one, confirm a demerger's estimated factor, dismiss a Suspected Break, or say a symbol now belongs to another company. Review Decisions are the only way a person changes pipeline output.
_Avoid_: manual fix, override, correction

## Screens

**Screen**:
A named rule for picking Securities on a Trading Day: which Securities it considers, which filters they must pass, and the Factor that ranks the survivors.
_Avoid_: scan, strategy, model portfolio

**Universe**:
The Securities a Screen starts from before any filter: every EQ or BE Security that was a listed company and has a Daily Bar on that Trading Day, whether or not it is still listed today. ETFs and other funds are not in it.
_Avoid_: index (unless it really is an NSE index's constituents), market

**Screen Result**:
The Securities that pass a Screen on one Trading Day, ranked by its Factor. Each Trading Day has its own Screen Result, so two days can be compared to see which Securities joined or left.
_Avoid_: output, picks, portfolio

**Factor**:
A number derived for one Security on one Trading Day from its own history (and the Benchmark's), used to rank or filter in a Screen. For example, 1-year Sharpe Return.
_Avoid_: indicator, metric, signal

**Lookback Window**:
The calendar period a Factor covers, ending on a Trading Day. "1 year" starts at the last Trading Day on or before the same date a year earlier. A Security only has a Factor for a window if it traded before the window began and on nearly every Trading Day within it.
_Avoid_: period (alone), N bars

**Ranking Window**:
The Lookback Window, of 12, 9 or 6 months, that a Screen's Sharpe Return, Volatility and Beta cover, both to rank and to filter. A Screen has one at a time, and its other Factors keep their own windows. A Screen that ranks by Averaged Sharpe Return has none.
_Avoid_: time period (except as the label on a page), ranking period, timeframe

**Absolute Return**:
The percentage change in a Security's Adjusted close over a Lookback Window. It counts price only, not dividends.
_Avoid_: performance, total return

**Volatility**:
The annualised standard deviation of a Security's daily Adjusted close returns over a Lookback Window.
_Avoid_: risk, standard deviation (alone)

**Sharpe Return**:
Absolute Return divided by Volatility over the same Lookback Window. No risk-free rate is subtracted.
_Avoid_: Sharpe ratio (it isn't the textbook one)

**Averaged Sharpe Return**:
The plain average of a Security's Sharpe Returns over the 12, 9, 6 and 3 month Lookback Windows. A Security missing any of the four has none.
_Avoid_: composite score, blended momentum

**Circuit Hit**:
A Trading Day on which a Security closed at its upper or lower price limit. Touching the limit and closing away from it is not a Circuit Hit.
_Avoid_: price-band hit (NSE's list, which counts touches), circuit breaker (that halts the whole market)

**Positive Days**:
The percentage of a Security's daily returns over a Lookback Window that are above zero. An unchanged close is not positive, and a Trading Day the Security didn't trade on is not counted.
_Avoid_: up days, win rate, advances (that counts Securities on one day)

**Benchmark**:
The NIFTY 50 index, whose daily closes come from the Index Closes, used to measure how a Security moves with the market.
_Avoid_: market, index (alone)

**Beta**:
How much a Security's daily returns move with the Benchmark's daily returns over a Lookback Window. 1 means in step, below 1 means less.
_Avoid_: correlation, market risk

**Distance from 52-week High**:
How far below its highest Adjusted price of the last year a Security's Adjusted close is, as a percentage of that high. 0 means it closed at the high, and 25 means a quarter below it.
_Avoid_: close ÷ 52-week high, share of 52-week high, drawdown

**Median Turnover**:
A Security's median daily traded value in rupees over a Lookback Window. This is the liquidity filter.
_Avoid_: volume (that means shares), liquidity (alone)

**Market Health**:
How broadly the liquid part of the Universe is rising or falling on a Trading Day, such as the share of Securities above their 200-day average. It is information only and never changes a Screen Result.
_Avoid_: breadth (alone), market sentiment, regime

## Backtests

**Backtest**:
A simulation of trading one Screen between any two past dates with a starting sum of money, showing what would have been held, bought and sold. It buys its first Holdings on the start date and changes them through Rebalances. It leaves out trading costs and taxes.
_Avoid_: strategy, simulation (alone), paper trading

**Strategy**:
A complete rule for running a portfolio: a Screen, the number of Holdings to aim for, what sells them, and when to hold cash instead. A Backtest tests a Strategy over one period, and a Portfolio follows one with real money.
_Avoid_: Screen (that only picks and ranks Securities), Backtest (that is one test of it), model portfolio

**Drawdown**:
How far a portfolio's or index's value is below its highest value so far, as a percentage of that high. The largest one in a period is its worst Drawdown.
_Avoid_: worst fall, loss (which is measured from the money put in), Distance from 52-week High (that is one Security's)

**Holding**:
A Security a Backtest or a Portfolio owns on a given day, with its quantity and buy price.
_Avoid_: position, pick, constituent

**Rebalance**:
A monthly round of trades in a Backtest or a Portfolio, on the first Trading Day of the month, using the Screen Result of the Trading Day before. It sells the Holdings past the Exit Rank or an Exit Limit, and those that left the Universe, and buys the best ranked Securities not already held. It makes a Trim to any Holding above the Trim Limit, and never tops one up. A sale that can't be made that day is made, and its replacement bought, on the first later Trading Day it can be. A Holding that has stopped trading for good is sold at its last close. In a Portfolio the trades are made by hand from a Rebalance Plan, so they can differ from these rules.
_Avoid_: reset to equal weights, reshuffle

**Exit Rank**:
The lowest rank a Holding may have and still be kept at a Rebalance. A Holding that is not in the Screen Result is given the rank its Factor would take there, and one that traded but has no Factor to rank by is sold. It is always a larger number than the number of Holdings the Strategy aims for. A Strategy can have no Exit Rank, and then never sells on rank.
_Avoid_: rank threshold, cutoff, stop loss

**Exit Limit**:
A limit on one of a Holding's values, such as its Volatility, Circuit Hits or close against a moving average, that gets it sold at a Rebalance when broken. It is separate from the Screen's own filters, which only decide what can be bought: failing one of those does not sell a Holding.
_Avoid_: exit filter, sell rule, stop loss

**Trim Limit**:
The largest percentage of a Backtest's or Portfolio's value that one Holding may be after a Rebalance. A Strategy can have none, and then never trims.
_Avoid_: Exit Limit (which sells the whole Holding), position limit, cap

**Trim**:
A sale, at a Rebalance, of just enough of a Holding to bring it back to the Trim Limit. The Holding always stays, even if its last share alone is above the limit. The money joins the cash that buys that Rebalance's new Holdings.
_Avoid_: exit, partial exit, reset to equal weights

**Locked Day**:
A Trading Day on which a Security traded at one price all day, above or below its previous close. A Backtest can't buy a Security locked above it or sell one locked below it.
_Avoid_: Circuit Hit (which only needs the close to be at the limit), frozen, halted

## Real money

**Portfolio**:
Real money following one Strategy, with everything that has happened to it: each purchase, sale, cost, dividend and movement of cash, and each Corporate Action its owner confirmed. Its Holdings may share a demat account with shares that aren't part of it.
_Avoid_: Backtest (which is simulated), account, demat

**NAV**:
What one unit of a Portfolio is worth at a Trading Day's close, starting at 100. Money added buys units and money taken out sells them, so the NAV moves only with prices, costs and dividends. It is worked out from the Portfolio's entries, never stored.
_Avoid_: value (which money added raises), XIRR (which depends on when money was added), index

**Rebalance Plan**:
The sales, Trims and purchases a Portfolio's Strategy calls for at one Rebalance, worked out from the Holdings and cash the Portfolio really has. It is kept as it was shown, so what was done can be compared with it. Between Rebalances, a smaller plan can be made that judges no Holding: it repeats the sales still waiting and buys for the empty places.
_Avoid_: orders (nothing is sent to a broker), recommendations, signals
