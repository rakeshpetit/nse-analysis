-- One row per Corporate Action, as an Adjustment Factor doesn't say what kind of action it came from,
-- and combines those on one ex-date. Read by the web app's Portfolio (issues/web/0061). Rebuilt on every build.
CREATE TABLE adjusted.corporate_action (
  security_id     text NOT NULL,
  symbol          text NOT NULL,
  ex_date         date NOT NULL,
  type            text NOT NULL CHECK (type IN ('split', 'bonus', 'consolidation', 'rights', 'demerger')),
  description     text NOT NULL,
  -- Shares held after / before. Null when the action leaves the number held as it was.
  share_ratio_num numeric,
  share_ratio_den numeric,
  CHECK ((type IN ('rights', 'demerger')) = (share_ratio_num IS NULL)),
  CHECK ((share_ratio_num IS NULL) = (share_ratio_den IS NULL))
);
CREATE INDEX corporate_action_security_idx ON adjusted.corporate_action (security_id, ex_date);
