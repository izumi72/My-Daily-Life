/* =====================================================================
 * My Daily Life — Personal Daily Planner & Finance Tracker (WITA)
 * Supports dual persistence:
 *   - Cloud Mode: Node.js + Express + Neon PostgreSQL (JWT HttpOnly Cookie)
 *   - Local Mode: Browser localStorage per isolated account (automatic fallback
 *                 when opened via file:// or when DATABASE_URL is not configured yet)
 * ===================================================================== */

(() => {
  'use strict';

  const TZ = 'Asia/Makassar'; // WITA (UTC+8)
  const LOCAL_USERS_KEY = 'mdl_local_users_v1';
  const LOCAL_SESSION_KEY = 'mdl_local_session_v1';
  const LOCAL_DATA_PREFIX = 'mdl_local_data_v1_';
  const ALARM_ENABLED_KEY = 'mdl_alarm_enabled_v1';
  const ALARM_FIRED_KEY = 'mdl_alarm_fired_v1';

  const state = {
    mode: 'local', // 'cloud' | 'local'
    health: null,
    user: null,
    schedules: [],
    scheduleChanges: [],
    transactions: [],
    evaluations: [],
    activeView: 'dashboard',
    selectedDate: '',
    evalDate: '',
    finMonth: '',
    tlFilter: 'all',
    histRange: 'month',
    repMode: 'weekly', // 'weekly' | 'monthly'
    repAnchorDate: '',
    alarmEnabled: false,
    activeAlarmScheduleId: null,
    charts: {
      dashProd: null,
      finCat: null,
      repProd: null,
      repFin: null,
    },
    confirmResolver: null,
    alarmInterval: null,
  };

  // ==================== HELPERS ====================
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function formatRupiah(num) {
    const n = Math.round(Number(num) || 0);
    const sign = n < 0 ? '-' : '';
    return `${sign}Rp${Math.abs(n).toLocaleString('id-ID')}`;
  }

  function witaDateStr(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  function witaTimeStr(date = new Date(), withSeconds = false) {
    const opts = {
      timeZone: TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    };
    if (withSeconds) opts.second = '2-digit';
    let str = new Intl.DateTimeFormat('en-GB', opts).format(date);
    if (str.startsWith('24:')) str = '00:' + str.slice(3);
    return str;
  }

  function witaHour(date = new Date()) {
    const h = Number(
      new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(date)
    );
    return h === 24 ? 0 : h;
  }

  function formatDateIndo(dateStr, includeWeekday = true) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '-';
    const d = new Date(`${dateStr}T12:00:00+08:00`);
    const opts = {
      timeZone: TZ,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    };
    if (includeWeekday) opts.weekday = 'long';
    return new Intl.DateTimeFormat('id-ID', opts).format(d);
  }

  function formatDateShortIndo(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '-';
    const d = new Date(`${dateStr}T12:00:00+08:00`);
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: TZ,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(d);
  }

  function formatTimestampWita(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: TZ,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(d) + ' WITA'
    );
  }

  function formatClockWita(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return witaTimeStr(d, false) + ' WITA';
  }

  function addDays(dateStr, delta) {
    const d = new Date(`${dateStr}T12:00:00+08:00`);
    d.setUTCDate(d.getUTCDate() + delta);
    return witaDateStr(d);
  }

  function getMondayOfWeek(dateStr) {
    const d = new Date(`${dateStr}T12:00:00+08:00`);
    const jsDay = d.getUTCDay(); // 0=Sun..6=Sat (since 12:00+08 = 04:00Z same day)
    const offset = jsDay === 0 ? -6 : 1 - jsDay;
    return addDays(dateStr, offset);
  }

  function getMonthDates(ym) {
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const dates = [];
    for (let i = 1; i <= lastDay; i++) {
      dates.push(`${y}-${String(m).padStart(2, '0')}-${String(i).padStart(2, '0')}`);
    }
    return dates;
  }

  function formatMonthIndo(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym;
    const d = new Date(`${ym}-15T12:00:00+08:00`);
    return new Intl.DateTimeFormat('id-ID', { timeZone: TZ, month: 'long', year: 'numeric' }).format(d);
  }

  function getGreeting(hour) {
    if (hour >= 4 && hour < 11) return 'Selamat Pagi';
    if (hour >= 11 && hour < 15) return 'Selamat Siang';
    if (hour >= 15 && hour < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  }

  function statusLabel(status) {
    switch (status) {
      case 'selesai': return 'Selesai';
      case 'berjalan': return 'Sedang Dikerjakan';
      case 'tidak_terlaksana': return 'Tidak Terlaksana';
      default: return 'Belum Dikerjakan';
    }
  }

  function priorityMeta(priority) {
    if (priority === 'tinggi') return { label: 'Tinggi', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    if (priority === 'rendah') return { label: 'Rendah', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    return { label: 'Sedang', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
  }

  function showToast(msg, type = 'success') {
    const container = $('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    const color =
      type === 'error'
        ? 'bg-rose-600 text-white'
        : type === 'warning'
        ? 'bg-amber-600 text-white'
        : type === 'info'
        ? 'bg-slate-900 text-white'
        : 'bg-emerald-600 text-white';
    el.className = `toast-item pointer-events-auto px-4 py-3 rounded-2xl shadow-lg text-xs font-semibold flex items-center gap-2 ${color}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  function openModal(id) {
    const m = $(id);
    if (!m) return;
    m.classList.remove('hidden');
    refreshIcons();
  }

  function closeModal(id) {
    const m = $(id);
    if (!m) return;
    m.classList.add('hidden');
    if (id === 'confirm-modal' && state.confirmResolver) {
      state.confirmResolver(false);
      state.confirmResolver = null;
    }
  }

  function askConfirm(title, message, okText = 'Ya, Hapus') {
    return new Promise((resolve) => {
      state.confirmResolver = resolve;
      $('confirm-title').textContent = title;
      $('confirm-message').textContent = message;
      $('confirm-ok').textContent = okText;
      openModal('confirm-modal');
    });
  }

  // ==================== LOCAL PASSWORD HASHING ====================
  async function hashLocalPassword(password, salt) {
    if (window.crypto && window.crypto.subtle) {
      const enc = new TextEncoder();
      const buf = await window.crypto.subtle.digest('SHA-256', enc.encode(`${salt}:${password}`));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Simple deterministic fallback for plain HTTP non-secure contexts
    let h = 5381;
    const s = `${salt}:${password}`;
    for (let i = 0; i < s.length; i++) h = (h * 33) ^ s.charCodeAt(i);
    return 'fb_' + (h >>> 0).toString(16);
  }

  function getLocalUsers() {
    try { return JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || '[]'); } catch { return []; }
  }
  function saveLocalUsers(users) {
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  }
  function loadLocalData(uid) {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_DATA_PREFIX + uid) || 'null');
      return raw || { schedules: [], scheduleChanges: [], transactions: [], evaluations: [], nextId: 1 };
    } catch {
      return { schedules: [], scheduleChanges: [], transactions: [], evaluations: [], nextId: 1 };
    }
  }
  function persistLocalData() {
    if (state.mode !== 'local' || !state.user) return;
    const existing = loadLocalData(state.user.id);
    const maxId = Math.max(
      existing.nextId || 1,
      ...state.schedules.map((x) => Number(x.id) || 0),
      ...state.scheduleChanges.map((x) => Number(x.id) || 0),
      ...state.transactions.map((x) => Number(x.id) || 0),
      ...state.evaluations.map((x) => Number(x.id) || 0)
    ) + 1;
    localStorage.setItem(
      LOCAL_DATA_PREFIX + state.user.id,
      JSON.stringify({
        schedules: state.schedules,
        scheduleChanges: state.scheduleChanges,
        transactions: state.transactions,
        evaluations: state.evaluations,
        nextId: maxId,
      })
    );
  }
  function allocLocalId() {
    const existing = loadLocalData(state.user.id);
    const next = Math.max(
      existing.nextId || 1,
      ...state.schedules.map((x) => Number(x.id) || 0),
      ...state.scheduleChanges.map((x) => Number(x.id) || 0),
      ...state.transactions.map((x) => Number(x.id) || 0),
      ...state.evaluations.map((x) => Number(x.id) || 0)
    ) + 1;
    existing.nextId = next + 1;
    localStorage.setItem(LOCAL_DATA_PREFIX + state.user.id, JSON.stringify({
      ...existing,
      schedules: state.schedules,
      scheduleChanges: state.scheduleChanges,
      transactions: state.transactions,
      evaluations: state.evaluations,
      nextId: next + 1,
    }));
    return next;
  }

  // ==================== API ADAPTER ====================
  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const err = new Error(data.error || `Terjadi kesalahan (${res.status})`);
      err.status = res.status;
      err.code = data.code;
      throw err;
    }
    return data;
  }

  async function detectMode() {
    if (window.location.protocol === 'file:') {
      state.mode = 'local';
      state.health = { ok: true, mode: 'local', reason: 'Dibuka langsung dari file lokal (tanpa server)' };
      return;
    }
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error('Health endpoint tidak merespons');
      const health = await res.json();
      state.health = health;
      state.mode = health.mode === 'cloud' ? 'cloud' : 'local';
    } catch {
      state.mode = 'local';
      state.health = { ok: true, mode: 'local', reason: 'Server API tidak terdeteksi (mode browser offline)' };
    }
  }

  function updateModeBadges() {
    const isCloud = state.mode === 'cloud';
    const text = isCloud ? 'Cloud Sync (Neon PostgreSQL)' : 'Mode Lokal (Browser)';
    const dotCls = isCloud ? 'bg-emerald-500' : 'bg-amber-500';

    const authDot = $('auth-mode-dot');
    const authText = $('auth-mode-text');
    const authBadge = $('auth-mode-badge');
    if (authDot && authText && authBadge) {
      authDot.className = `w-2.5 h-2.5 rounded-full ${dotCls}`;
      authText.textContent = text;
      authBadge.className = isCloud
        ? 'w-full mb-5 px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition hover:opacity-90 bg-emerald-50 border-emerald-200 text-emerald-800'
        : 'w-full mb-5 px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition hover:opacity-90 bg-amber-50 border-amber-200 text-amber-800';
    }

    const sbDot = $('sidebar-mode-dot');
    const sbText = $('sidebar-mode-text');
    const mbDot = $('mobile-mode-dot');
    if (sbDot) sbDot.className = `w-2 h-2 rounded-full ${dotCls} shrink-0`;
    if (sbText) sbText.textContent = isCloud ? 'Cloud Sync (Neon)' : 'Mode Lokal Browser';
    if (mbDot) mbDot.className = `block w-2.5 h-2.5 rounded-full ${dotCls}`;
  }

  function renderCloudInfoModal() {
    const body = $('cloud-info-body');
    if (state.mode === 'cloud') {
      body.innerHTML = `
        <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
          Terhubung ke Neon PostgreSQL (Cloud Sync Aktif)
        </div>
        <p>Semua jadwal, checklist bukti, riwayat perubahan, transaksi keuangan, dan evaluasi Anda tersimpan permanen di database cloud dan otomatis sinkron antara HP, laptop, dan tablet.</p>
        <p class="text-slate-500">Status koneksi server: <strong>${state.health && state.health.dbConnected ? 'Terkoneksi' : 'Aktif'}</strong> • Zona waktu: <strong>WITA (Asia/Makassar)</strong>.</p>
      `;
    } else {
      body.innerHTML = `
        <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
          Saat ini berjalan di Mode Lokal Browser
        </div>
        <p>Data disimpan di browser perangkat ini saja (terisolasi per akun lokal). Jangan lupa gunakan fitur <strong>Backup JSON</strong> secara rutin.</p>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
          <div class="font-bold text-slate-900">Cara Mengaktifkan Cloud Sync (Neon + Vercel):</div>
          <ol class="list-decimal list-inside space-y-1">
            <li>Buat database gratis di <strong>console.neon.tech</strong> dan salin connection string.</li>
            <li>Di Vercel → <em>Settings → Environment Variables</em>, tambahkan:
              <div class="mt-1 font-mono text-[11px] bg-white p-2 rounded-lg border border-slate-200">DATABASE_URL=postgresql://...<br/>JWT_SECRET=string_acak_panjang_min_32_karakter</div>
            </li>
            <li>Klik <strong>Redeploy</strong> di Vercel. Tabel database akan dibuat otomatis.</li>
          </ol>
        </div>
        ${state.health && state.health.error ? `<p class="text-rose-600 font-medium">Detail server: ${escapeHtml(state.health.error)}</p>` : ''}
      `;
    }
    openModal('cloud-info-modal');
  }

  // ==================== AUTH ACTIONS ====================
  async function loadUserData() {
    if (state.mode === 'cloud') {
      const data = await apiFetch('/api/bootstrap');
      state.schedules = data.schedules || [];
      state.scheduleChanges = data.scheduleChanges || [];
      state.transactions = (data.transactions || []).map((t) => ({ ...t, amount: Number(t.amount) }));
      state.evaluations = data.evaluations || [];
    } else {
      const data = loadLocalData(state.user.id);
      state.schedules = data.schedules || [];
      state.scheduleChanges = data.scheduleChanges || [];
      state.transactions = (data.transactions || []).map((t) => ({ ...t, amount: Number(t.amount) }));
      state.evaluations = data.evaluations || [];
    }
  }

  async function enterApp(user) {
    state.user = user;
    await loadUserData();
    $('sidebar-user-name').textContent = user.name || 'Pengguna';
    $('sidebar-user-email').textContent = user.email || '';
    $('auth-screen').classList.add('hidden');
    $('app-shell').classList.remove('hidden');

    const today = witaDateStr();
    if (!state.selectedDate) state.selectedDate = today;
    if (!state.evalDate) state.evalDate = today;
    if (!state.finMonth) state.finMonth = today.slice(0, 7);
    if (!state.repAnchorDate) state.repAnchorDate = today;

    $('sched-date-input').value = state.selectedDate;
    $('eval-date-input').value = state.evalDate;
    $('fin-month-input').value = state.finMonth;
    $('inline-tx-time').value = witaTimeStr(new Date(), false);

    switchView(state.activeView || 'dashboard');
    startAlarmEngine();
    refreshIcons();
  }

  async function handleLogin(e) {
    e.preventDefault();
    const errEl = $('auth-error');
    errEl.classList.add('hidden');
    const email = $('login-email').value.trim().toLowerCase();
    const password = $('login-password').value;
    const btn = $('login-submit');
    btn.disabled = true;
    btn.textContent = 'Memproses...';

    try {
      if (state.mode === 'cloud') {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        await enterApp(res.user);
        showToast(`Selamat datang kembali, ${res.user.name}!`);
      } else {
        const users = getLocalUsers();
        const found = users.find((u) => u.email === email);
        if (!found) throw new Error('Email belum terdaftar di browser ini.');
        const hash = await hashLocalPassword(password, found.salt);
        if (hash !== found.passwordHash) throw new Error('Kata sandi salah.');
        const user = { id: found.id, name: found.name, email: found.email };
        localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
        await enterApp(user);
        showToast(`Masuk di Mode Lokal sebagai ${user.name}`);
      }
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Masuk ke Dashboard';
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    const errEl = $('auth-error');
    errEl.classList.add('hidden');
    const name = $('reg-name').value.trim();
    const email = $('reg-email').value.trim().toLowerCase();
    const password = $('reg-password').value;
    const btn = $('reg-submit');
    btn.disabled = true;
    btn.textContent = 'Mendaftarkan...';

    try {
      if (state.mode === 'cloud') {
        const res = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password }),
        });
        await enterApp(res.user);
        showToast('Akun berhasil dibuat & terhubung ke cloud!');
      } else {
        const users = getLocalUsers();
        if (users.some((u) => u.email === email)) {
          throw new Error('Email sudah terdaftar di browser ini.');
        }
        const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
        const passwordHash = await hashLocalPassword(password, salt);
        const newUser = { id: 'u_' + Date.now(), name, email, salt, passwordHash };
        users.push(newUser);
        saveLocalUsers(users);
        const user = { id: newUser.id, name: newUser.name, email: newUser.email };
        localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
        await enterApp(user);
        showToast('Akun lokal berhasil dibuat!');
      }
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Buat Akun Baru';
    }
  }

  async function handleLogout() {
    const ok = await askConfirm('Keluar dari Akun', 'Yakin ingin keluar dari My Daily Life?', 'Keluar');
    if (!ok) return;
    if (state.mode === 'cloud') {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    } else {
      localStorage.removeItem(LOCAL_SESSION_KEY);
    }
    state.user = null;
    state.schedules = [];
    state.scheduleChanges = [];
    state.transactions = [];
    state.evaluations = [];
    stopAlarmEngine();
    $('app-shell').classList.add('hidden');
    $('auth-screen').classList.remove('hidden');
    $('login-password').value = '';
    showToast('Anda telah keluar.', 'info');
  }

  // ==================== DATA MUTATIONS ====================
  async function createSchedule(payload) {
    if (state.mode === 'cloud') {
      const res = await apiFetch('/api/schedules', { method: 'POST', body: JSON.stringify(payload) });
      state.schedules.push(res.schedule);
      return res.schedule;
    }
    const now = new Date().toISOString();
    const s = {
      id: allocLocalId(),
      title: payload.title,
      schedule_date: payload.schedule_date,
      start_time: payload.start_time,
      end_time: payload.end_time,
      location: payload.location || '',
      category: payload.category || 'Pribadi',
      notes: payload.notes || '',
      priority: payload.priority || 'sedang',
      status: 'belum',
      completed_at: null,
      failure_reason: '',
      has_changes: false,
      change_count: 0,
      created_at: now,
      updated_at: now,
    };
    state.schedules.push(s);
    persistLocalData();
    return s;
  }

  async function updateSchedule(id, payload) {
    if (state.mode === 'cloud') {
      const res = await apiFetch(`/api/schedules/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      const idx = state.schedules.findIndex((s) => Number(s.id) === Number(id));
      if (idx >= 0) state.schedules[idx] = res.schedule;
      return res.schedule;
    }
    const idx = state.schedules.findIndex((s) => Number(s.id) === Number(id));
    if (idx < 0) throw new Error('Jadwal tidak ditemukan.');
    state.schedules[idx] = { ...state.schedules[idx], ...payload, updated_at: new Date().toISOString() };
    persistLocalData();
    return state.schedules[idx];
  }

  async function setScheduleStatus(id, status, failureReason = '') {
    const completedAt = status === 'selesai' ? new Date().toISOString() : null;
    if (state.mode === 'cloud') {
      const res = await apiFetch(`/api/schedules/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, failure_reason: failureReason, completed_at: completedAt }),
      });
      const idx = state.schedules.findIndex((s) => Number(s.id) === Number(id));
      if (idx >= 0) state.schedules[idx] = res.schedule;
      return res.schedule;
    }
    const idx = state.schedules.findIndex((s) => Number(s.id) === Number(id));
    if (idx < 0) throw new Error('Jadwal tidak ditemukan.');
    state.schedules[idx] = {
      ...state.schedules[idx],
      status,
      completed_at: completedAt,
      failure_reason: status === 'tidak_terlaksana' ? failureReason : '',
      updated_at: new Date().toISOString(),
    };
    persistLocalData();
    return state.schedules[idx];
  }

  async function recordScheduleChange(id, payload) {
    if (state.mode === 'cloud') {
      const res = await apiFetch(`/api/schedules/${id}/change`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const idx = state.schedules.findIndex((s) => Number(s.id) === Number(id));
      if (idx >= 0) state.schedules[idx] = res.schedule;
      state.scheduleChanges.unshift(res.change);
      return res;
    }
    const idx = state.schedules.findIndex((s) => Number(s.id) === Number(id));
    if (idx < 0) throw new Error('Jadwal tidak ditemukan.');
    const orig = state.schedules[idx];
    const change = {
      id: allocLocalId(),
      schedule_id: orig.id,
      original_title: orig.title,
      original_date: orig.schedule_date,
      original_start_time: orig.start_time,
      original_end_time: orig.end_time,
      original_location: orig.location || '',
      original_category: orig.category || 'Pribadi',
      new_title: payload.new_title,
      new_date: payload.new_date,
      new_start_time: payload.new_start_time,
      new_end_time: payload.new_end_time,
      new_location: payload.new_location || '',
      new_category: payload.new_category || 'Pribadi',
      reason: payload.reason,
      extra_note: payload.extra_note || '',
      changed_at: new Date().toISOString(),
    };
    state.scheduleChanges.unshift(change);
    state.schedules[idx] = {
      ...orig,
      title: payload.new_title,
      schedule_date: payload.new_date,
      start_time: payload.new_start_time,
      end_time: payload.new_end_time,
      location: payload.new_location || '',
      category: payload.new_category || 'Pribadi',
      has_changes: true,
      change_count: (Number(orig.change_count) || 0) + 1,
      updated_at: new Date().toISOString(),
    };
    persistLocalData();
    return { schedule: state.schedules[idx], change };
  }

  async function deleteSchedule(id) {
    if (state.mode === 'cloud') {
      await apiFetch(`/api/schedules/${id}`, { method: 'DELETE' });
    }
    state.schedules = state.schedules.filter((s) => Number(s.id) !== Number(id));
    if (state.mode === 'local') persistLocalData();
  }

  async function createTransaction(payload) {
    if (state.mode === 'cloud') {
      const res = await apiFetch('/api/transactions', { method: 'POST', body: JSON.stringify(payload) });
      const tx = { ...res.transaction, amount: Number(res.transaction.amount) };
      state.transactions.push(tx);
      return tx;
    }
    const now = new Date().toISOString();
    const tx = {
      id: allocLocalId(),
      type: payload.type,
      title: payload.title,
      amount: Math.round(Number(payload.amount)),
      tx_date: payload.tx_date,
      tx_time: payload.tx_time,
      category: payload.category || 'Lainnya',
      notes: payload.notes || '',
      created_at: now,
      updated_at: now,
    };
    state.transactions.push(tx);
    persistLocalData();
    return tx;
  }

  async function updateTransaction(id, payload) {
    if (state.mode === 'cloud') {
      const res = await apiFetch(`/api/transactions/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      const tx = { ...res.transaction, amount: Number(res.transaction.amount) };
      const idx = state.transactions.findIndex((t) => Number(t.id) === Number(id));
      if (idx >= 0) state.transactions[idx] = tx;
      return tx;
    }
    const idx = state.transactions.findIndex((t) => Number(t.id) === Number(id));
    if (idx < 0) throw new Error('Transaksi tidak ditemukan.');
    state.transactions[idx] = {
      ...state.transactions[idx],
      ...payload,
      amount: Math.round(Number(payload.amount)),
      updated_at: new Date().toISOString(),
    };
    persistLocalData();
    return state.transactions[idx];
  }

  async function deleteTransaction(id) {
    if (state.mode === 'cloud') {
      await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
    }
    state.transactions = state.transactions.filter((t) => Number(t.id) !== Number(id));
    if (state.mode === 'local') persistLocalData();
  }

  async function saveEvaluation(evalDate, payload) {
    if (state.mode === 'cloud') {
      const res = await apiFetch(`/api/evaluations/${evalDate}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const idx = state.evaluations.findIndex((e) => e.eval_date === evalDate);
      if (idx >= 0) state.evaluations[idx] = res.evaluation;
      else state.evaluations.unshift(res.evaluation);
      return res.evaluation;
    }
    const now = new Date().toISOString();
    const idx = state.evaluations.findIndex((e) => e.eval_date === evalDate);
    if (idx >= 0) {
      state.evaluations[idx] = { ...state.evaluations[idx], ...payload, eval_date: evalDate, updated_at: now };
      persistLocalData();
      return state.evaluations[idx];
    }
    const ev = { id: allocLocalId(), eval_date: evalDate, ...payload, created_at: now, updated_at: now };
    state.evaluations.unshift(ev);
    persistLocalData();
    return ev;
  }

  // ==================== METRICS HELPERS ====================
  function computeDayStats(dateStr) {
    const dayScheds = state.schedules.filter((s) => s.schedule_date === dateStr);
    const dayTx = state.transactions.filter((t) => t.tx_date === dateStr);
    const total = dayScheds.length;
    const completed = dayScheds.filter((s) => s.status === 'selesai').length;
    const inProgress = dayScheds.filter((s) => s.status === 'berjalan').length;
    const notDone = dayScheds.filter((s) => s.status === 'belum').length;
    const missed = dayScheds.filter((s) => s.status === 'tidak_terlaksana').length;
    const incomplete = total - completed;
    const changed = dayScheds.filter((s) => s.has_changes || Number(s.change_count) > 0).length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    const income = dayTx.filter((t) => t.type === 'pemasukan').reduce((acc, t) => acc + Number(t.amount), 0);
    const expense = dayTx.filter((t) => t.type === 'pengeluaran').reduce((acc, t) => acc + Number(t.amount), 0);

    return {
      dayScheds,
      dayTx,
      total,
      completed,
      inProgress,
      notDone,
      missed,
      incomplete,
      changed,
      pct,
      income,
      expense,
      net: income - expense,
    };
  }

  // ==================== LIVE CLOCK ====================
  function tickClock() {
    const now = new Date();
    const t = witaTimeStr(now, true);
    const d = witaDateStr(now);
    const h = witaHour(now);

    const dc = $('dash-live-clock');
    if (dc) dc.textContent = t;
    const mc = $('mobile-live-clock');
    if (mc) mc.textContent = `${t} WITA`;
    const dd = $('dash-date-text');
    if (dd) dd.textContent = formatDateIndo(d, true);
    const dg = $('dash-greeting');
    if (dg && state.user) {
      const firstName = (state.user.name || '').split(' ')[0];
      dg.textContent = `${getGreeting(h)}, ${firstName}!`;
    }
  }

  // ==================== VIEW SWITCHING ====================
  function switchView(view) {
    state.activeView = view;
    document.querySelectorAll('.app-view').forEach((el) => el.classList.add('hidden'));
    const target = $(`view-${view}`);
    if (target) target.classList.remove('hidden');

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === view);
    });
    document.querySelectorAll('.mobile-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === view);
    });

    renderActiveView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderActiveView() {
    if (!state.user) return;
    if (state.activeView === 'dashboard') renderDashboard();
    else if (state.activeView === 'schedule') renderScheduleView();
    else if (state.activeView === 'finance') renderFinanceView();
    else if (state.activeView === 'evaluation') renderEvaluationView();
    else if (state.activeView === 'history') renderHistoryView();
    else if (state.activeView === 'report') renderReportView();
    refreshIcons();
  }

  function renderAllDependent() {
    renderActiveView();
  }

  // ==================== VIEW 1: DASHBOARD ====================
  function renderDashboard() {
    const today = witaDateStr();
    const stats = computeDayStats(today);

    $('kpi-total').textContent = stats.total;
    $('kpi-completed').textContent = stats.completed;
    $('kpi-pct-sub').textContent = `${stats.pct}% terlaksana`;
    $('kpi-incomplete').textContent = stats.incomplete;
    $('kpi-incomplete-detail').textContent = `${stats.notDone} belum • ${stats.inProgress} berjalan • ${stats.missed} tdk terlaksana`;
    $('kpi-changed').textContent = stats.changed;

    $('kpi-income').textContent = formatRupiah(stats.income);
    $('kpi-expense').textContent = formatRupiah(stats.expense);
    const netEl = $('kpi-net');
    netEl.textContent = formatRupiah(stats.net);
    netEl.className = `text-xl font-extrabold mt-1 tabular-nums ${stats.net < 0 ? 'text-rose-600' : stats.net > 0 ? 'text-emerald-600' : 'text-slate-900'}`;

    $('dash-pct-big').textContent = `${stats.pct}%`;
    $('dash-chart-center-pct').textContent = `${stats.pct}%`;
    $('dash-progress-bar').style.width = `${stats.pct}%`;

    // Doughnut Chart
    const canvas = $('dash-productivity-chart');
    if (canvas && window.Chart) {
      if (state.charts.dashProd) state.charts.dashProd.destroy();
      const hasData = stats.total > 0;
      const chartData = hasData
        ? [stats.completed, stats.inProgress, stats.notDone, stats.missed]
        : [1];
      const chartColors = hasData
        ? ['#059669', '#2563eb', '#cbd5e1', '#e11d48']
        : ['#f1f5f9'];
      const chartLabels = hasData
        ? ['Selesai', 'Sedang Dikerjakan', 'Belum Dikerjakan', 'Tidak Terlaksana']
        : ['Belum ada jadwal'];

      state.charts.dashProd = new Chart(canvas, {
        type: 'doughnut',
        data: {
          labels: chartLabels,
          datasets: [{ data: chartData, backgroundColor: chartColors, borderWidth: 0, hoverOffset: hasData ? 4 : 0 }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '72%',
          plugins: {
            legend: { display: false },
            tooltip: { enabled: hasData },
          },
        },
      });
    }

    $('dash-productivity-legend').innerHTML = `
      <div class="flex items-center justify-between px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-600"></span>Selesai</span><strong>${stats.completed}</strong>
      </div>
      <div class="flex items-center justify-between px-3 py-1.5 rounded-xl bg-blue-50 text-blue-800">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-blue-600"></span>Berjalan</span><strong>${stats.inProgress}</strong>
      </div>
      <div class="flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-slate-400"></span>Belum</span><strong>${stats.notDone}</strong>
      </div>
      <div class="flex items-center justify-between px-3 py-1.5 rounded-xl bg-rose-50 text-rose-800">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-rose-600"></span>Tdk Terlaksana</span><strong>${stats.missed}</strong>
      </div>
    `;

    // Today combined timeline preview
    const preview = $('dash-timeline-preview');
    const items = buildCombinedTimeline(stats.dayScheds, stats.dayTx);
    if (items.length === 0) {
      preview.innerHTML = `
        <div class="h-full flex flex-col items-center justify-center text-center py-10 px-4 rounded-2xl bg-slate-50 border border-dashed border-slate-200">
          <i data-lucide="calendar-days" class="w-8 h-8 text-slate-300 mb-2"></i>
          <div class="text-sm font-bold text-slate-700">Belum ada jadwal atau transaksi hari ini</div>
          <p class="text-xs text-slate-500 mt-1">Tambahkan kegiatan untuk mulai melacak produktivitas WITA hari ini.</p>
          <button type="button" data-action="load-template-today" class="mt-3 px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700">Isi Contoh Jadwal</button>
        </div>
      `;
    } else {
      preview.innerHTML = items.map((item) => {
        if (item.kind === 'schedule') {
          const s = item.data;
          const isDone = s.status === 'selesai';
          const badge =
            s.status === 'selesai'
              ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">✓ Selesai</span>'
              : s.status === 'berjalan'
              ? '<span class="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold">Sedang dikerjakan</span>'
              : s.status === 'tidak_terlaksana'
              ? '<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">Tidak terlaksana</span>'
              : '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold">Belum selesai</span>';
          return `
            <div class="flex items-center gap-3 p-3 rounded-2xl border ${isDone ? 'bg-emerald-50/40 border-emerald-200' : 'bg-white border-slate-200'}">
              <input type="checkbox" class="schedule-check" data-check-sched="${s.id}" ${isDone ? 'checked' : ''} />
              <div class="text-xs font-bold text-slate-500 tabular-nums w-12 shrink-0">${escapeHtml(s.start_time)}</div>
              <div class="flex-1 min-w-0">
                <div class="text-sm font-bold truncate ${isDone ? 'line-through text-slate-400' : 'text-slate-900'}">${escapeHtml(s.title)}</div>
                <div class="flex flex-wrap items-center gap-1.5 mt-0.5">
                  ${badge}
                  ${s.has_changes ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">Berubah</span>' : ''}
                </div>
              </div>
            </div>
          `;
        } else {
          const t = item.data;
          const isIn = t.type === 'pemasukan';
          return `
            <div class="flex items-center gap-3 p-3 rounded-2xl border ${isIn ? 'bg-emerald-50/60 border-emerald-200' : 'bg-rose-50/60 border-rose-200'}">
              <div class="w-[22px] h-[22px] rounded-md ${isIn ? 'bg-emerald-600' : 'bg-rose-600'} text-white flex items-center justify-center shrink-0">
                <i data-lucide="${isIn ? 'arrow-down-left' : 'arrow-up-right'}" class="w-3.5 h-3.5"></i>
              </div>
              <div class="text-xs font-bold text-slate-500 tabular-nums w-12 shrink-0">${escapeHtml(t.tx_time)}</div>
              <div class="flex-1 min-w-0">
                <div class="text-sm font-bold text-slate-900 truncate">${escapeHtml(t.title)}</div>
                <div class="text-[11px] font-bold ${isIn ? 'text-emerald-700' : 'text-rose-700'} tabular-nums">
                  ${isIn ? 'Pemasukan +' : 'Pengeluaran -'}${formatRupiah(t.amount)}
                </div>
              </div>
            </div>
          `;
        }
      }).join('');
    }
    tickClock();
  }

  function buildCombinedTimeline(scheds, txs) {
    const arr = [
      ...scheds.map((s) => ({ kind: 'schedule', time: s.start_time || '00:00', tie: 0, data: s })),
      ...txs.map((t) => ({ kind: 'transaction', time: t.tx_time || '00:00', tie: 1, data: t })),
    ];
    arr.sort((a, b) => a.time.localeCompare(b.time) || a.tie - b.tie || (Number(a.data.id) - Number(b.data.id)));
    return arr;
  }

  // ==================== VIEW 2: JADWAL HARIAN ====================
  function renderScheduleView() {
    const dateStr = state.selectedDate || witaDateStr();
    $('sched-date-input').value = dateStr;
    const today = witaDateStr();
    const tag = dateStr === today ? ' (Hari Ini)' : dateStr === addDays(today, 1) ? ' (Besok)' : dateStr === addDays(today, -1) ? ' (Kemarin)' : '';
    $('sched-date-human').textContent = formatDateIndo(dateStr, true) + tag;

    const stats = computeDayStats(dateStr);
    $('sched-stat-total').textContent = stats.total;
    $('sched-stat-done').textContent = stats.completed;
    $('sched-stat-progress').textContent = stats.inProgress;
    $('sched-stat-missed').textContent = stats.missed;
    $('sched-stat-changed').textContent = stats.changed;
    $('sched-stat-pct').textContent = `${stats.pct}%`;
    $('sched-progress-bar').style.width = `${stats.pct}%`;

    $('sched-fin-in').textContent = formatRupiah(stats.income);
    $('sched-fin-out').textContent = formatRupiah(stats.expense);
    const fn = $('sched-fin-net');
    fn.textContent = formatRupiah(stats.net);
    fn.className = stats.net < 0 ? 'text-rose-600' : stats.net > 0 ? 'text-emerald-600' : 'text-slate-900';

    document.querySelectorAll('.tl-filter-btn').forEach((btn) => {
      const active = btn.dataset.tlFilter === state.tlFilter;
      btn.className = active
        ? 'tl-filter-btn px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold'
        : 'tl-filter-btn px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-semibold hover:bg-slate-200';
    });

    let items = buildCombinedTimeline(stats.dayScheds, stats.dayTx);
    if (state.tlFilter === 'schedule') items = items.filter((i) => i.kind === 'schedule');
    else if (state.tlFilter === 'transaction') items = items.filter((i) => i.kind === 'transaction');
    else if (state.tlFilter === 'changed') items = items.filter((i) => i.kind === 'schedule' && (i.data.has_changes || Number(i.data.change_count) > 0));

    const container = $('schedule-timeline');
    const nowTime = witaTimeStr(new Date(), false);
    const isToday = dateStr === today;

    if (items.length === 0) {
      container.innerHTML = `
        <div class="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center">
          <i data-lucide="calendar-plus" class="w-10 h-10 text-slate-300 mx-auto mb-3"></i>
          <h3 class="text-base font-bold text-slate-700">Belum ada aktivitas pada tampilan ini</h3>
          <p class="text-xs text-slate-500 mt-1 max-w-md mx-auto">Tambahkan jadwal kegiatan baru, catat transaksi langsung di bar atas, atau muat contoh jadwal harian.</p>
          <div class="flex flex-wrap justify-center gap-2 mt-4">
            <button type="button" id="empty-add-sched" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700">+ Tambah Jadwal</button>
            <button type="button" data-action="load-template-active" class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200">Isi Contoh Jadwal</button>
          </div>
        </div>
      `;
      const eb = $('empty-add-sched');
      if (eb) eb.addEventListener('click', () => openScheduleModal(null, dateStr));
      return;
    }

    container.innerHTML = items.map((item) => {
      if (item.kind === 'schedule') {
        const s = item.data;
        const isDone = s.status === 'selesai';
        const isProg = s.status === 'berjalan';
        const isMissed = s.status === 'tidak_terlaksana';
        const isPast = isToday && s.status === 'belum' && s.end_time < nowTime;
        const prio = priorityMeta(s.priority);

        const cardCls = isDone
          ? 'bg-emerald-50/50 border-emerald-200'
          : isMissed
          ? 'bg-rose-50/40 border-rose-200'
          : isProg
          ? 'bg-blue-50/40 border-blue-200'
          : 'bg-white border-slate-200';
        const dotCls = isDone
          ? 'bg-emerald-600 border-emerald-200'
          : isMissed
          ? 'bg-rose-600 border-rose-200'
          : isProg
          ? 'bg-blue-600 border-blue-200'
          : 'bg-slate-400 border-slate-200';

        const androidIntent = buildAndroidAlarmIntent(s);

        return `
          <div class="timeline-item flex gap-3 sm:gap-4 items-start">
            <div class="hidden sm:flex flex-col items-end w-14 pt-3 shrink-0 tabular-nums">
              <span class="text-xs font-extrabold text-slate-800">${escapeHtml(s.start_time)}</span>
              <span class="text-[10px] font-medium text-slate-400">${escapeHtml(s.end_time)}</span>
            </div>
            <div class="relative z-10 w-8 flex justify-center pt-3.5 shrink-0">
              <span class="w-3.5 h-3.5 rounded-full border-4 ${dotCls}"></span>
            </div>
            <div class="flex-1 min-w-0 rounded-2xl border ${cardCls} p-4 shadow-sm transition hover:shadow-md">
              <div class="flex items-start gap-3">
                <input type="checkbox" class="schedule-check mt-0.5" data-check-sched="${s.id}" ${isDone ? 'checked' : ''} title="Centang sebagai bukti selesai" />
                <div class="flex-1 min-w-0">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="sm:hidden text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md tabular-nums">${escapeHtml(s.start_time)}–${escapeHtml(s.end_time)}</span>
                    <h4 class="text-sm sm:text-base font-bold ${isDone ? 'line-through text-slate-400' : 'text-slate-900'}">${escapeHtml(s.title)}</h4>
                  </div>

                  <div class="flex flex-wrap items-center gap-1.5 mt-2">
                    <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold ${prio.cls}">Prioritas ${prio.label}</span>
                    <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-semibold">${escapeHtml(s.category)}</span>
                    ${s.location ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-medium"><i data-lucide="map-pin" class="w-3 h-3"></i>${escapeHtml(s.location)}</span>` : ''}
                    ${s.has_changes ? `<button type="button" data-view-changes="${s.id}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-200 text-amber-800 text-[10px] font-bold hover:bg-amber-200 transition"><i data-lucide="git-compare" class="w-3 h-3"></i>Berubah (${s.change_count || 1}x)</button>` : ''}
                    ${isPast ? '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-medium">Melewati waktu rencana</span>' : ''}
                  </div>

                  ${s.notes ? `<p class="text-xs text-slate-600 mt-2 leading-relaxed">${escapeHtml(s.notes)}</p>` : ''}
                  ${isDone && s.completed_at ? `<div class="mt-2 inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-100/80 px-2.5 py-1 rounded-lg"><i data-lucide="check-check" class="w-3.5 h-3.5"></i>SELESAI • Dicatat ${escapeHtml(formatClockWita(s.completed_at))}</div>` : ''}
                  ${isMissed ? `<div class="mt-2 p-2.5 rounded-xl bg-rose-100/70 text-[11px] text-rose-800"><strong>Tidak terlaksana:</strong> ${escapeHtml(s.failure_reason || '-')}</div>` : ''}

                  <!-- Status Selector & Action Buttons -->
                  <div class="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-slate-200/70">
                    <select data-status-select="${s.id}" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30">
                      <option value="belum" ${s.status === 'belum' ? 'selected' : ''}>Belum dikerjakan</option>
                      <option value="berjalan" ${s.status === 'berjalan' ? 'selected' : ''}>Sedang dikerjakan</option>
                      <option value="selesai" ${s.status === 'selesai' ? 'selected' : ''}>Selesai</option>
                      <option value="tidak_terlaksana" ${s.status === 'tidak_terlaksana' ? 'selected' : ''}>Tidak terlaksana</option>
                    </select>
                    <div class="flex flex-wrap items-center gap-1">
                      <button type="button" data-quick-tx-time="${escapeHtml(s.start_time)}" title="Catat transaksi di jam ini" class="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition"><i data-lucide="wallet" class="w-4 h-4"></i></button>
                      <button type="button" data-ics-one="${s.id}" title="Ekspor ke Kalender HP (.ics)" class="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition"><i data-lucide="calendar-plus" class="w-4 h-4"></i></button>
                      <a href="${androidIntent}" title="Setel Alarm HP (khusus Android Chrome)" class="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 transition"><i data-lucide="alarm-clock" class="w-4 h-4"></i></a>
                      <button type="button" data-change-sched="${s.id}" title="Catat perubahan jadwal" class="px-2 py-1 rounded-lg text-[11px] font-bold text-amber-700 hover:bg-amber-50 transition inline-flex items-center gap-1"><i data-lucide="git-compare" class="w-3.5 h-3.5"></i><span class="hidden sm:inline">Perubahan</span></button>
                      <button type="button" data-move-sched="${s.id}" title="Pindahkan tanggal" class="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition"><i data-lucide="calendar-arrow-up" class="w-4 h-4"></i></button>
                      <button type="button" data-edit-sched="${s.id}" title="Edit jadwal" class="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition"><i data-lucide="pencil" class="w-4 h-4"></i></button>
                      <button type="button" data-del-sched="${s.id}" title="Hapus jadwal" class="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 transition"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        `;
      } else {
        const t = item.data;
        const isIn = t.type === 'pemasukan';
        return `
          <div class="timeline-item flex gap-3 sm:gap-4 items-start">
            <div class="hidden sm:flex flex-col items-end w-14 pt-3 shrink-0 tabular-nums">
              <span class="text-xs font-extrabold ${isIn ? 'text-emerald-700' : 'text-rose-700'}">${escapeHtml(t.tx_time)}</span>
              <span class="text-[10px] font-medium text-slate-400">Uang</span>
            </div>
            <div class="relative z-10 w-8 flex justify-center pt-3.5 shrink-0">
              <span class="w-3.5 h-3.5 rounded-full border-4 ${isIn ? 'bg-emerald-500 border-emerald-200' : 'bg-rose-500 border-rose-200'}"></span>
            </div>
            <div class="flex-1 min-w-0 rounded-2xl border p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3 ${isIn ? 'bg-emerald-50/70 border-emerald-200' : 'bg-rose-50/70 border-rose-200'}">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-9 h-9 rounded-xl ${isIn ? 'bg-emerald-600' : 'bg-rose-600'} text-white flex items-center justify-center shrink-0">
                  <i data-lucide="${isIn ? 'trending-up' : 'trending-down'}" class="w-4 h-4"></i>
                </div>
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="sm:hidden text-[11px] font-bold text-slate-600 tabular-nums">${escapeHtml(t.tx_time)}</span>
                    <span class="text-sm font-bold text-slate-900 truncate">${escapeHtml(t.title)}</span>
                  </div>
                  <div class="text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span class="px-2 py-0.5 rounded-full bg-white/80 font-semibold">${escapeHtml(t.category)}</span>
                    ${t.notes ? `<span>• ${escapeHtml(t.notes)}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-2 ml-auto">
                <div class="text-right">
                  <div class="text-[10px] font-bold uppercase ${isIn ? 'text-emerald-700' : 'text-rose-700'}">${isIn ? 'Pemasukan' : 'Pengeluaran'}</div>
                  <div class="text-sm sm:text-base font-extrabold tabular-nums ${isIn ? 'text-emerald-700' : 'text-rose-700'}">${isIn ? '+' : '-'}${formatRupiah(t.amount)}</div>
                </div>
                <button type="button" data-edit-tx="${t.id}" title="Edit transaksi" class="p-1.5 rounded-lg bg-white/70 hover:bg-white text-slate-600 transition"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                <button type="button" data-del-tx="${t.id}" title="Hapus transaksi" class="p-1.5 rounded-lg bg-white/70 hover:bg-white text-rose-600 transition"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
              </div>
            </div>
          </div>
        `;
      }
    }).join('');
  }

  // ==================== VIEW 3: KEUANGAN ====================
  function renderFinanceView() {
    const ym = state.finMonth || witaDateStr().slice(0, 7);
    $('fin-month-input').value = ym;
    const monthTx = state.transactions.filter((t) => (t.tx_date || '').startsWith(ym));

    const inc = monthTx.filter((t) => t.type === 'pemasukan').reduce((s, t) => s + Number(t.amount), 0);
    const exp = monthTx.filter((t) => t.type === 'pengeluaran').reduce((s, t) => s + Number(t.amount), 0);
    const net = inc - exp;

    $('fin-kpi-in').textContent = formatRupiah(inc);
    $('fin-kpi-out').textContent = formatRupiah(exp);
    const netEl = $('fin-kpi-net');
    netEl.textContent = formatRupiah(net);
    netEl.className = `text-2xl font-extrabold mt-1 tabular-nums ${net < 0 ? 'text-rose-600' : net > 0 ? 'text-emerald-600' : 'text-slate-900'}`;

    // Category filter dropdown options
    const catSelect = $('fin-filter-cat');
    const prevCat = catSelect.value;
    const cats = [...new Set(monthTx.map((t) => t.category).filter(Boolean))].sort();
    catSelect.innerHTML = `<option value="all">Semua Kategori</option>` + cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (cats.includes(prevCat)) catSelect.value = prevCat;

    // Expense breakdown chart
    const expMap = {};
    monthTx.filter((t) => t.type === 'pengeluaran').forEach((t) => {
      expMap[t.category] = (expMap[t.category] || 0) + Number(t.amount);
    });
    const labels = Object.keys(expMap);
    const values = Object.values(expMap);
    const canvas = $('fin-category-chart');
    const emptyEl = $('fin-chart-empty');
    if (state.charts.finCat) { state.charts.finCat.destroy(); state.charts.finCat = null; }
    if (labels.length === 0) {
      canvas.classList.add('hidden');
      emptyEl.classList.remove('hidden');
    } else {
      canvas.classList.remove('hidden');
      emptyEl.classList.add('hidden');
      const palette = ['#e11d48', '#2563eb', '#d97706', '#059669', '#7c3aed', '#0891b2', '#64748b', '#db2777'];
      state.charts.finCat = new Chart(canvas, {
        type: 'doughnut',
        data: {
          labels,
          datasets: [{ data: values, backgroundColor: labels.map((_, i) => palette[i % palette.length]), borderWidth: 0 }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '58%',
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
            tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${formatRupiah(ctx.parsed)}` } },
          },
        },
      });
    }

    // Filtered transaction list
    const fType = $('fin-filter-type').value;
    const fCat = catSelect.value;
    const filtered = monthTx
      .filter((t) => (fType === 'all' || t.type === fType) && (fCat === 'all' || t.category === fCat))
      .sort((a, b) => b.tx_date.localeCompare(a.tx_date) || b.tx_time.localeCompare(a.tx_time));

    const listEl = $('fin-tx-list');
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="text-center py-10 text-xs text-slate-400">Belum ada transaksi yang sesuai filter di ${escapeHtml(formatMonthIndo(ym))}.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((t) => {
      const isIn = t.type === 'pemasukan';
      return `
        <div class="flex items-center justify-between gap-3 p-3 rounded-2xl border ${isIn ? 'bg-emerald-50/40 border-emerald-100' : 'bg-rose-50/40 border-rose-100'}">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-xl ${isIn ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'} flex items-center justify-center shrink-0">
              <i data-lucide="${isIn ? 'arrow-down-left' : 'arrow-up-right'}" class="w-4 h-4"></i>
            </div>
            <div class="min-w-0">
              <div class="text-sm font-bold text-slate-900 truncate">${escapeHtml(t.title)}</div>
              <div class="text-[11px] text-slate-500">${escapeHtml(formatDateShortIndo(t.tx_date))} • ${escapeHtml(t.tx_time)} • ${escapeHtml(t.category)}</div>
              ${t.notes ? `<div class="text-[11px] text-slate-500 truncate">${escapeHtml(t.notes)}</div>` : ''}
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-sm font-extrabold tabular-nums ${isIn ? 'text-emerald-600' : 'text-rose-600'}">${isIn ? '+' : '-'}${formatRupiah(t.amount)}</span>
            <button type="button" data-edit-tx="${t.id}" class="p-1.5 rounded-lg text-slate-400 hover:bg-white hover:text-slate-700"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
            <button type="button" data-del-tx="${t.id}" class="p-1.5 rounded-lg text-rose-400 hover:bg-white hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>
      `;
    }).join('');
  }

  // ==================== VIEW 4: EVALUASI HARIAN ====================
  function renderEvaluationView() {
    const dateStr = state.evalDate || witaDateStr();
    $('eval-date-input').value = dateStr;
    const ev = state.evaluations.find((e) => e.eval_date === dateStr);

    $('eval-completed').value = ev ? ev.completed_summary || '' : '';
    $('eval-missed').value = ev ? ev.missed_summary || '' : '';
    $('eval-reasons').value = ev ? ev.missed_reasons || '' : '';
    $('eval-changes').value = ev ? ev.schedule_changes_note || '' : '';
    $('eval-good').value = ev ? ev.good_things || '' : '';
    $('eval-improve').value = ev ? ev.improvements || '' : '';
    $('eval-target').value = ev ? ev.tomorrow_target || '' : '';
    $('eval-notes').value = ev ? ev.free_notes || '' : '';
    $('eval-saved-status').textContent = ev
      ? `Terakhir disimpan: ${formatTimestampWita(ev.updated_at)}`
      : 'Belum ada evaluasi tersimpan untuk tanggal ini.';

    const stats = computeDayStats(dateStr);
    const changes = state.scheduleChanges.filter((c) => c.original_date === dateStr || c.new_date === dateStr);

    $('eval-day-summary').innerHTML = `
      <div class="grid grid-cols-2 gap-2">
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-slate-500">Produktivitas</div>
          <div class="text-lg font-extrabold text-blue-600 tabular-nums">${stats.pct}%</div>
        </div>
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
          <div class="text-slate-500">Selesai / Total</div>
          <div class="text-lg font-extrabold text-slate-900 tabular-nums">${stats.completed}/${stats.total}</div>
        </div>
      </div>
      <div class="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 flex justify-between">
        <span>Pemasukan</span><strong class="tabular-nums">${formatRupiah(stats.income)}</strong>
      </div>
      <div class="p-2.5 rounded-xl bg-rose-50 text-rose-800 flex justify-between">
        <span>Pengeluaran</span><strong class="tabular-nums">${formatRupiah(stats.expense)}</strong>
      </div>
      <div class="p-2.5 rounded-xl bg-amber-50 text-amber-800 flex justify-between">
        <span>Perubahan Jadwal</span><strong>${changes.length} catatan</strong>
      </div>
    `;

    const histEl = $('eval-history-list');
    const sorted = [...state.evaluations].sort((a, b) => b.eval_date.localeCompare(a.eval_date));
    if (sorted.length === 0) {
      histEl.innerHTML = `<div class="text-xs text-slate-400 text-center py-4">Belum ada riwayat evaluasi.</div>`;
    } else {
      histEl.innerHTML = sorted.map((e) => `
        <button type="button" data-pick-eval="${e.eval_date}" class="w-full text-left p-2.5 rounded-xl border ${e.eval_date === dateStr ? 'bg-blue-50 border-blue-200 text-blue-800' : 'bg-slate-50 border-slate-100 text-slate-700 hover:bg-slate-100'} transition">
          <div class="text-xs font-bold">${escapeHtml(formatDateIndo(e.eval_date, true))}</div>
          <div class="text-[11px] text-slate-500 truncate mt-0.5">${escapeHtml(e.tomorrow_target || e.good_things || 'Lihat catatan')}</div>
        </button>
      `).join('');
    }
  }

  async function autoFillEvaluation() {
    const dateStr = state.evalDate || witaDateStr();
    const stats = computeDayStats(dateStr);
    const done = stats.dayScheds.filter((s) => s.status === 'selesai');
    const notDone = stats.dayScheds.filter((s) => s.status !== 'selesai');
    const changes = state.scheduleChanges.filter((c) => c.original_date === dateStr || c.new_date === dateStr);

    const hasExisting = ['eval-completed', 'eval-missed', 'eval-reasons', 'eval-changes'].some((id) => $(id).value.trim());
    if (hasExisting) {
      const ok = await askConfirm('Isi Ringkasan Otomatis', 'Kolom 1–4 sudah terisi. Ganti isinya dengan ringkasan data jadwal tanggal ini?', 'Ganti');
      if (!ok) return;
    }

    $('eval-completed').value = done.length ? done.map((s) => `- ${s.start_time} ${s.title}`).join('\n') : 'Belum ada kegiatan yang ditandai selesai.';
    $('eval-missed').value = notDone.length ? notDone.map((s) => `- ${s.start_time} ${s.title} (${statusLabel(s.status)})`).join('\n') : 'Semua jadwal terlaksana!';
    const reasons = notDone.filter((s) => s.failure_reason).map((s) => `- ${s.title}: ${s.failure_reason}`);
    $('eval-reasons').value = reasons.length ? reasons.join('\n') : '';
    $('eval-changes').value = changes.length
      ? changes.map((c) => `- ${c.original_start_time} ${c.original_title} → ${c.new_start_time} ${c.new_title} (${c.reason})`).join('\n')
      : 'Tidak ada perubahan jadwal.';
    showToast('Ringkasan otomatis berhasil ditarik!');
  }

  // ==================== VIEW 5: RIWAYAT & PENCARIAN ====================
  function renderHistoryView() {
    const qRaw = ($('hist-search').value || '').trim().toLowerCase();
    const qDigits = qRaw.replace(/[^0-9]/g, '');
    const today = witaDateStr();
    const range = state.histRange;

    document.querySelectorAll('.hist-range-btn').forEach((btn) => {
      const active = btn.dataset.histRange === range;
      btn.className = active
        ? 'hist-range-btn px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold'
        : 'hist-range-btn px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200';
    });
    $('hist-custom-dates').classList.toggle('hidden', range !== 'custom');

    let fromDate = '';
    let toDate = '';
    if (range === 'today') { fromDate = today; toDate = today; }
    else if (range === 'yesterday') { fromDate = addDays(today, -1); toDate = fromDate; }
    else if (range === 'week') { fromDate = getMondayOfWeek(today); toDate = addDays(fromDate, 6); }
    else if (range === 'month') {
      const ym = today.slice(0, 7);
      const md = getMonthDates(ym);
      fromDate = md[0]; toDate = md[md.length - 1];
    } else if (range === 'custom') {
      fromDate = $('hist-date-from').value || '';
      toDate = $('hist-date-to').value || '';
    }

    const inRange = (d) => (!fromDate || d >= fromDate) && (!toDate || d <= toDate);
    const matchText = (blob, numericVal = null) => {
      if (!qRaw) return true;
      if (blob.toLowerCase().includes(qRaw)) return true;
      if (numericVal !== null && qDigits && qDigits.length >= 2 && String(numericVal).includes(qDigits)) return true;
      return false;
    };

    const typeFilter = $('hist-type-filter').value;
    const statusFilter = $('hist-status-filter').value;
    const results = [];

    if (typeFilter === 'all' || typeFilter === 'schedule') {
      state.schedules.forEach((s) => {
        if (!inRange(s.schedule_date)) return;
        if (statusFilter === 'changed' && !s.has_changes) return;
        if (statusFilter !== 'all' && statusFilter !== 'changed' && s.status !== statusFilter) return;
        const blob = `${s.schedule_date} ${s.start_time} ${s.end_time} ${s.title} ${s.category} ${s.location} ${s.notes} ${s.failure_reason} ${statusLabel(s.status)} ${s.has_changes ? 'berubah' : ''} ${s.priority}`;
        if (!matchText(blob)) return;
        results.push({ sortKey: `${s.schedule_date} ${s.start_time}`, kind: 'schedule', data: s });
      });
    }

    if ((typeFilter === 'all' || typeFilter === 'transaction') && statusFilter === 'all') {
      state.transactions.forEach((t) => {
        if (!inRange(t.tx_date)) return;
        const blob = `${t.tx_date} ${t.tx_time} ${t.title} ${t.type} ${t.category} ${t.notes} ${formatRupiah(t.amount)} ${t.amount}`;
        if (!matchText(blob, Math.round(t.amount))) return;
        results.push({ sortKey: `${t.tx_date} ${t.tx_time}`, kind: 'transaction', data: t });
      });
    }

    if ((typeFilter === 'all' || typeFilter === 'change') && statusFilter === 'all') {
      state.scheduleChanges.forEach((c) => {
        const refDate = c.new_date || c.original_date;
        if (!inRange(refDate) && !inRange(c.original_date)) return;
        const blob = `${c.original_date} ${c.new_date} ${c.original_title} ${c.new_title} ${c.reason} ${c.extra_note} ${c.original_category} ${c.new_category} berubah perubahan`;
        if (!matchText(blob)) return;
        results.push({ sortKey: `${refDate} ${c.new_start_time}`, kind: 'change', data: c });
      });
    }

    if ((typeFilter === 'all' || typeFilter === 'evaluation') && statusFilter === 'all') {
      state.evaluations.forEach((e) => {
        if (!inRange(e.eval_date)) return;
        const blob = `${e.eval_date} evaluasi ${e.completed_summary} ${e.missed_summary} ${e.missed_reasons} ${e.schedule_changes_note} ${e.good_things} ${e.improvements} ${e.tomorrow_target} ${e.free_notes}`;
        if (!matchText(blob)) return;
        results.push({ sortKey: `${e.eval_date} 23:59`, kind: 'evaluation', data: e });
      });
    }

    results.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
    $('hist-count-badge').textContent = `${results.length} hasil`;

    const container = $('hist-results');
    if (results.length === 0) {
      container.innerHTML = `<div class="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-400">Tidak ada riwayat yang cocok dengan pencarian atau filter.</div>`;
      return;
    }

    container.innerHTML = results.map((r) => {
      if (r.kind === 'schedule') {
        const s = r.data;
        return `
          <div class="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 hover:border-blue-200 transition">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                <span class="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700">Jadwal</span>
                <span class="text-slate-500 tabular-nums">${escapeHtml(formatDateShortIndo(s.schedule_date))} • ${escapeHtml(s.start_time)}–${escapeHtml(s.end_time)}</span>
                <span class="px-2 py-0.5 rounded-full ${s.status === 'selesai' ? 'bg-emerald-100 text-emerald-700' : s.status === 'tidak_terlaksana' ? 'bg-rose-100 text-rose-700' : s.status === 'berjalan' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}">${statusLabel(s.status)}</span>
                ${s.has_changes ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Berubah</span>' : ''}
              </div>
              <div class="text-sm font-bold text-slate-900 mt-1">${escapeHtml(s.title)}</div>
              <div class="text-xs text-slate-500 mt-0.5">${escapeHtml(s.category)}${s.location ? ` • ${escapeHtml(s.location)}` : ''}${s.failure_reason ? ` • Alasan: ${escapeHtml(s.failure_reason)}` : ''}</div>
            </div>
            <button type="button" data-jump-date="${s.schedule_date}" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-xs font-bold text-slate-700 transition">Buka Tanggal</button>
          </div>
        `;
      }
      if (r.kind === 'transaction') {
        const t = r.data;
        const isIn = t.type === 'pemasukan';
        return `
          <div class="bg-white rounded-2xl border ${isIn ? 'border-emerald-200' : 'border-rose-200'} p-4 flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                <span class="px-2 py-0.5 rounded-md ${isIn ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${isIn ? 'Pemasukan' : 'Pengeluaran'}</span>
                <span class="text-slate-500 tabular-nums">${escapeHtml(formatDateShortIndo(t.tx_date))} • ${escapeHtml(t.tx_time)}</span>
              </div>
              <div class="text-sm font-bold text-slate-900 mt-1">${escapeHtml(t.title)}</div>
              <div class="text-xs text-slate-500 mt-0.5">${escapeHtml(t.category)}${t.notes ? ` • ${escapeHtml(t.notes)}` : ''}</div>
            </div>
            <div class="text-right">
              <div class="text-sm font-extrabold tabular-nums ${isIn ? 'text-emerald-600' : 'text-rose-600'}">${isIn ? '+' : '-'}${formatRupiah(t.amount)}</div>
              <button type="button" data-jump-date="${t.tx_date}" class="text-[11px] font-semibold text-blue-600 hover:underline mt-0.5">Lihat Hari</button>
            </div>
          </div>
        `;
      }
      if (r.kind === 'change') {
        const c = r.data;
        return `
          <div class="bg-amber-50/60 rounded-2xl border border-amber-200 p-4 space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
              <span class="px-2 py-0.5 rounded-md bg-amber-200 text-amber-900">Perubahan Jadwal</span>
              <span class="text-slate-500">Dicatat: ${escapeHtml(formatTimestampWita(c.changed_at))}</span>
            </div>
            <div class="text-xs text-slate-700"><span class="line-through text-slate-500">${escapeHtml(c.original_date)} ${escapeHtml(c.original_start_time)}–${escapeHtml(c.original_end_time)} ${escapeHtml(c.original_title)}</span> → <strong class="text-slate-900">${escapeHtml(c.new_date)} ${escapeHtml(c.new_start_time)}–${escapeHtml(c.new_end_time)} ${escapeHtml(c.new_title)}</strong></div>
            <div class="text-xs text-amber-900"><strong>Alasan:</strong> ${escapeHtml(c.reason)}${c.extra_note ? ` • <em>${escapeHtml(c.extra_note)}</em>` : ''}</div>
          </div>
        `;
      }
      const e = r.data;
      return `
        <div class="bg-white rounded-2xl border border-indigo-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 text-[11px] font-bold">
              <span class="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700">Evaluasi Harian</span>
              <span class="text-slate-500">${escapeHtml(formatDateIndo(e.eval_date, true))}</span>
            </div>
            <div class="text-xs text-slate-700 mt-1 line-clamp-2"><strong>Target besok:</strong> ${escapeHtml(e.tomorrow_target || '-')} | <strong>Hal baik:</strong> ${escapeHtml(e.good_things || '-')}</div>
          </div>
          <button type="button" data-pick-eval-jump="${e.eval_date}" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-xs font-bold text-indigo-700 transition">Buka Evaluasi</button>
        </div>
      `;
    }).join('');
  }

  // ==================== VIEW 6: LAPORAN ====================
  function renderReportView() {
    const anchor = state.repAnchorDate || witaDateStr();
    let dates = [];
    let periodLabel = '';
    if (state.repMode === 'weekly') {
      const monday = getMondayOfWeek(anchor);
      dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
      periodLabel = `${formatDateShortIndo(dates[0])} – ${formatDateShortIndo(dates[6])}`;
    } else {
      const ym = anchor.slice(0, 7);
      dates = getMonthDates(ym);
      periodLabel = formatMonthIndo(ym);
    }

    $('rep-period-label').textContent = periodLabel;
    document.querySelectorAll('.rep-mode-btn').forEach((btn) => {
      const active = btn.dataset.repMode === state.repMode;
      btn.className = active
        ? 'rep-mode-btn px-4 py-1.5 rounded-lg bg-white shadow-sm text-blue-700 text-xs font-bold'
        : 'rep-mode-btn px-4 py-1.5 rounded-lg text-slate-600 text-xs font-semibold';
    });

    const daily = dates.map((d) => ({ date: d, ...computeDayStats(d) }));
    const planned = daily.reduce((s, x) => s + x.total, 0);
    const done = daily.reduce((s, x) => s + x.completed, 0);
    const changed = daily.reduce((s, x) => s + x.changed, 0);
    const missed = daily.reduce((s, x) => s + x.missed, 0);
    const totalIn = daily.reduce((s, x) => s + x.income, 0);
    const totalOut = daily.reduce((s, x) => s + x.expense, 0);
    const pct = planned > 0 ? Math.round((done / planned) * 100) : 0;

    $('rep-kpi-planned').textContent = planned;
    $('rep-kpi-done').textContent = done;
    $('rep-kpi-pct').textContent = `${pct}%`;
    $('rep-kpi-ch-miss').textContent = `${changed} / ${missed}`;
    $('rep-kpi-in').textContent = formatRupiah(totalIn);
    $('rep-kpi-out').textContent = formatRupiah(totalOut);
    const netEl = $('rep-kpi-net');
    netEl.textContent = formatRupiah(totalIn - totalOut);
    netEl.className = `text-2xl font-extrabold mt-1 tabular-nums ${totalIn - totalOut < 0 ? 'text-rose-600' : 'text-emerald-600'}`;

    const labels = daily.map((x) => (state.repMode === 'weekly' ? formatDateShortIndo(x.date) : x.date.slice(8)));

    // Chart 1: Productivity
    if (state.charts.repProd) state.charts.repProd.destroy();
    const pCanvas = $('rep-prod-chart');
    if (pCanvas && window.Chart) {
      state.charts.repProd = new Chart(pCanvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: 'Produktivitas (%)',
            data: daily.map((x) => x.pct),
            backgroundColor: daily.map((x) => (x.total === 0 ? '#e2e8f0' : x.pct >= 80 ? '#059669' : x.pct >= 50 ? '#2563eb' : '#d97706')),
            borderRadius: 6,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (v) => v + '%' } } },
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (ctx) => { const d = daily[ctx.dataIndex]; return `${ctx.parsed.y}% (${d.completed}/${d.total} jadwal)`; } } },
          },
        },
      });
    }

    // Chart 2: Finance In vs Out
    if (state.charts.repFin) state.charts.repFin.destroy();
    const fCanvas = $('rep-fin-chart');
    if (fCanvas && window.Chart) {
      state.charts.repFin = new Chart(fCanvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'Pemasukan', data: daily.map((x) => x.income), backgroundColor: '#059669', borderRadius: 5 },
            { label: 'Pengeluaran', data: daily.map((x) => x.expense), backgroundColor: '#e11d48', borderRadius: 5 },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true, ticks: { callback: (v) => 'Rp' + Number(v).toLocaleString('id-ID') } } },
          plugins: {
            tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${formatRupiah(ctx.parsed.y)}` } },
          },
        },
      });
    }

    // Daily table
    $('rep-daily-table').innerHTML = daily.map((x) => `
      <tr class="hover:bg-slate-50 cursor-pointer" data-jump-date="${x.date}">
        <td class="py-2.5 pr-3 font-semibold text-slate-800 whitespace-nowrap">${escapeHtml(formatDateIndo(x.date, true))}</td>
        <td class="py-2.5 px-2 text-center tabular-nums">${x.total}</td>
        <td class="py-2.5 px-2 text-center tabular-nums text-emerald-700 font-bold">${x.completed}</td>
        <td class="py-2.5 px-2 text-center tabular-nums text-amber-700">${x.changed}</td>
        <td class="py-2.5 px-2 text-center tabular-nums text-rose-700">${x.missed}</td>
        <td class="py-2.5 px-2 text-center tabular-nums font-bold ${x.total === 0 ? 'text-slate-400' : x.pct >= 75 ? 'text-emerald-600' : 'text-blue-600'}">${x.total === 0 ? '-' : x.pct + '%'}</td>
        <td class="py-2.5 px-2 text-right tabular-nums text-emerald-600 font-semibold">${formatRupiah(x.income)}</td>
        <td class="py-2.5 pl-2 text-right tabular-nums text-rose-600 font-semibold">${formatRupiah(x.expense)}</td>
      </tr>
    `).join('');
  }

  // ==================== MODAL OPENERS ====================
  function openScheduleModal(sched = null, defaultDate = null) {
    $('schedule-form').reset();
    if (sched) {
      $('sched-modal-title').textContent = 'Edit Jadwal Kegiatan';
      $('sf-id').value = sched.id;
      $('sf-title').value = sched.title;
      $('sf-date').value = sched.schedule_date;
      $('sf-start').value = sched.start_time;
      $('sf-end').value = sched.end_time;
      $('sf-category').value = sched.category || 'Pribadi';
      $('sf-priority').value = sched.priority || 'sedang';
      $('sf-location').value = sched.location || '';
      $('sf-notes').value = sched.notes || '';
    } else {
      $('sched-modal-title').textContent = 'Tambah Jadwal Kegiatan';
      $('sf-id').value = '';
      $('sf-date').value = defaultDate || state.selectedDate || witaDateStr();
      const nowH = witaHour();
      const st = `${String(Math.min(nowH, 22)).padStart(2, '0')}:00`;
      const et = `${String(Math.min(nowH + 1, 23)).padStart(2, '0')}:00`;
      $('sf-start').value = st;
      $('sf-end').value = et <= st ? '23:59' : et;
      $('sf-category').value = 'Pribadi';
      $('sf-priority').value = 'sedang';
    }
    openModal('schedule-modal');
  }

  function openChangeModal(sched) {
    $('change-form').reset();
    $('cf-id').value = sched.id;
    $('chg-orig-preview').textContent = `${sched.start_time}–${sched.end_time}: ${sched.title}`;
    $('chg-orig-meta').textContent = `${formatDateIndo(sched.schedule_date, true)} • ${sched.category}${sched.location ? ' • ' + sched.location : ''}`;
    $('cf-title').value = sched.title;
    $('cf-date').value = sched.schedule_date;
    $('cf-start').value = sched.start_time;
    $('cf-end').value = sched.end_time;
    $('cf-category').value = sched.category || 'Pribadi';
    $('cf-location').value = sched.location || '';
    $('cf-reason').value = '';
    $('cf-extra').value = '';
    openModal('change-modal');
  }

  function openChangeHistoryModal(schedId) {
    const list = state.scheduleChanges.filter((c) => Number(c.schedule_id) === Number(schedId));
    const body = $('change-history-body');
    if (list.length === 0) {
      body.innerHTML = `<div class="text-xs text-slate-400 text-center py-6">Belum ada histori perubahan untuk jadwal ini.</div>`;
    } else {
      body.innerHTML = list.map((c, idx) => `
        <div class="p-4 rounded-2xl border border-amber-200 bg-amber-50/40 space-y-2 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 font-bold">Perubahan #${list.length - idx}</span>
            <span class="text-slate-500">${escapeHtml(formatTimestampWita(c.changed_at))}</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div class="p-2.5 rounded-xl bg-white border border-slate-200">
              <div class="text-[10px] font-bold uppercase text-slate-400">Rencana Awal</div>
              <div class="font-bold text-slate-700 mt-0.5">${escapeHtml(c.original_title)}</div>
              <div class="text-slate-500 tabular-nums">${escapeHtml(c.original_date)} • ${escapeHtml(c.original_start_time)}–${escapeHtml(c.original_end_time)}</div>
            </div>
            <div class="p-2.5 rounded-xl bg-white border border-emerald-200">
              <div class="text-[10px] font-bold uppercase text-emerald-600">Jadwal Baru</div>
              <div class="font-bold text-slate-900 mt-0.5">${escapeHtml(c.new_title)}</div>
              <div class="text-slate-600 tabular-nums">${escapeHtml(c.new_date)} • ${escapeHtml(c.new_start_time)}–${escapeHtml(c.new_end_time)}</div>
            </div>
          </div>
          <div><strong class="text-slate-800">Alasan:</strong> ${escapeHtml(c.reason)}</div>
          ${c.extra_note ? `<div><strong class="text-slate-800">Catatan:</strong> ${escapeHtml(c.extra_note)}</div>` : ''}
        </div>
      `).join('');
    }
    openModal('change-history-modal');
  }

  function openMoveDateModal(sched) {
    $('mv-id').value = sched.id;
    $('mv-preview').textContent = `${sched.title} (${sched.schedule_date} • ${sched.start_time}–${sched.end_time})`;
    $('mv-date').value = addDays(sched.schedule_date, 1);
    $('mv-log-change').checked = true;
    $('mv-reason-wrap').classList.remove('hidden');
    $('mv-reason').value = 'Dipindahkan ke tanggal lain';
    openModal('move-date-modal');
  }

  function openMissedReasonModal(sched) {
    $('mr-id').value = sched.id;
    $('mr-preview').textContent = `${sched.title} (${sched.start_time}–${sched.end_time})`;
    $('mr-reason').value = sched.failure_reason || '';
    openModal('missed-reason-modal');
  }

  function setTxModalType(type) {
    $('tf-type').value = type;
    document.querySelectorAll('.tf-type-btn').forEach((btn) => {
      const t = btn.dataset.tfType;
      if (t === type) {
        btn.className = `tf-type-btn py-2 rounded-lg text-xs font-bold shadow-sm ${t === 'pemasukan' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`;
      } else {
        btn.className = 'tf-type-btn py-2 rounded-lg text-xs font-semibold text-slate-600';
      }
    });
  }

  function openTxModal(tx = null, defaults = {}) {
    $('tx-form').reset();
    if (tx) {
      $('tx-modal-title').textContent = 'Edit Transaksi Keuangan';
      $('tf-id').value = tx.id;
      setTxModalType(tx.type);
      $('tf-title').value = tx.title;
      $('tf-amount').value = Number(tx.amount);
      $('tf-date').value = tx.tx_date;
      $('tf-time').value = tx.tx_time;
      $('tf-category').value = tx.category || 'Lainnya';
      $('tf-notes').value = tx.notes || '';
    } else {
      $('tx-modal-title').textContent = 'Catat Transaksi Keuangan';
      $('tf-id').value = '';
      setTxModalType(defaults.type || 'pengeluaran');
      $('tf-date').value = defaults.date || state.selectedDate || witaDateStr();
      $('tf-time').value = defaults.time || witaTimeStr(new Date(), false);
      $('tf-category').value = defaults.type === 'pemasukan' ? 'Uang Saku / Orang Tua' : 'Makan & Minum';
    }
    openModal('tx-modal');
  }

  // ==================== EXAMPLE TEMPLATE ====================
  async function loadExampleSchedules(targetDate) {
    const ok = await askConfirm(
      'Muat Contoh Jadwal',
      `Tambahkan 6 contoh jadwal harian ke tanggal ${formatDateIndo(targetDate, true)}?`,
      'Tambahkan'
    );
    if (!ok) return;
    const samples = [
      { title: 'Bangun tidur dan ibadah', start_time: '05:00', end_time: '06:00', category: 'Ibadah', priority: 'tinggi', location: 'Rumah', notes: 'Awali hari dengan tenang dan syukur.' },
      { title: 'Olahraga pagi', start_time: '06:00', end_time: '07:00', category: 'Kesehatan & Olahraga', priority: 'sedang', location: 'Sekitar rumah', notes: 'Jogging atau peregangan 30-45 menit.' },
      { title: 'Mengerjakan tugas kuliah', start_time: '08:00', end_time: '10:00', category: 'Kuliah & Belajar', priority: 'tinggi', location: 'Meja belajar', notes: 'Fokus menyelesaikan prioritas utama.' },
      { title: 'Mencari referensi proposal', start_time: '10:00', end_time: '12:00', category: 'Tugas & Proposal', priority: 'tinggi', location: 'Laptop', notes: 'Kumpulkan minimal 3 jurnal pendukung.' },
      { title: 'Kegiatan pribadi', start_time: '13:00', end_time: '15:00', category: 'Pribadi', priority: 'rendah', location: 'Rumah', notes: 'Istirahat, makan siang, dan aktivitas santai.' },
      { title: 'Belajar dan evaluasi harian', start_time: '19:00', end_time: '21:00', category: 'Kuliah & Belajar', priority: 'sedang', location: 'Rumah', notes: 'Isi evaluasi harian dan rencanakan jadwal besok.' },
    ];
    for (const s of samples) {
      await createSchedule({ ...s, schedule_date: targetDate });
    }
    state.selectedDate = targetDate;
    showToast('6 contoh jadwal berhasil ditambahkan!');
    renderAllDependent();
  }

  // ==================== ALARM, ANDROID INTENT & .ICS EXPORT ====================
  function buildAndroidAlarmIntent(sched) {
    const [h, m] = (sched.start_time || '07:00').split(':').map(Number);
    const msg = encodeURIComponent(sched.title || 'Jadwal My Daily Life');
    return `intent:#Intent;action=android.intent.action.SET_ALARM;i.android.intent.extra.alarm.HOUR=${h};i.android.intent.extra.alarm.MINUTES=${m};S.android.intent.extra.alarm.MESSAGE=${msg};B.android.intent.extra.alarm.SKIP_UI=false;end`;
  }

  function icsEscape(text) {
    return String(text || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function exportSchedulesToIcs(schedulesList, filename = 'my-daily-life.ics') {
    if (!schedulesList || schedulesList.length === 0) {
      showToast('Tidak ada jadwal untuk diekspor ke .ics', 'warning');
      return;
    }
    const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//My Daily Life//Planner WITA//ID',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VTIMEZONE',
      'TZID:Asia/Makassar',
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0800',
      'TZOFFSETTO:+0800',
      'TZNAME:WITA',
      'END:STANDARD',
      'END:VTIMEZONE',
    ];
    schedulesList.forEach((s) => {
      const d = (s.schedule_date || '').replace(/-/g, '');
      const st = (s.start_time || '07:00').replace(':', '') + '00';
      const et = (s.end_time || '08:00').replace(':', '') + '00';
      lines.push(
        'BEGIN:VEVENT',
        `UID:mdl-${s.id}-${d}-${st}@mydailylife.local`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Asia/Makassar:${d}T${st}`,
        `DTEND;TZID=Asia/Makassar:${d}T${et}`,
        `SUMMARY:${icsEscape(s.title)}`,
        `DESCRIPTION:${icsEscape(`${s.category || 'Pribadi'} | Prioritas: ${s.priority || 'sedang'}${s.notes ? '\n' + s.notes : ''}`)}`,
        ...(s.location ? [`LOCATION:${icsEscape(s.location)}`] : []),
        'BEGIN:VALARM',
        'TRIGGER:-PT10M',
        'ACTION:DISPLAY',
        `DESCRIPTION:Pengingat 10 menit lagi: ${icsEscape(s.title)}`,
        'END:VALARM',
        'BEGIN:VALARM',
        'TRIGGER:PT0M',
        'ACTION:DISPLAY',
        `DESCRIPTION:Waktunya mulai: ${icsEscape(s.title)}`,
        'END:VALARM',
        'END:VEVENT'
      );
    });
    lines.push('END:VCALENDAR');
    downloadBlob(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }), filename);
    showToast(`File kalender ${filename} diunduh. Buka di HP untuk menyetel pengingat!`);
  }

  function playAlarmChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.16 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.16 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.16);
        osc.stop(ctx.currentTime + i * 0.16 + 0.36);
      });
    } catch {}
  }

  function updateAlarmUI() {
    const btn = $('toggle-alarm-btn');
    const sbDot = $('sidebar-alarm-dot');
    const mbDot = $('mobile-alarm-dot');
    if (btn) {
      btn.textContent = state.alarmEnabled ? 'Aktif' : 'Nonaktif';
      btn.className = state.alarmEnabled
        ? 'px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold transition shrink-0'
        : 'px-3.5 py-2 rounded-xl bg-slate-200 text-slate-700 text-xs font-bold transition shrink-0';
    }
    if (sbDot) sbDot.className = `w-2 h-2 rounded-full ${state.alarmEnabled ? 'bg-emerald-500' : 'bg-slate-300'}`;
    if (mbDot) mbDot.classList.toggle('hidden', !state.alarmEnabled);
  }

  function checkScheduledAlarms() {
    if (!state.alarmEnabled || !state.user) return;
    const today = witaDateStr();
    const nowTime = witaTimeStr(new Date(), false);
    let fired = {};
    try { fired = JSON.parse(localStorage.getItem(ALARM_FIRED_KEY) || '{}'); } catch {}

    state.schedules.forEach((s) => {
      if (s.schedule_date !== today || s.status === 'selesai' || s.status === 'tidak_terlaksana') return;
      const key = `${s.id}_${today}_${s.start_time}`;
      if (s.start_time === nowTime && !fired[key]) {
        fired[key] = true;
        localStorage.setItem(ALARM_FIRED_KEY, JSON.stringify(fired));
        triggerAlarmBanner(s);
      }
    });
  }

  function triggerAlarmBanner(sched) {
    state.activeAlarmScheduleId = sched.id;
    $('alarm-banner-title').textContent = sched.title;
    $('alarm-banner-time').textContent = `${sched.start_time} – ${sched.end_time} WITA • ${sched.category}`;
    $('alarm-banner').classList.remove('hidden');
    playAlarmChime();
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('My Daily Life — Pengingat Jadwal', {
          body: `${sched.start_time} WITA: ${sched.title}`,
          icon: '/icon.svg',
        });
      } catch {}
    }
    refreshIcons();
  }

  function startAlarmEngine() {
    state.alarmEnabled = localStorage.getItem(ALARM_ENABLED_KEY) === 'true';
    updateAlarmUI();
    stopAlarmEngine();
    state.alarmInterval = setInterval(checkScheduledAlarms, 15000);
  }

  function stopAlarmEngine() {
    if (state.alarmInterval) {
      clearInterval(state.alarmInterval);
      state.alarmInterval = null;
    }
  }

  // ==================== EXPORT & BACKUP ====================
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 100);
  }

  function csvCell(val) {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function exportCsvSchedules() {
    const headers = ['Tanggal', 'Mulai', 'Selesai', 'Kegiatan', 'Kategori', 'Prioritas', 'Lokasi', 'Status', 'Waktu Selesai (WITA)', 'Berubah', 'Jml Perubahan', 'Alasan Tdk Terlaksana', 'Catatan'];
    const rows = state.schedules.map((s) => [
      s.schedule_date, s.start_time, s.end_time, s.title, s.category, s.priority, s.location,
      statusLabel(s.status), s.completed_at ? formatTimestampWita(s.completed_at) : '',
      s.has_changes ? 'Ya' : 'Tidak', s.change_count || 0, s.failure_reason || '', s.notes || '',
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `my-daily-life-jadwal-${witaDateStr()}.csv`);
    showToast('CSV Jadwal berhasil diunduh!');
  }

  function exportCsvTransactions() {
    const headers = ['Tanggal', 'Jam', 'Jenis', 'Nama Transaksi', 'Nominal (Rp)', 'Kategori', 'Catatan'];
    const rows = state.transactions.map((t) => [
      t.tx_date, t.tx_time, t.type, t.title, t.amount, t.category, t.notes || '',
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map((v, i) => i === 4 ? String(v) : csvCell(v)).join(',')).join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `my-daily-life-keuangan-${witaDateStr()}.csv`);
    showToast('CSV Keuangan berhasil diunduh!');
  }

  function exportExcelWorkbook() {
    if (!window.XLSX) {
      showToast('Library Excel belum termuat (cek koneksi internet). Gunakan CSV sebagai alternatif.', 'error');
      return;
    }
    const wb = XLSX.utils.book_new();
    const totalSched = state.schedules.length;
    const totalDone = state.schedules.filter((s) => s.status === 'selesai').length;
    const totalIn = state.transactions.filter((t) => t.type === 'pemasukan').reduce((s, t) => s + Number(t.amount), 0);
    const totalOut = state.transactions.filter((t) => t.type === 'pengeluaran').reduce((s, t) => s + Number(t.amount), 0);

    const summary = [
      ['Laporan My Daily Life', ''],
      ['Akun', state.user ? `${state.user.name} (${state.user.email})` : '-'],
      ['Tanggal Ekspor (WITA)', `${formatDateIndo(witaDateStr(), true)} ${witaTimeStr(new Date(), false)} WITA`],
      ['Total Jadwal Tercatat', totalSched],
      ['Jadwal Selesai', totalDone],
      ['Produktivitas Keseluruhan (%)', totalSched > 0 ? Math.round((totalDone / totalSched) * 100) : 0],
      ['Total Catatan Perubahan Jadwal', state.scheduleChanges.length],
      ['Total Pemasukan (Rp)', totalIn],
      ['Total Pengeluaran (Rp)', totalOut],
      ['Saldo Bersih (Rp)', totalIn - totalOut],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'Ringkasan');

    const schedRows = state.schedules.map((s) => ({
      Tanggal: s.schedule_date,
      Mulai: s.start_time,
      Selesai: s.end_time,
      Kegiatan: s.title,
      Kategori: s.category,
      Prioritas: s.priority,
      Lokasi: s.location || '',
      Status: statusLabel(s.status),
      Waktu_Selesai_WITA: s.completed_at ? formatTimestampWita(s.completed_at) : '',
      Berubah: s.has_changes ? 'Ya' : 'Tidak',
      Alasan_Tdk_Terlaksana: s.failure_reason || '',
      Catatan: s.notes || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(schedRows.length ? schedRows : [{ Info: 'Belum ada jadwal' }]), 'Jadwal');

    const chgRows = state.scheduleChanges.map((c) => ({
      Waktu_Perubahan_WITA: formatTimestampWita(c.changed_at),
      Tgl_Awal: c.original_date,
      Jam_Awal: `${c.original_start_time}-${c.original_end_time}`,
      Kegiatan_Awal: c.original_title,
      Tgl_Baru: c.new_date,
      Jam_Baru: `${c.new_start_time}-${c.new_end_time}`,
      Kegiatan_Baru: c.new_title,
      Alasan: c.reason,
      Catatan_Tambahan: c.extra_note || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(chgRows.length ? chgRows : [{ Info: 'Belum ada perubahan' }]), 'Perubahan Jadwal');

    const txRows = state.transactions.map((t) => ({
      Tanggal: t.tx_date,
      Jam: t.tx_time,
      Jenis: t.type,
      Nama_Transaksi: t.title,
      Nominal_Rp: Number(t.amount),
      Kategori: t.category,
      Catatan: t.notes || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows.length ? txRows : [{ Info: 'Belum ada transaksi' }]), 'Keuangan');

    const evRows = state.evaluations.map((e) => ({
      Tanggal: e.eval_date,
      Selesai_Hari_Ini: e.completed_summary || '',
      Tidak_Terlaksana: e.missed_summary || '',
      Alasan_Tidak_Terlaksana: e.missed_reasons || '',
      Perubahan_Jadwal: e.schedule_changes_note || '',
      Hal_Baik: e.good_things || '',
      Perbaikan_Besok: e.improvements || '',
      Target_Besok: e.tomorrow_target || '',
      Catatan_Bebas: e.free_notes || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(evRows.length ? evRows : [{ Info: 'Belum ada evaluasi' }]), 'Evaluasi');

    XLSX.writeFile(wb, `My-Daily-Life-Backup-${witaDateStr()}.xlsx`);
    showToast('File Excel multi-sheet berhasil diunduh!');
  }

  function exportJsonBackup() {
    const payload = {
      app: 'My Daily Life',
      version: 1,
      exportedAt: new Date().toISOString(),
      timezone: TZ,
      user: state.user ? { name: state.user.name, email: state.user.email } : null,
      schedules: state.schedules,
      scheduleChanges: state.scheduleChanges,
      transactions: state.transactions,
      evaluations: state.evaluations,
    };
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      `my-daily-life-backup-${witaDateStr()}.json`
    );
    showToast('Backup JSON berhasil diunduh!');
  }

  async function importJsonBackup(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const replaceExisting = $('import-replace-check').checked;
      if (!Array.isArray(parsed.schedules) && !Array.isArray(parsed.transactions)) {
        throw new Error('Format file JSON backup tidak dikenali.');
      }
      if (replaceExisting) {
        const ok = await askConfirm(
          'Ganti Seluruh Data?',
          'Opsi "Ganti seluruh data" aktif. Data saat ini akan diganti dengan isi file backup. Lanjutkan?',
          'Ya, Ganti Data'
        );
        if (!ok) return;
      }

      if (state.mode === 'cloud') {
        const res = await apiFetch('/api/import', {
          method: 'POST',
          body: JSON.stringify({
            schedules: parsed.schedules || [],
            scheduleChanges: parsed.scheduleChanges || [],
            transactions: parsed.transactions || [],
            evaluations: parsed.evaluations || [],
            replaceExisting,
          }),
        });
        await loadUserData();
        showToast(`Restore berhasil: ${res.imported.schedules} jadwal, ${res.imported.transactions} transaksi!`);
      } else {
        if (replaceExisting) {
          state.schedules = [];
          state.scheduleChanges = [];
          state.transactions = [];
          state.evaluations = [];
        }
        const idMap = new Map();
        (parsed.schedules || []).forEach((s) => {
          const newId = allocLocalId();
          if (s.id !== undefined) idMap.set(String(s.id), newId);
          state.schedules.push({ ...s, id: newId });
        });
        (parsed.scheduleChanges || []).forEach((c) => {
          const mapped = c.schedule_id !== undefined ? idMap.get(String(c.schedule_id)) || null : null;
          state.scheduleChanges.push({ ...c, id: allocLocalId(), schedule_id: mapped });
        });
        (parsed.transactions || []).forEach((t) => {
          state.transactions.push({ ...t, id: allocLocalId(), amount: Number(t.amount) });
        });
        (parsed.evaluations || []).forEach((ev) => {
          const idx = state.evaluations.findIndex((x) => x.eval_date === ev.eval_date);
          if (idx >= 0) state.evaluations[idx] = { ...ev, id: state.evaluations[idx].id };
          else state.evaluations.push({ ...ev, id: allocLocalId() });
        });
        persistLocalData();
        showToast('Backup JSON berhasil dipulihkan ke Mode Lokal!');
      }
      closeModal('export-modal');
      renderAllDependent();
    } catch (err) {
      showToast('Gagal Restore JSON: ' + err.message, 'error');
    }
  }

  // ==================== EVENT BINDING ====================
  function bindEvents() {
    // Auth Tabs
    $('tab-login').addEventListener('click', () => {
      $('login-form').classList.remove('hidden');
      $('register-form').classList.add('hidden');
      $('auth-error').classList.add('hidden');
      $('tab-login').className = 'py-2 rounded-lg text-sm font-bold bg-white text-blue-700 shadow-sm transition';
      $('tab-register').className = 'py-2 rounded-lg text-sm font-semibold text-slate-500 hover:text-slate-800 transition';
    });
    $('tab-register').addEventListener('click', () => {
      $('register-form').classList.remove('hidden');
      $('login-form').classList.add('hidden');
      $('auth-error').classList.add('hidden');
      $('tab-register').className = 'py-2 rounded-lg text-sm font-bold bg-white text-emerald-700 shadow-sm transition';
      $('tab-login').className = 'py-2 rounded-lg text-sm font-semibold text-slate-500 hover:text-slate-800 transition';
    });
    $('login-form').addEventListener('submit', handleLogin);
    $('register-form').addEventListener('submit', handleRegister);
    $('logout-btn').addEventListener('click', handleLogout);
    $('mobile-logout-btn').addEventListener('click', handleLogout);

    // Toggle password visibility
    document.querySelectorAll('[data-toggle-pass]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = $(btn.dataset.togglePass);
        input.type = input.type === 'password' ? 'text' : 'password';
      });
    });

    // Mode info modals
    $('auth-mode-badge').addEventListener('click', renderCloudInfoModal);
    $('sidebar-mode-badge').addEventListener('click', renderCloudInfoModal);
    $('mobile-mode-btn').addEventListener('click', renderCloudInfoModal);

    // Navigation
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => switchView(el.dataset.nav));
    });

    // Generic modal open/close
    document.querySelectorAll('[data-open-modal]').forEach((btn) => {
      btn.addEventListener('click', () => openModal(btn.dataset.openModal));
    });
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.app-modal').forEach((m) => {
      m.addEventListener('click', (e) => {
        if (e.target === m) closeModal(m.id);
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.app-modal:not(.hidden)').forEach((m) => closeModal(m.id));
      }
    });

    // Confirm Modal
    $('confirm-cancel').addEventListener('click', () => {
      if (state.confirmResolver) { state.confirmResolver(false); state.confirmResolver = null; }
      $('confirm-modal').classList.add('hidden');
    });
    $('confirm-ok').addEventListener('click', () => {
      if (state.confirmResolver) { state.confirmResolver(true); state.confirmResolver = null; }
      $('confirm-modal').classList.add('hidden');
    });

    // Dashboard Quick Buttons
    $('dash-add-schedule').addEventListener('click', () => openScheduleModal(null, witaDateStr()));
    $('dash-add-tx').addEventListener('click', () => openTxModal(null, { date: witaDateStr() }));
    $('dash-export-ics').addEventListener('click', () => {
      const d = witaDateStr();
      exportSchedulesToIcs(state.schedules.filter((s) => s.schedule_date === d), `my-daily-life-${d}.ics`);
    });

    // Schedule Page Controls
    $('sched-btn-add').addEventListener('click', () => openScheduleModal(null, state.selectedDate));
    $('sched-btn-add-tx-full').addEventListener('click', () => openTxModal(null, { date: state.selectedDate }));
    $('sched-btn-template').addEventListener('click', () => loadExampleSchedules(state.selectedDate));
    $('sched-btn-ics-day').addEventListener('click', () => {
      exportSchedulesToIcs(
        state.schedules.filter((s) => s.schedule_date === state.selectedDate),
        `my-daily-life-${state.selectedDate}.ics`
      );
    });
    $('sched-date-input').addEventListener('change', (e) => {
      if (e.target.value) { state.selectedDate = e.target.value; renderScheduleView(); refreshIcons(); }
    });
    $('sched-prev-day').addEventListener('click', () => {
      state.selectedDate = addDays(state.selectedDate, -1); renderScheduleView(); refreshIcons();
    });
    $('sched-next-day').addEventListener('click', () => {
      state.selectedDate = addDays(state.selectedDate, 1); renderScheduleView(); refreshIcons();
    });
    $('sched-btn-today').addEventListener('click', () => {
      state.selectedDate = witaDateStr(); renderScheduleView(); refreshIcons();
    });
    $('sched-btn-tomorrow').addEventListener('click', () => {
      state.selectedDate = addDays(witaDateStr(), 1); renderScheduleView(); refreshIcons();
    });
    document.querySelectorAll('.tl-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => { state.tlFilter = btn.dataset.tlFilter; renderScheduleView(); refreshIcons(); });
    });

    // Visual cue for inline quick transaction type
    const updateInlineTxTypeStyle = () => {
      const isIn = $('inline-tx-type').value === 'pemasukan';
      $('inline-tx-type').className = isIn
        ? 'sm:col-span-2 px-2.5 py-2 rounded-xl border border-emerald-300 text-xs font-bold bg-emerald-50 text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/30'
        : 'sm:col-span-2 px-2.5 py-2 rounded-xl border border-rose-300 text-xs font-bold bg-rose-50 text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500/30';
    };
    $('inline-tx-type').addEventListener('change', updateInlineTxTypeStyle);
    updateInlineTxTypeStyle();

    // Inline quick transaction form on Schedule page
    $('inline-tx-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const type = $('inline-tx-type').value;
        const title = $('inline-tx-title').value.trim();
        const amount = Number($('inline-tx-amount').value);
        const tx_time = $('inline-tx-time').value;
        if (!title || !amount || amount <= 0) throw new Error('Isi nama dan nominal transaksi yang valid.');
        await createTransaction({
          type,
          title,
          amount,
          tx_date: state.selectedDate,
          tx_time,
          category: type === 'pemasukan' ? 'Uang Saku / Orang Tua' : 'Makan & Minum',
          notes: '',
        });
        $('inline-tx-title').value = '';
        $('inline-tx-amount').value = '';
        $('inline-tx-time').value = witaTimeStr(new Date(), false);
        showToast(`${type === 'pemasukan' ? 'Pemasukan' : 'Pengeluaran'} ditambahkan ke timeline!`);
        renderAllDependent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Schedule Form Submit
    $('schedule-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const id = $('sf-id').value;
        const payload = {
          title: $('sf-title').value.trim(),
          schedule_date: $('sf-date').value,
          start_time: $('sf-start').value,
          end_time: $('sf-end').value,
          category: $('sf-category').value,
          priority: $('sf-priority').value,
          location: $('sf-location').value.trim(),
          notes: $('sf-notes').value.trim(),
        };
        if (payload.end_time <= payload.start_time) throw new Error('Jam selesai harus lebih besar dari jam mulai.');
        if (id) {
          await updateSchedule(id, payload);
          showToast('Jadwal berhasil diperbarui!');
        } else {
          await createSchedule(payload);
          showToast('Jadwal baru berhasil ditambahkan!');
        }
        state.selectedDate = payload.schedule_date;
        closeModal('schedule-modal');
        renderAllDependent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Change Schedule Form Submit
    $('change-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const id = $('cf-id').value;
        const payload = {
          new_title: $('cf-title').value.trim(),
          new_date: $('cf-date').value,
          new_start_time: $('cf-start').value,
          new_end_time: $('cf-end').value,
          new_category: $('cf-category').value,
          new_location: $('cf-location').value.trim(),
          reason: $('cf-reason').value.trim(),
          extra_note: $('cf-extra').value.trim(),
        };
        if (payload.new_end_time <= payload.new_start_time) throw new Error('Jam selesai baru harus lebih besar dari jam mulai.');
        await recordScheduleChange(id, payload);
        state.selectedDate = payload.new_date;
        closeModal('change-modal');
        showToast('Perubahan dicatat & jadwal awal tersimpan di histori!');
        renderAllDependent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Move Date Form
    $('mv-log-change').addEventListener('change', (e) => {
      $('mv-reason-wrap').classList.toggle('hidden', !e.target.checked);
    });
    $('move-date-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const id = $('mv-id').value;
        const s = state.schedules.find((x) => Number(x.id) === Number(id));
        if (!s) return;
        const newDate = $('mv-date').value;
        if ($('mv-log-change').checked) {
          await recordScheduleChange(id, {
            new_title: s.title,
            new_date: newDate,
            new_start_time: s.start_time,
            new_end_time: s.end_time,
            new_category: s.category,
            new_location: s.location || '',
            reason: $('mv-reason').value.trim() || 'Dipindahkan ke tanggal lain',
            extra_note: '',
          });
        } else {
          await updateSchedule(id, {
            title: s.title,
            schedule_date: newDate,
            start_time: s.start_time,
            end_time: s.end_time,
            category: s.category,
            priority: s.priority,
            location: s.location || '',
            notes: s.notes || '',
          });
        }
        closeModal('move-date-modal');
        showToast(`Jadwal dipindahkan ke ${formatDateShortIndo(newDate)}!`);
        renderAllDependent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Missed Reason Form
    $('missed-reason-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const id = $('mr-id').value;
        const reason = $('mr-reason').value.trim();
        await setScheduleStatus(id, 'tidak_terlaksana', reason);
        closeModal('missed-reason-modal');
        showToast('Status diubah menjadi Tidak Terlaksana.');
        renderAllDependent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Transaction Modal
    document.querySelectorAll('.tf-type-btn').forEach((btn) => {
      btn.addEventListener('click', () => setTxModalType(btn.dataset.tfType));
    });
    $('tx-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const id = $('tf-id').value;
        const payload = {
          type: $('tf-type').value,
          title: $('tf-title').value.trim(),
          amount: Number($('tf-amount').value),
          tx_date: $('tf-date').value,
          tx_time: $('tf-time').value,
          category: $('tf-category').value,
          notes: $('tf-notes').value.trim(),
        };
        if (id) {
          await updateTransaction(id, payload);
          showToast('Transaksi berhasil diperbarui!');
        } else {
          await createTransaction(payload);
          showToast('Transaksi berhasil disimpan!');
        }
        closeModal('tx-modal');
        renderAllDependent();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Finance View Controls
    $('fin-month-input').addEventListener('change', (e) => {
      if (e.target.value) { state.finMonth = e.target.value; renderFinanceView(); refreshIcons(); }
    });
    $('fin-btn-add').addEventListener('click', () => openTxModal(null, { date: witaDateStr() }));
    $('fin-filter-type').addEventListener('change', () => { renderFinanceView(); refreshIcons(); });
    $('fin-filter-cat').addEventListener('change', () => { renderFinanceView(); refreshIcons(); });

    // Evaluation View Controls
    $('eval-date-input').addEventListener('change', (e) => {
      if (e.target.value) { state.evalDate = e.target.value; renderEvaluationView(); refreshIcons(); }
    });
    $('eval-btn-autofill').addEventListener('click', autoFillEvaluation);
    $('eval-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const d = state.evalDate || witaDateStr();
        await saveEvaluation(d, {
          completed_summary: $('eval-completed').value.trim(),
          missed_summary: $('eval-missed').value.trim(),
          missed_reasons: $('eval-reasons').value.trim(),
          schedule_changes_note: $('eval-changes').value.trim(),
          good_things: $('eval-good').value.trim(),
          improvements: $('eval-improve').value.trim(),
          tomorrow_target: $('eval-target').value.trim(),
          free_notes: $('eval-notes').value.trim(),
        });
        showToast('Evaluasi harian berhasil disimpan!');
        renderEvaluationView();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // History View Controls
    let searchTimer = null;
    $('hist-search').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { renderHistoryView(); refreshIcons(); }, 150);
    });
    document.querySelectorAll('.hist-range-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.histRange = btn.dataset.histRange;
        if (state.histRange === 'custom' && !$('hist-date-from').value) {
          const today = witaDateStr();
          $('hist-date-from').value = addDays(today, -7);
          $('hist-date-to').value = today;
        }
        renderHistoryView();
        refreshIcons();
      });
    });
    $('hist-date-from').addEventListener('change', () => { renderHistoryView(); refreshIcons(); });
    $('hist-date-to').addEventListener('change', () => { renderHistoryView(); refreshIcons(); });
    $('hist-type-filter').addEventListener('change', () => { renderHistoryView(); refreshIcons(); });
    $('hist-status-filter').addEventListener('change', () => { renderHistoryView(); refreshIcons(); });

    // Report View Controls
    document.querySelectorAll('.rep-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => { state.repMode = btn.dataset.repMode; renderReportView(); refreshIcons(); });
    });
    $('rep-prev').addEventListener('click', () => {
      if (state.repMode === 'weekly') state.repAnchorDate = addDays(state.repAnchorDate, -7);
      else {
        const [y, m] = state.repAnchorDate.slice(0, 7).split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 2, 15));
        state.repAnchorDate = dt.toISOString().slice(0, 10);
      }
      renderReportView(); refreshIcons();
    });
    $('rep-next').addEventListener('click', () => {
      if (state.repMode === 'weekly') state.repAnchorDate = addDays(state.repAnchorDate, 7);
      else {
        const [y, m] = state.repAnchorDate.slice(0, 7).split('-').map(Number);
        const dt = new Date(Date.UTC(y, m, 15));
        state.repAnchorDate = dt.toISOString().slice(0, 10);
      }
      renderReportView(); refreshIcons();
    });

    // Export Modal Buttons
    $('exp-xlsx-btn').addEventListener('click', exportExcelWorkbook);
    $('exp-csv-sched-btn').addEventListener('click', exportCsvSchedules);
    $('exp-csv-tx-btn').addEventListener('click', exportCsvTransactions);
    $('exp-ics-selected-btn').addEventListener('click', () => {
      const d = state.selectedDate || witaDateStr();
      exportSchedulesToIcs(state.schedules.filter((s) => s.schedule_date === d), `my-daily-life-${d}.ics`);
    });
    $('exp-json-btn').addEventListener('click', exportJsonBackup);
    $('import-json-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) importJsonBackup(file);
      e.target.value = '';
    });

    // Alarm Modal Controls
    $('toggle-alarm-btn').addEventListener('click', async () => {
      const next = !state.alarmEnabled;
      if (next && 'Notification' in window && Notification.permission === 'default') {
        try { await Notification.requestPermission(); } catch {}
      }
      state.alarmEnabled = next;
      localStorage.setItem(ALARM_ENABLED_KEY, String(next));
      updateAlarmUI();
      if (next) {
        playAlarmChime();
        showToast('Pengingat & suara web diaktifkan!');
      } else {
        showToast('Pengingat web dinonaktifkan.', 'info');
      }
    });
    $('test-alarm-sound-btn').addEventListener('click', () => {
      playAlarmChime();
      showToast('Suara pengingat diputar!', 'info');
    });
    $('alarm-banner-dismiss').addEventListener('click', () => {
      $('alarm-banner').classList.add('hidden');
      state.activeAlarmScheduleId = null;
    });
    $('alarm-banner-start').addEventListener('click', async () => {
      if (state.activeAlarmScheduleId) {
        await setScheduleStatus(state.activeAlarmScheduleId, 'berjalan');
        showToast('Status diubah ke Sedang Dikerjakan.');
        renderAllDependent();
      }
      $('alarm-banner').classList.add('hidden');
    });
    $('alarm-banner-done').addEventListener('click', async () => {
      if (state.activeAlarmScheduleId) {
        await setScheduleStatus(state.activeAlarmScheduleId, 'selesai');
        showToast('Mantap! Jadwal ditandai SELESAI.');
        renderAllDependent();
      }
      $('alarm-banner').classList.add('hidden');
    });

    // Delegated Dynamic Clicks & Changes
    document.body.addEventListener('change', async (e) => {
      const chk = e.target.closest('[data-check-sched]');
      if (chk) {
        const id = chk.dataset.checkSched;
        const checked = chk.checked;
        try {
          await setScheduleStatus(id, checked ? 'selesai' : 'belum');
          showToast(checked ? 'SELESAI! Waktu aktual WITA tercatat.' : 'Status dikembalikan ke Belum dikerjakan.', checked ? 'success' : 'info');
          renderAllDependent();
        } catch (err) {
          chk.checked = !checked;
          showToast(err.message, 'error');
        }
        return;
      }

      const sel = e.target.closest('[data-status-select]');
      if (sel) {
        const id = sel.dataset.statusSelect;
        const val = sel.value;
        const s = state.schedules.find((x) => Number(x.id) === Number(id));
        if (!s) return;
        if (val === 'tidak_terlaksana') {
          sel.value = s.status;
          openMissedReasonModal(s);
          return;
        }
        try {
          await setScheduleStatus(id, val);
          showToast(`Status diubah menjadi ${statusLabel(val)}.`);
          renderAllDependent();
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    document.body.addEventListener('click', async (e) => {
      const tplToday = e.target.closest('[data-action="load-template-today"]');
      if (tplToday) return loadExampleSchedules(witaDateStr());
      const tplActive = e.target.closest('[data-action="load-template-active"]');
      if (tplActive) return loadExampleSchedules(state.selectedDate);

      const editS = e.target.closest('[data-edit-sched]');
      if (editS) {
        const s = state.schedules.find((x) => Number(x.id) === Number(editS.dataset.editSched));
        if (s) openScheduleModal(s);
        return;
      }
      const chgS = e.target.closest('[data-change-sched]');
      if (chgS) {
        const s = state.schedules.find((x) => Number(x.id) === Number(chgS.dataset.changeSched));
        if (s) openChangeModal(s);
        return;
      }
      const viewChg = e.target.closest('[data-view-changes]');
      if (viewChg) return openChangeHistoryModal(viewChg.dataset.viewChanges);

      const moveS = e.target.closest('[data-move-sched]');
      if (moveS) {
        const s = state.schedules.find((x) => Number(x.id) === Number(moveS.dataset.moveSched));
        if (s) openMoveDateModal(s);
        return;
      }
      const delS = e.target.closest('[data-del-sched]');
      if (delS) {
        const id = delS.dataset.delSched;
        const ok = await askConfirm('Hapus Jadwal', 'Jadwal ini akan dihapus, tetapi riwayat perubahan lama tetap tersimpan aman.');
        if (!ok) return;
        try {
          await deleteSchedule(id);
          showToast('Jadwal dihapus.', 'info');
          renderAllDependent();
        } catch (err) { showToast(err.message, 'error'); }
        return;
      }
      const icsOne = e.target.closest('[data-ics-one]');
      if (icsOne) {
        const s = state.schedules.find((x) => Number(x.id) === Number(icsOne.dataset.icsOne));
        if (s) exportSchedulesToIcs([s], `jadwal-${s.schedule_date}-${s.start_time.replace(':', '')}.ics`);
        return;
      }
      const qtx = e.target.closest('[data-quick-tx-time]');
      if (qtx) {
        openTxModal(null, { date: state.selectedDate, time: qtx.dataset.quickTxTime });
        return;
      }
      const editT = e.target.closest('[data-edit-tx]');
      if (editT) {
        const t = state.transactions.find((x) => Number(x.id) === Number(editT.dataset.editTx));
        if (t) openTxModal(t);
        return;
      }
      const delT = e.target.closest('[data-del-tx]');
      if (delT) {
        const id = delT.dataset.delTx;
        const ok = await askConfirm('Hapus Transaksi', 'Yakin ingin menghapus transaksi keuangan ini?');
        if (!ok) return;
        try {
          await deleteTransaction(id);
          showToast('Transaksi dihapus.', 'info');
          renderAllDependent();
        } catch (err) { showToast(err.message, 'error'); }
        return;
      }
      const pickEval = e.target.closest('[data-pick-eval]');
      if (pickEval) {
        state.evalDate = pickEval.dataset.pickEval;
        renderEvaluationView();
        refreshIcons();
        return;
      }
      const pickEvalJump = e.target.closest('[data-pick-eval-jump]');
      if (pickEvalJump) {
        state.evalDate = pickEvalJump.dataset.pickEvalJump;
        switchView('evaluation');
        return;
      }
      const jumpDate = e.target.closest('[data-jump-date]');
      if (jumpDate) {
        state.selectedDate = jumpDate.dataset.jumpDate;
        switchView('schedule');
      }
    });
  }

  // ==================== BOOTSTRAP ====================
  async function init() {
    bindEvents();
    await detectMode();
    updateModeBadges();
    tickClock();
    setInterval(tickClock, 1000);

    try {
      if (state.mode === 'cloud') {
        const res = await apiFetch('/api/auth/me');
        if (res && res.user) {
          await enterApp(res.user);
        } else {
          $('auth-screen').classList.remove('hidden');
        }
      } else {
        const rawSession = localStorage.getItem(LOCAL_SESSION_KEY);
        if (rawSession) {
          const user = JSON.parse(rawSession);
          if (user && user.id) {
            await enterApp(user);
          } else {
            $('auth-screen').classList.remove('hidden');
          }
        } else {
          $('auth-screen').classList.remove('hidden');
        }
      }
    } catch {
      $('auth-screen').classList.remove('hidden');
    } finally {
      $('boot-loader').classList.add('hidden');
      refreshIcons();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
