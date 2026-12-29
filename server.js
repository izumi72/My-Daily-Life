require('dotenv').config();

const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;
const COOKIE_NAME = 'mdl_session';
const TIMEZONE = 'Asia/Makassar'; // WITA (UTC+8)

const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// Database Pool (Neon PostgreSQL compatible on Vercel Serverless)
let pool = null;
let schemaReady = false;
let schemaPromise = null;

function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
}

function isJwtConfigured() {
  return Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 8);
}

function getPool() {
  if (!isDbConfigured()) return null;
  if (!pool) {
    const connStr = process.env.DATABASE_URL.trim();
    const isLocal = connStr.includes('localhost') || connStr.includes('127.0.0.1');
    pool = new Pool({
      connectionString: connStr,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: isProd ? 3 : 10,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 15000,
    });
  }
  return pool;
}

const SCHEMA_SQL = `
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
  schedule_date VARCHAR(10) NOT NULL,
  start_time VARCHAR(5) NOT NULL,
  end_time VARCHAR(5) NOT NULL,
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
  tx_date VARCHAR(10) NOT NULL,
  tx_time VARCHAR(5) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Lainnya',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, tx_date);

CREATE TABLE IF NOT EXISTS evaluations (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  eval_date VARCHAR(10) NOT NULL,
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
`;

async function ensureSchema() {
  if (schemaReady) return;
  const db = getPool();
  if (!db) throw new Error('DATABASE_URL belum dikonfigurasi.');
  if (!schemaPromise) {
    schemaPromise = db.query(SCHEMA_SQL).then(() => {
      schemaReady = true;
    }).catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

// Helpers
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const PRIORITIES = ['tinggi', 'sedang', 'rendah'];
const STATUSES = ['belum', 'berjalan', 'selesai', 'tidak_terlaksana'];
const TX_TYPES = ['pemasukan', 'pengeluaran'];

function witaToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function witaNowTime() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
  return parts.startsWith('24:') ? '00:' + parts.slice(3) : parts;
}

function sanitizeStr(val, maxLen = 500) {
  if (val === undefined || val === null) return '';
  return String(val).trim().slice(0, maxLen);
}

function requireDb(req, res, next) {
  if (!isDbConfigured()) {
    return res.status(503).json({
      error: 'DATABASE_URL belum dikonfigurasi di server. Tambahkan DATABASE_URL dan JWT_SECRET di Environment Variables untuk mengaktifkan Cloud Sync.',
      code: 'DB_NOT_CONFIGURED',
    });
  }
  if (!isJwtConfigured()) {
    return res.status(503).json({
      error: 'JWT_SECRET belum dikonfigurasi (minimal 8 karakter). Tambahkan di Environment Variables.',
      code: 'JWT_NOT_CONFIGURED',
    });
  }
  ensureSchema()
    .then(() => next())
    .catch((err) => {
      console.error('Database init error:', err);
      res.status(500).json({ error: 'Gagal menghubungkan ke database PostgreSQL: ' + err.message });
    });
}

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name },
    process.env.JWT_SECRET.trim(),
    { expiresIn: '30d' }
  );
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function requireAuth(req, res, next) {
  let token = req.cookies ? req.cookies[COOKIE_NAME] : null;
  if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.slice(7);
  }
  if (!token) {
    return res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET.trim());
    req.user = { id: Number(payload.sub), email: payload.email, name: payload.name };
    next();
  } catch {
    res.clearCookie(COOKIE_NAME, { path: '/' });
    return res.status(401).json({ error: 'Sesi telah berakhir. Silakan masuk kembali.' });
  }
}

function normalizeTransactionRow(r) {
  return { ...r, amount: Number(r.amount) };
}

// ---------- Health & Mode ----------
app.get('/api/health', async (req, res) => {
  const dbConfigured = isDbConfigured();
  const jwtConfigured = isJwtConfigured();
  let dbConnected = false;
  let error = null;

  if (dbConfigured) {
    try {
      await ensureSchema();
      await getPool().query('SELECT 1');
      dbConnected = true;
    } catch (err) {
      error = err.message;
    }
  }

  res.json({
    ok: true,
    mode: dbConfigured && jwtConfigured ? 'cloud' : 'local',
    dbConfigured,
    jwtConfigured,
    dbConnected,
    timezone: TIMEZONE,
    serverDateWita: witaToday(),
    serverTimeWita: witaNowTime(),
    error,
  });
});

