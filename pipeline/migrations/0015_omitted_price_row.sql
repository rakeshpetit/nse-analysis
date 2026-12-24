-- One EQ or BE line of a PR Archive's price-data member that the same day's Bhavcopy leaves out, as
-- received. Columns as in staged.index_row.
CREATE TABLE staged.omitted_price_row (LIKE staged.index_row INCLUDING ALL);

-- The price-data member has no last price.
ALTER TABLE core.daily_bar ALTER COLUMN last DROP NOT NULL;
ALTER TABLE adjusted.daily_bar ALTER COLUMN last DROP NOT NULL;
