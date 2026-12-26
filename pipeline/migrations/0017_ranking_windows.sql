-- Volatility and Beta over the shorter Ranking Windows. Definitions: pipeline/README.md, "Factors".
ALTER TABLE adjusted.screen_factor
  ADD COLUMN volatility_9m double precision,
  ADD COLUMN volatility_6m double precision,
  ADD COLUMN beta_9m       double precision,
  ADD COLUMN beta_6m       double precision;
