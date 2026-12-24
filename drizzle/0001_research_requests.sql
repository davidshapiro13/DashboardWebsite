CREATE TABLE research_requests (
  id TEXT PRIMARY KEY NOT NULL,
  question TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled','archived')),
  result TEXT,
  sources TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
