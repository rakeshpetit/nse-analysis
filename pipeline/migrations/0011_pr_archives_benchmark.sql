-- Market Cap Files are now read from PR Archives, so rows staged from the old extracted copies
-- under files/mcap/ would double every Security-day.
TRUNCATE staged.mcap_row;

-- One index line of a PR Archive's price-data member, loaded as received: every value is text,
-- untrimmed. source_file is the PR Archive, line_number the line in the member (header is line 1).
-- trade_date comes from the member's name, as the line itself carries no date.
CREATE TABLE staged.index_row (
  source_file text    NOT NULL,
  line_number integer NOT NULL,
  trade_date  date    NOT NULL,
  mkt         text,
  series      text,
  symbol      text,
  security    text,
  prev_cl_pr  text,
  open_price  text,
  high_price  text,
  low_price   text,
  close_price text,
  net_trdval  text,
  net_trdqty  text,
  ind_sec     text,
  corp_ind    text,
  trades      text,
  hi_52_wk    text,
  lo_52_wk    text,
  PRIMARY KEY (source_file, line_number)
);

CREATE TABLE core.benchmark_close (
  trade_date date    PRIMARY KEY,
  close      numeric NOT NULL
);
