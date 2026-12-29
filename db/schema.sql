-- Skema database PostgreSQL (Neon) untuk My Daily Life
-- Server Express juga otomatis menjalankan CREATE TABLE IF NOT EXISTS saat pertama kali terhubung.

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(180) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS schedules (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  schedule_date VARCHAR(10) NOT NULL, -- format YYYY-MM-DD (WITA)
  start_time VARCHAR(5) NOT NULL,     -- format HH:MM (WITA)
  end_time VARCHAR(5) NOT NULL,       -- format HH:MM (WITA)
  location VARCHAR(200) DEFAULT '',
  category VARCHAR(80) NOT NULL DEFAULT 'Pribadi',
  notes TEXT DEFAULT '',
  priority VARCHAR(20) NOT NULL DEFAULT 'sedang' CHECK (priority IN ('tinggi', 'sedang', 'rendah')),
  status VARCHAR(25) NOT NULL DEFAULT 'belum' CHECK (status IN ('belum', 'berjalan', 'selesai', 'tidak_terlaksana')),
  completed_at TIMESTAMPTZ NULL,
  failure_reason TEXT DEFAULT '',
  has_changes BOOLEAN NOT NULL DEFAULT FALSE,
  change_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_schedules_user_date ON schedules(user_id, schedule_date);

CREATE TABLE IF NOT EXISTS schedule_changes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  schedule_id INTEGER NULL REFERENCES schedules(id) ON DELETE SET NULL,
  original_title VARCHAR(200) NOT NULL,
  original_date VARCHAR(10) NOT NULL,
  original_start_time VARCHAR(5) NOT NULL,
  original_end_time VARCHAR(5) NOT NULL,
  original_location VARCHAR(200) DEFAULT '',
  original_category VARCHAR(80) DEFAULT 'Pribadi',
  new_title VARCHAR(200) NOT NULL,
  new_date VARCHAR(10) NOT NULL,
  new_start_time VARCHAR(5) NOT NULL,
  new_end_time VARCHAR(5) NOT NULL,
  new_location VARCHAR(200) DEFAULT '',
  new_category VARCHAR(80) DEFAULT 'Pribadi',
  reason TEXT NOT NULL,
  extra_note TEXT DEFAULT '',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_changes_user_schedule ON schedule_changes(user_id, schedule_id);
CREATE INDEX IF NOT EXISTS idx_changes_user_dates ON schedule_changes(user_id, original_date, new_date);

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('pemasukan', 'pengeluaran')),
  title VARCHAR(200) NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0),
  tx_date VARCHAR(10) NOT NULL, -- format YYYY-MM-DD (WITA)
  tx_time VARCHAR(5) NOT NULL,  -- format HH:MM (WITA)
  category VARCHAR(80) NOT NULL DEFAULT 'Lainnya',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, tx_date);

CREATE TABLE IF NOT EXISTS evaluations (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  eval_date VARCHAR(10) NOT NULL, -- format YYYY-MM-DD (WITA)
  completed_summary TEXT DEFAULT '',
  missed_summary TEXT DEFAULT '',
  missed_reasons TEXT DEFAULT '',
  schedule_changes_note TEXT DEFAULT '',
  good_things TEXT DEFAULT '',
  improvements TEXT DEFAULT '',
  tomorrow_target TEXT DEFAULT '',
  free_notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, eval_date)
);

CREATE INDEX IF NOT EXISTS idx_eval_user_date ON evaluations(user_id, eval_date);
