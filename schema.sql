CREATE TABLE IF NOT EXISTS samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sample_id TEXT DEFAULT '',
  composition TEXT DEFAULT 'Fe-4Mn-0.4C',
  initial_state TEXT DEFAULT '热轧态',
  created_date TEXT DEFAULT '',
  steps TEXT DEFAULT '[]',
  notes TEXT DEFAULT '',
  group_name TEXT DEFAULT '',
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS characs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sample_id INTEGER REFERENCES samples(id) ON DELETE CASCADE,
  type TEXT DEFAULT 'XRD',
  date TEXT DEFAULT '',
  file_name TEXT DEFAULT '',
  drive_link TEXT DEFAULT '',
  drive_file_id TEXT DEFAULT '',
  link_status TEXT DEFAULT NULL,
  r2_key TEXT DEFAULT '',
  instrument TEXT DEFAULT '',
  params TEXT DEFAULT '',
  key_results TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT DEFAULT '',
  file_size INTEGER DEFAULT 0,
  file_type TEXT DEFAULT '',
  last_modified TEXT DEFAULT '',
  added_at TEXT DEFAULT (datetime('now')),
  status TEXT DEFAULT 'pending',
  ai_suggestion TEXT DEFAULT NULL,
  assigned_sample_id TEXT DEFAULT NULL,
  assigned_char_type TEXT DEFAULT '',
  user_notes TEXT DEFAULT '',
  drive_link TEXT DEFAULT '',
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT DEFAULT '',
  composition TEXT DEFAULT '',
  initial_state TEXT DEFAULT '',
  steps TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT DEFAULT (datetime('now')),
  finished_at TEXT,
  status TEXT DEFAULT 'running',
  new_files INTEGER DEFAULT 0,
  broken_links INTEGER DEFAULT 0,
  missing_links INTEGER DEFAULT 0,
  errors TEXT DEFAULT '',
  trigger_type TEXT DEFAULT 'manual'
);
