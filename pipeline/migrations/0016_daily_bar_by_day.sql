-- A Backtest reads every Daily Bar of a day, for each month it covers.
CREATE INDEX daily_bar_trade_date_idx ON core.daily_bar (trade_date);
