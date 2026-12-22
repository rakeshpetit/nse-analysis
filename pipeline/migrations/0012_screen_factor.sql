-- The Factors of one Security on one Trading Day, derived from Adjusted prices and the Benchmark.
-- Rebuilt on every build (ADR 0005). Definitions: pipeline/README.md, "Factors".
CREATE TABLE adjusted.screen_factor (
  security_id        text    NOT NULL,
  symbol             text    NOT NULL,
  trade_date         date    NOT NULL,
  series             text    NOT NULL,
  close              numeric NOT NULL,
  in_universe        boolean NOT NULL,
  absolute_return_1y double precision,
  volatility_1y      double precision,
  sharpe_return_1y   double precision,
  beta_1y            double precision,
  ma_200             double precision,
  high_52w           double precision,
  median_turnover_1y double precision,
  PRIMARY KEY (security_id, trade_date)
);
CREATE INDEX ON adjusted.screen_factor (trade_date);
