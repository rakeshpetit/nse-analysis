-- Sharpe Return over the shorter Lookback Windows and their average, for the Averaged Sharpe
-- Momentum Screen. Definitions: pipeline/README.md, "Factors".
ALTER TABLE adjusted.screen_factor
  ADD COLUMN sharpe_return_9m       double precision,
  ADD COLUMN sharpe_return_6m       double precision,
  ADD COLUMN sharpe_return_3m       double precision,
  ADD COLUMN averaged_sharpe_return double precision;

-- Shorter moving averages, as MA 200.
ALTER TABLE adjusted.screen_factor
  ADD COLUMN ma_20  double precision,
  ADD COLUMN ma_50  double precision,
  ADD COLUMN ma_100 double precision;

-- Circuit Hits in the 1y Lookback Window, upper and lower together.
ALTER TABLE adjusted.screen_factor ADD COLUMN circuit_hits_1y integer;

-- One line of a PR Archive's price-band member (`bh<date>.csv`), loaded as received.
-- trade_date comes from the member's name, as the lines carry no date. index_flag only exists
-- in some archives.
CREATE TABLE staged.price_band_row (
  source_file text    NOT NULL,
  line_number integer NOT NULL,
  trade_date  date    NOT NULL,
  symbol      text,
  series      text,
  security    text,
  high_low    text,
  index_flag  text,
  PRIMARY KEY (source_file, line_number)
);
