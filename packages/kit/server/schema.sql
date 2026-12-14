-- One neighbour's requests and promises. `visit` keeps each visitor to a demo site in
-- their own copy of the day; a real site uses the single visit "live".
CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  site TEXT NOT NULL,
  visit TEXT NOT NULL,
  date TEXT NOT NULL,
  job TEXT NOT NULL,
  change TEXT NOT NULL,
  start INTEGER NOT NULL,
  verdict TEXT NOT NULL,
  offer TEXT,
  say TEXT NOT NULL,
  asked_by TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_answer ON offers (site, visit, date, job, change, start);
CREATE TABLE IF NOT EXISTS promises (
  offer TEXT PRIMARY KEY,
  site TEXT NOT NULL,
  visit TEXT NOT NULL,
  date TEXT NOT NULL,
  job TEXT NOT NULL,
  made_to TEXT NOT NULL,
  receipt TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_promise ON promises (site, visit, date, job);
-- How many model calls each visitor made today. `who` is a code that changes daily.
CREATE TABLE IF NOT EXISTS usage (
  day TEXT NOT NULL,
  who TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, who)
);