// ---------- Auth Routes ----------
app.post('/api/auth/register', requireDb, async (req, res) => {
  try {
    const name = sanitizeStr(req.body.name, 120);
    const email = sanitizeStr(req.body.email, 180).toLowerCase();
    const password = String(req.body.password || '');

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Format email tidak valid.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    }

    const db = getPool();
    const existing = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, created_at',
      [name, email, passwordHash]
    );
    const user = result.rows[0];
    const token = signToken(user);
    setSessionCookie(res, token);
    res.status(201).json({ user });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Gagal mendaftarkan akun.' });
  }
});

app.post('/api/auth/login', requireDb, async (req, res) => {
  try {
    const email = sanitizeStr(req.body.email, 180).toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
    }

    const db = getPool();
    const result = await db.query(
      'SELECT id, name, email, password_hash, created_at FROM users WHERE email = $1',
      [email]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Email atau kata sandi salah.' });
    }
    const row = result.rows[0];
    const ok = await bcrypt.compare(password, row.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Email atau kata sandi salah.' });
    }

    const user = { id: row.id, name: row.name, email: row.email, created_at: row.created_at };
    const token = signToken(user);
    setSessionCookie(res, token);
    res.json({ user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Gagal memproses login.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

app.get('/api/auth/me', requireDb, requireAuth, async (req, res) => {
  try {
    const db = getPool();
    const result = await db.query('SELECT id, name, email, created_at FROM users WHERE id = $1', [req.user.id]);
    if (result.rows.length === 0) {
      res.clearCookie(COOKIE_NAME, { path: '/' });
      return res.status(401).json({ error: 'Akun tidak ditemukan.' });
    }
    res.json({ user: result.rows[0] });
  } catch (err) {
    console.error('Auth me error:', err);
    res.status(500).json({ error: 'Gagal memeriksa sesi.' });
  }
});

// ---------- Full Bootstrap Sync ----------
app.get('/api/bootstrap', requireDb, requireAuth, async (req, res) => {
  try {
    const db = getPool();
    const uid = req.user.id;
    const [schedulesRes, changesRes, txRes, evalRes] = await Promise.all([
      db.query(
        'SELECT * FROM schedules WHERE user_id = $1 ORDER BY schedule_date ASC, start_time ASC, id ASC',
        [uid]
      ),
      db.query(
        'SELECT * FROM schedule_changes WHERE user_id = $1 ORDER BY changed_at DESC, id DESC',
        [uid]
      ),
      db.query(
        'SELECT * FROM transactions WHERE user_id = $1 ORDER BY tx_date ASC, tx_time ASC, id ASC',
        [uid]
      ),
      db.query(
        'SELECT * FROM evaluations WHERE user_id = $1 ORDER BY eval_date DESC',
        [uid]
      ),
    ]);

    res.json({
      schedules: schedulesRes.rows,
      scheduleChanges: changesRes.rows,
      transactions: txRes.rows.map(normalizeTransactionRow),
      evaluations: evalRes.rows,
    });
  } catch (err) {
    console.error('Bootstrap error:', err);
    res.status(500).json({ error: 'Gagal memuat data dari database.' });
  }
});

// ---------- Schedules CRUD ----------
app.post('/api/schedules', requireDb, requireAuth, async (req, res) => {
  try {
    const title = sanitizeStr(req.body.title, 200);
    const scheduleDate = sanitizeStr(req.body.schedule_date, 10);
    const startTime = sanitizeStr(req.body.start_time, 5);
    const endTime = sanitizeStr(req.body.end_time, 5);
    const location = sanitizeStr(req.body.location, 200);
    const category = sanitizeStr(req.body.category, 80) || 'Pribadi';
    const notes = sanitizeStr(req.body.notes, 2000);
    const priority = PRIORITIES.includes(req.body.priority) ? req.body.priority : 'sedang';

    if (!title) return res.status(400).json({ error: 'Nama kegiatan wajib diisi.' });
    if (!DATE_RE.test(scheduleDate)) return res.status(400).json({ error: 'Format tanggal tidak valid.' });
    if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
      return res.status(400).json({ error: 'Format jam harus HH:MM.' });
    }
    if (endTime <= startTime) {
      return res.status(400).json({ error: 'Jam selesai harus lebih besar dari jam mulai.' });
    }

    const db = getPool();
    const result = await db.query(
      `INSERT INTO schedules
       (user_id, title, schedule_date, start_time, end_time, location, category, notes, priority, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'belum')
       RETURNING *`,
      [req.user.id, title, scheduleDate, startTime, endTime, location, category, notes, priority]
    );
    res.status(201).json({ schedule: result.rows[0] });
  } catch (err) {
    console.error('Create schedule error:', err);
    res.status(500).json({ error: 'Gagal menyimpan jadwal.' });
  }
});

app.put('/api/schedules/:id', requireDb, requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID jadwal tidak valid.' });

    const title = sanitizeStr(req.body.title, 200);
    const scheduleDate = sanitizeStr(req.body.schedule_date, 10);
    const startTime = sanitizeStr(req.body.start_time, 5);
    const endTime = sanitizeStr(req.body.end_time, 5);
    const location = sanitizeStr(req.body.location, 200);
    const category = sanitizeStr(req.body.category, 80) || 'Pribadi';
    const notes = sanitizeStr(req.body.notes, 2000);
    const priority = PRIORITIES.includes(req.body.priority) ? req.body.priority : 'sedang';

    if (!title) return res.status(400).json({ error: 'Nama kegiatan wajib diisi.' });
    if (!DATE_RE.test(scheduleDate)) return res.status(400).json({ error: 'Format tanggal tidak valid.' });
    if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
      return res.status(400).json({ error: 'Format jam harus HH:MM.' });
    }
    if (endTime <= startTime) {
      return res.status(400).json({ error: 'Jam selesai harus lebih besar dari jam mulai.' });
    }

    const db = getPool();
    const result = await db.query(
      `UPDATE schedules
       SET title=$1, schedule_date=$2, start_time=$3, end_time=$4,
           location=$5, category=$6, notes=$7, priority=$8, updated_at=NOW()
       WHERE id=$9 AND user_id=$10
       RETURNING *`,
      [title, scheduleDate, startTime, endTime, location, category, notes, priority, id, req.user.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    res.json({ schedule: result.rows[0] });
  } catch (err) {
    console.error('Update schedule error:', err);
    res.status(500).json({ error: 'Gagal memperbarui jadwal.' });
  }
});

app.patch('/api/schedules/:id/status', requireDb, requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = sanitizeStr(req.body.status, 25);
    const failureReason = sanitizeStr(req.body.failure_reason, 1000);

    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID jadwal tidak valid.' });
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Status kegiatan tidak valid.' });

    const db = getPool();
    let completedAtSql = 'NULL';
    const params = [status, status === 'tidak_terlaksana' ? failureReason : '', id, req.user.id];
    if (status === 'selesai') {
      completedAtSql = 'COALESCE($5::timestamptz, NOW())';
      let customCompleted = null;
      if (req.body.completed_at) {
        const parsed = new Date(req.body.completed_at);
        if (!Number.isNaN(parsed.getTime())) customCompleted = parsed.toISOString();
      }
      params.push(customCompleted);
    }

    const result = await db.query(
      `UPDATE schedules
       SET status=$1,
           failure_reason=$2,
           completed_at=${completedAtSql},
           updated_at=NOW()
       WHERE id=$3 AND user_id=$4
       RETURNING *`,
      params
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    res.json({ schedule: result.rows[0] });
  } catch (err) {
    console.error('Patch status error:', err);
    res.status(500).json({ error: 'Gagal mengubah status jadwal.' });
  }
});

app.post('/api/schedules/:id/change', requireDb, requireAuth, async (req, res) => {
  const db = getPool();
  const client = await db.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      client.release();
      return res.status(400).json({ error: 'ID jadwal tidak valid.' });
    }

    const newTitle = sanitizeStr(req.body.new_title, 200);
    const newDate = sanitizeStr(req.body.new_date, 10);
    const newStartTime = sanitizeStr(req.body.new_start_time, 5);
    const newEndTime = sanitizeStr(req.body.new_end_time, 5);
    const newLocation = sanitizeStr(req.body.new_location, 200);
    const newCategory = sanitizeStr(req.body.new_category, 80) || 'Pribadi';
    const reason = sanitizeStr(req.body.reason, 1000);
    const extraNote = sanitizeStr(req.body.extra_note, 1500);

    if (!newTitle) return res.status(400).json({ error: 'Nama kegiatan baru wajib diisi.' });
    if (!DATE_RE.test(newDate)) return res.status(400).json({ error: 'Format tanggal baru tidak valid.' });
    if (!TIME_RE.test(newStartTime) || !TIME_RE.test(newEndTime)) {
      return res.status(400).json({ error: 'Format jam harus HH:MM.' });
    }
    if (newEndTime <= newStartTime) {
      return res.status(400).json({ error: 'Jam selesai harus lebih besar dari jam mulai.' });
    }
    if (!reason) return res.status(400).json({ error: 'Alasan perubahan jadwal wajib diisi.' });

    await client.query('BEGIN');
    const origRes = await client.query(
      'SELECT * FROM schedules WHERE id=$1 AND user_id=$2 FOR UPDATE',
      [id, req.user.id]
    );
    if (origRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    }
    const orig = origRes.rows[0];

    const changeRes = await client.query(
      `INSERT INTO schedule_changes
       (user_id, schedule_id, original_title, original_date, original_start_time, original_end_time,
        original_location, original_category, new_title, new_date, new_start_time, new_end_time,
        new_location, new_category, reason, extra_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       RETURNING *`,
      [
        req.user.id,
        id,
        orig.title,
        orig.schedule_date,
        orig.start_time,
        orig.end_time,
        orig.location || '',
        orig.category || 'Pribadi',
        newTitle,
        newDate,
        newStartTime,
        newEndTime,
        newLocation,
        newCategory,
        reason,
        extraNote,
      ]
    );

    const updRes = await client.query(
      `UPDATE schedules
       SET title=$1, schedule_date=$2, start_time=$3, end_time=$4,
           location=$5, category=$6, has_changes=TRUE, change_count=change_count+1, updated_at=NOW()
       WHERE id=$7 AND user_id=$8
       RETURNING *`,
      [newTitle, newDate, newStartTime, newEndTime, newLocation, newCategory, id, req.user.id]
    );

    await client.query('COMMIT');
    res.status(201).json({ schedule: updRes.rows[0], change: changeRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Schedule change error:', err);
    res.status(500).json({ error: 'Gagal mencatat perubahan jadwal.' });
  } finally {
    client.release();
  }
});

app.delete('/api/schedules/:id', requireDb, requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID jadwal tidak valid.' });
    const db = getPool();
    const result = await db.query(
      'DELETE FROM schedules WHERE id=$1 AND user_id=$2 RETURNING id',
      [id, req.user.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    res.json({ deletedId: id });
  } catch (err) {
    console.error('Delete schedule error:', err);
    res.status(500).json({ error: 'Gagal menghapus jadwal.' });
  }
});

// ---------- Transactions CRUD ----------
app.post('/api/transactions', requireDb, requireAuth, async (req, res) => {
  try {
    const type = sanitizeStr(req.body.type, 20);
    const title = sanitizeStr(req.body.title, 200);
    const amount = Math.round(Number(req.body.amount));
    const txDate = sanitizeStr(req.body.tx_date, 10);
    const txTime = sanitizeStr(req.body.tx_time, 5);
    const category = sanitizeStr(req.body.category, 80) || 'Lainnya';
    const notes = sanitizeStr(req.body.notes, 1500);

    if (!TX_TYPES.includes(type)) return res.status(400).json({ error: 'Jenis transaksi tidak valid.' });
    if (!title) return res.status(400).json({ error: 'Nama transaksi wajib diisi.' });
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Nominal harus lebih dari 0.' });
    if (!DATE_RE.test(txDate)) return res.status(400).json({ error: 'Format tanggal tidak valid.' });
    if (!TIME_RE.test(txTime)) return res.status(400).json({ error: 'Format jam harus HH:MM.' });

    const db = getPool();
    const result = await db.query(
      `INSERT INTO transactions
       (user_id, type, title, amount, tx_date, tx_time, category, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [req.user.id, type, title, amount, txDate, txTime, category, notes]
    );
    res.status(201).json({ transaction: normalizeTransactionRow(result.rows[0]) });
  } catch (err) {
    console.error('Create tx error:', err);
    res.status(500).json({ error: 'Gagal mencatat transaksi.' });
  }
});

app.put('/api/transactions/:id', requireDb, requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID transaksi tidak valid.' });

    const type = sanitizeStr(req.body.type, 20);
    const title = sanitizeStr(req.body.title, 200);
    const amount = Math.round(Number(req.body.amount));
    const txDate = sanitizeStr(req.body.tx_date, 10);
    const txTime = sanitizeStr(req.body.tx_time, 5);
    const category = sanitizeStr(req.body.category, 80) || 'Lainnya';
    const notes = sanitizeStr(req.body.notes, 1500);

    if (!TX_TYPES.includes(type)) return res.status(400).json({ error: 'Jenis transaksi tidak valid.' });
    if (!title) return res.status(400).json({ error: 'Nama transaksi wajib diisi.' });
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Nominal harus lebih dari 0.' });
    if (!DATE_RE.test(txDate)) return res.status(400).json({ error: 'Format tanggal tidak valid.' });
    if (!TIME_RE.test(txTime)) return res.status(400).json({ error: 'Format jam harus HH:MM.' });

    const db = getPool();
    const result = await db.query(
      `UPDATE transactions
       SET type=$1, title=$2, amount=$3, tx_date=$4, tx_time=$5, category=$6, notes=$7, updated_at=NOW()
       WHERE id=$8 AND user_id=$9
       RETURNING *`,
      [type, title, amount, txDate, txTime, category, notes, id, req.user.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    res.json({ transaction: normalizeTransactionRow(result.rows[0]) });
  } catch (err) {
    console.error('Update tx error:', err);
    res.status(500).json({ error: 'Gagal memperbarui transaksi.' });
  }
});

app.delete('/api/transactions/:id', requireDb, requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID transaksi tidak valid.' });
    const db = getPool();
    const result = await db.query(
      'DELETE FROM transactions WHERE id=$1 AND user_id=$2 RETURNING id',
      [id, req.user.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    res.json({ deletedId: id });
  } catch (err) {
    console.error('Delete tx error:', err);
    res.status(500).json({ error: 'Gagal menghapus transaksi.' });
  }
});

// ---------- Evaluations Upsert ----------
app.put('/api/evaluations/:date', requireDb, requireAuth, async (req, res) => {
  try {
    const evalDate = sanitizeStr(req.params.date, 10);
    if (!DATE_RE.test(evalDate)) return res.status(400).json({ error: 'Format tanggal evaluasi tidak valid.' });

    const completedSummary = sanitizeStr(req.body.completed_summary, 4000);
    const missedSummary = sanitizeStr(req.body.missed_summary, 4000);
    const missedReasons = sanitizeStr(req.body.missed_reasons, 4000);
    const scheduleChangesNote = sanitizeStr(req.body.schedule_changes_note, 4000);
    const goodThings = sanitizeStr(req.body.good_things, 4000);
    const improvements = sanitizeStr(req.body.improvements, 4000);
    const tomorrowTarget = sanitizeStr(req.body.tomorrow_target, 4000);
    const freeNotes = sanitizeStr(req.body.free_notes, 6000);

    const db = getPool();
    const result = await db.query(
      `INSERT INTO evaluations
       (user_id, eval_date, completed_summary, missed_summary, missed_reasons, schedule_changes_note,
        good_things, improvements, tomorrow_target, free_notes, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
       ON CONFLICT (user_id, eval_date)
       DO UPDATE SET
         completed_summary=EXCLUDED.completed_summary,
         missed_summary=EXCLUDED.missed_summary,
         missed_reasons=EXCLUDED.missed_reasons,
         schedule_changes_note=EXCLUDED.schedule_changes_note,
         good_things=EXCLUDED.good_things,
         improvements=EXCLUDED.improvements,
         tomorrow_target=EXCLUDED.tomorrow_target,
         free_notes=EXCLUDED.free_notes,
         updated_at=NOW()
       RETURNING *`,
      [
        req.user.id,
        evalDate,
        completedSummary,
        missedSummary,
        missedReasons,
        scheduleChangesNote,
        goodThings,
        improvements,
        tomorrowTarget,
        freeNotes,
      ]
    );
    res.json({ evaluation: result.rows[0] });
  } catch (err) {
    console.error('Evaluation save error:', err);
    res.status(500).json({ error: 'Gagal menyimpan evaluasi harian.' });
  }
});

// ---------- JSON Backup Import / Restore ----------
app.post('/api/import', requireDb, requireAuth, async (req, res) => {
  const db = getPool();
  const client = await db.connect();
  try {
    const schedules = Array.isArray(req.body.schedules) ? req.body.schedules : [];
    const changes = Array.isArray(req.body.scheduleChanges) ? req.body.scheduleChanges : [];
    const transactions = Array.isArray(req.body.transactions) ? req.body.transactions : [];
    const evaluations = Array.isArray(req.body.evaluations) ? req.body.evaluations : [];
    const replaceExisting = Boolean(req.body.replaceExisting);

    await client.query('BEGIN');
    const uid = req.user.id;

    if (replaceExisting) {
      await client.query('DELETE FROM schedule_changes WHERE user_id=$1', [uid]);
      await client.query('DELETE FROM schedules WHERE user_id=$1', [uid]);
      await client.query('DELETE FROM transactions WHERE user_id=$1', [uid]);
      await client.query('DELETE FROM evaluations WHERE user_id=$1', [uid]);
    }

    const idMap = new Map();
    let schedCount = 0;
    for (const s of schedules) {
      const title = sanitizeStr(s.title, 200);
      const sd = sanitizeStr(s.schedule_date, 10);
      const st = sanitizeStr(s.start_time, 5);
      const et = sanitizeStr(s.end_time, 5);
      if (!title || !DATE_RE.test(sd) || !TIME_RE.test(st) || !TIME_RE.test(et)) continue;
      const priority = PRIORITIES.includes(s.priority) ? s.priority : 'sedang';
      const status = STATUSES.includes(s.status) ? s.status : 'belum';
      let completedAt = null;
      if (status === 'selesai' && s.completed_at) {
        const d = new Date(s.completed_at);
        if (!Number.isNaN(d.getTime())) completedAt = d.toISOString();
      }
      const ins = await client.query(
        `INSERT INTO schedules
         (user_id, title, schedule_date, start_time, end_time, location, category, notes, priority,
          status, completed_at, failure_reason, has_changes, change_count)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING id`,
        [
          uid,
          title,
          sd,
          st,
          et,
          sanitizeStr(s.location, 200),
          sanitizeStr(s.category, 80) || 'Pribadi',
          sanitizeStr(s.notes, 2000),
          priority,
          status,
          completedAt,
          sanitizeStr(s.failure_reason, 1000),
          Boolean(s.has_changes),
          Math.max(0, Number(s.change_count) || 0),
        ]
      );
      if (s.id !== undefined && s.id !== null) {
        idMap.set(String(s.id), ins.rows[0].id);
      }
      schedCount++;
    }

    let changeCount = 0;
    for (const c of changes) {
      if (!c.original_title || !c.new_title || !c.reason) continue;
      const mappedId = c.schedule_id !== undefined && c.schedule_id !== null
        ? idMap.get(String(c.schedule_id)) || null
        : null;
      let changedAt = new Date().toISOString();
      if (c.changed_at) {
        const d = new Date(c.changed_at);
        if (!Number.isNaN(d.getTime())) changedAt = d.toISOString();
      }
      await client.query(
        `INSERT INTO schedule_changes
         (user_id, schedule_id, original_title, original_date, original_start_time, original_end_time,
          original_location, original_category, new_title, new_date, new_start_time, new_end_time,
          new_location, new_category, reason, extra_note, changed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          uid,
          mappedId,
          sanitizeStr(c.original_title, 200),
          DATE_RE.test(String(c.original_date || '')) ? c.original_date : witaToday(),
          TIME_RE.test(String(c.original_start_time || '')) ? c.original_start_time : '00:00',
          TIME_RE.test(String(c.original_end_time || '')) ? c.original_end_time : '01:00',
          sanitizeStr(c.original_location, 200),
          sanitizeStr(c.original_category, 80) || 'Pribadi',
          sanitizeStr(c.new_title, 200),
          DATE_RE.test(String(c.new_date || '')) ? c.new_date : witaToday(),
          TIME_RE.test(String(c.new_start_time || '')) ? c.new_start_time : '00:00',
          TIME_RE.test(String(c.new_end_time || '')) ? c.new_end_time : '01:00',
          sanitizeStr(c.new_location, 200),
          sanitizeStr(c.new_category, 80) || 'Pribadi',
          sanitizeStr(c.reason, 1000),
          sanitizeStr(c.extra_note, 1500),
          changedAt,
        ]
      );
      changeCount++;
    }

    let txCount = 0;
    for (const t of transactions) {
      const type = TX_TYPES.includes(t.type) ? t.type : null;
      const title = sanitizeStr(t.title, 200);
      const amount = Math.round(Number(t.amount));
      const td = sanitizeStr(t.tx_date, 10);
      const tt = sanitizeStr(t.tx_time, 5);
      if (!type || !title || !Number.isFinite(amount) || amount <= 0 || !DATE_RE.test(td) || !TIME_RE.test(tt)) {
        continue;
      }
      await client.query(
        `INSERT INTO transactions
         (user_id, type, title, amount, tx_date, tx_time, category, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [uid, type, title, amount, td, tt, sanitizeStr(t.category, 80) || 'Lainnya', sanitizeStr(t.notes, 1500)]
      );
      txCount++;
    }

    let evalCount = 0;
    for (const ev of evaluations) {
      const ed = sanitizeStr(ev.eval_date, 10);
      if (!DATE_RE.test(ed)) continue;
      await client.query(
        `INSERT INTO evaluations
         (user_id, eval_date, completed_summary, missed_summary, missed_reasons, schedule_changes_note,
          good_things, improvements, tomorrow_target, free_notes, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
         ON CONFLICT (user_id, eval_date)
         DO UPDATE SET
           completed_summary=EXCLUDED.completed_summary,
           missed_summary=EXCLUDED.missed_summary,
           missed_reasons=EXCLUDED.missed_reasons,
           schedule_changes_note=EXCLUDED.schedule_changes_note,
           good_things=EXCLUDED.good_things,
           improvements=EXCLUDED.improvements,
           tomorrow_target=EXCLUDED.tomorrow_target,
           free_notes=EXCLUDED.free_notes,
           updated_at=NOW()`,
        [
          uid,
          ed,
          sanitizeStr(ev.completed_summary, 4000),
          sanitizeStr(ev.missed_summary, 4000),
          sanitizeStr(ev.missed_reasons, 4000),
          sanitizeStr(ev.schedule_changes_note, 4000),
          sanitizeStr(ev.good_things, 4000),
          sanitizeStr(ev.improvements, 4000),
          sanitizeStr(ev.tomorrow_target, 4000),
          sanitizeStr(ev.free_notes, 6000),
        ]
      );
      evalCount++;
    }

    await client.query('COMMIT');
    res.json({ imported: { schedules: schedCount, scheduleChanges: changeCount, transactions: txCount, evaluations: evalCount } });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Import error:', err);
    res.status(500).json({ error: 'Gagal memulihkan data backup: ' + err.message });
  } finally {
    client.release();
  }
});

// Serve static frontend (for local development; Vercel also serves public/ directly)
app.use(express.static(path.join(__dirname, 'public')));

app.get(/^\/(?!api\/).*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`My Daily Life berjalan di http://localhost:${PORT}`);
    console.log(`Mode: ${isDbConfigured() && isJwtConfigured() ? 'Cloud Sync (Neon PostgreSQL)' : 'Mode Lokal Browser (belum ada DATABASE_URL/JWT_SECRET)'}`);
  });
}

module.exports = app;
