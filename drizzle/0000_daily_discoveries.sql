CREATE TABLE daily_discoveries (
  day TEXT PRIMARY KEY NOT NULL,
  marketing_title TEXT NOT NULL,
  marketing_description TEXT NOT NULL,
  marketing_url TEXT NOT NULL,
  travel_title TEXT NOT NULL,
  travel_description TEXT NOT NULL,
  travel_url TEXT NOT NULL,
  fact_title TEXT NOT NULL,
  fact_body TEXT NOT NULL,
  fact_url TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
