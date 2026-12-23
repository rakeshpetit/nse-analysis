-- Positive Days in the 1y Lookback Window, as a %. Definition: pipeline/README.md, "Factors".
ALTER TABLE adjusted.screen_factor ADD COLUMN positive_days_1y double precision;
