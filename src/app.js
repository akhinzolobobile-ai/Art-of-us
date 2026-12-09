import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, tx, getSetting, setSetting } from './db.js';
import {
  COOKIE, hashPassword, verifyPassword, validatePassword, createSession, destroySession,
  userForToken, readCookie, loginBlocked, recordFailure, clearFailures,
} from './auth.js';
import { isValidDate, monthlyChapters, compareDates, formatDate } from './dates.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATUSES = ['completed', 'current', 'upcoming'];
const MEMORY_STATUSES = ['planned', 'confirmed', 'completed'];
const ALLOWED_MIME = {
  'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image', 'image/gif': 'image', 'image/heic': 'image',
  'video/mp4': 'video', 'video/webm': 'video', 'video/quicktime': 'video',
  'audio/mpeg': 'audio', 'audio/mp4': 'audio', 'audio/x-m4a': 'audio', 'audio/aac': 'audio', 'audio/ogg': 'audio',
  'audio/webm': 'audio', 'audio/wav': 'audio', 'audio/x-wav': 'audio',
};
const MAX_UPLOAD = 200 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);
const notFound = () => new HttpError(404, 'Not found.');

function str(v, { max = 20000, required = false, name = 'Field' } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw bad(`${name} must be text.`);
  v = v.trim();
  if (required && !v) throw bad(`${name} is required.`);
  if (v.length > max) throw bad(`${name} is too long.`);
  return v;
}
function date(v, { required = false, name = 'Date' } = {}) {
  if (!v) { if (required) throw bad(`${name} is required.`); return null; }
  if (!isValidDate(v)) throw bad(`${name} must be a real date (YYYY-MM-DD).`);
  return v;
}
function intId(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
}
/** Server's local calendar date. */
function todayLocal() {
  const d = new Date();
  return formatDate({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() });
}

export function createApp({ dbFile = path.join(ROOT, 'data', 'art-of-us.db'), mediaDir = path.join(ROOT, 'data', 'media'), today = todayLocal } = {}) {
  const db = openDatabase(dbFile);
  fs.mkdirSync(mediaDir, { recursive: true });
  const tmpDir = path.join(mediaDir, '.incoming');
  fs.mkdirSync(tmpDir, { recursive: true });
  const upload = multer({ dest: tmpDir, limits: { fileSize: MAX_UPLOAD, files: 1 } });

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    res.set('X-Frame-Options', 'DENY');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  // --- who is asking -------------------------------------------------------
  app.use((req, res, next) => {
    req.user = userForToken(db, readCookie(req, COOKIE));
    next();
  });
  // Every change must come from our own pages (cookie is SameSite=Strict too).
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && req.get('X-Requested-With') !== 'art-of-us') {
      return res.status(403).json({ error: 'Request refused.' });
    }
    next();
  });
  const needUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please sign in.' }));
  const needAdmin = (req, res, next) => (!req.user ? res.status(401).json({ error: 'Please sign in.' })
    : req.user.role !== 'admin' ? res.status(403).json({ error: 'Only the administrator can do that.' }) : next());
  /** Partner view for the partner, or for the admin when previewing. */
  const partnerView = (req) => req.user.role === 'partner' || req.query.preview === 'partner';

  const setCookie = (res, token, maxAge) => res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'strict', maxAge, path: '/', secure: process.env.COOKIE_SECURE === '1',
  });

  // --- accounts --------------------------------------------------------------
  const userCount = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

  app.get('/api/session', (req, res) => {
    res.json({ user: req.user, needsSetup: userCount() === 0 });
  });

  app.post('/api/setup', (req, res) => {
    if (userCount() > 0) throw new HttpError(409, 'Setup is already complete.');
    const username = str(req.body.username, { required: true, max: 40, name: 'Username' });
    const displayName = str(req.body.display_name, { required: true, max: 60, name: 'Name' });
    const pwErr = validatePassword(req.body.password);
    if (pwErr) throw bad(pwErr);
    const id = db.prepare('INSERT INTO users (username, display_name, role, pass_hash) VALUES (?, ?, ?, ?)')
      .run(username, displayName, 'admin', hashPassword(req.body.password)).lastInsertRowid;
    const s = createSession(db, Number(id));
    setCookie(res, s.token, s.maxAge);
    res.status(201).json({ ok: true });
  });

  app.post('/api/login', (req, res) => {
    const username = str(req.body.username, { max: 40 });
    const key = `${username.toLowerCase()}|${req.ip}`;
    if (loginBlocked(key)) throw new HttpError(429, 'Too many tries. Please wait 15 minutes.');
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!row || typeof req.body.password !== 'string' || !verifyPassword(req.body.password, row.pass_hash)) {
      recordFailure(key);
      throw new HttpError(401, 'Wrong username or password.');
    }
    clearFailures(key);
    const s = createSession(db, row.id);
    setCookie(res, s.token, s.maxAge);
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    destroySession(db, readCookie(req, COOKIE));
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  app.post('/api/account/password', needUser, (req, res) => {
    const row = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(req.user.id);
    if (typeof req.body.current !== 'string' || !verifyPassword(req.body.current, row.pass_hash)) throw bad('Current password is wrong.');
    const pwErr = validatePassword(req.body.next);
    if (pwErr) throw bad(pwErr);
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(req.body.next), req.user.id);
    res.json({ ok: true });
  });

  app.get('/api/admin/users', needAdmin, (req, res) => {
    res.json(db.prepare('SELECT id, username, display_name, role, created_at FROM users ORDER BY id').all());
  });

  app.post('/api/admin/partner', needAdmin, (req, res) => {
    if (db.prepare("SELECT id FROM users WHERE role = 'partner'").get()) throw new HttpError(409, 'Her account already exists.');
    const username = str(req.body.username, { required: true, max: 40, name: 'Username' });
    const displayName = str(req.body.display_name, { required: true, max: 60, name: 'Name' });
    const pwErr = validatePassword(req.body.password);
    if (pwErr) throw bad(pwErr);
    if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'That username is taken.');
    db.prepare('INSERT INTO users (username, display_name, role, pass_hash) VALUES (?, ?, ?, ?)')
      .run(username, displayName, 'partner', hashPassword(req.body.password));
    res.status(201).json({ ok: true });
  });

  app.put('/api/admin/partner/password', needAdmin, (req, res) => {
    const partner = db.prepare("SELECT id FROM users WHERE role = 'partner'").get();
    if (!partner) throw notFound();
    const pwErr = validatePassword(req.body.password);
    if (pwErr) throw bad(pwErr);
    tx(db, () => {
      db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(req.body.password), partner.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(partner.id);
    });
    res.json({ ok: true });
  });

  // --- settings --------------------------------------------------------------
  app.get('/api/settings', needUser, (req, res) => {
    res.json({ relationship_start: getSetting(db, 'relationship_start') });
  });

  app.put('/api/admin/settings', needAdmin, (req, res) => {
    const start = date(req.body.relationship_start, { name: 'Relationship start date' });
    setSetting(db, 'relationship_start', start);
    res.json({ ok: true, relationship_start: start });
  });

  // --- media access rules ----------------------------------------------------
  // The partner may see a file only through a published, non-upcoming chapter
  // (directly or via an attached memory), or through a memory she can see.
  function partnerCanSeeMedia(mediaId) {
    return !!db.prepare(`
      SELECT 1 FROM milestone_media mm JOIN milestones m ON m.id = mm.milestone_id
        WHERE mm.media_id = ? AND m.published = 1 AND m.status != 'upcoming'
      UNION SELECT 1 FROM memory_media xm JOIN memories x ON x.id = xm.memory_id
        WHERE xm.media_id = ? AND x.status IN ('confirmed','completed')
      LIMIT 1`).get(mediaId, mediaId);
  }

  const mediaRow = (m) => m && ({ id: m.id, kind: m.kind, mime: m.mime, name: m.original_name, size: m.size, url: `/media/${m.id}` });

  app.get('/media/:id', needUser, (req, res) => {
    const id = intId(req.params.id);
    const m = db.prepare('SELECT * FROM media WHERE id = ?').get(id);
    if (!m) throw notFound();
    if (req.user.role !== 'admin' && !partnerCanSeeMedia(id)) throw notFound();
    res.type(m.mime);
    // Only a successful file may be cached by the browser.
    res.sendFile(m.stored_name, { root: mediaDir, dotfiles: 'allow', headers: { 'Cache-Control': 'private, max-age=3600' } });
  });

  // --- journey (timeline) ----------------------------------------------------
  function visibleMilestones(asPartner) {
    const rows = db.prepare(`SELECT m.*,
        (SELECT COUNT(*) FROM milestone_media WHERE milestone_id = m.id) AS media_count,
        (SELECT COUNT(*) FROM milestone_memories WHERE milestone_id = m.id) AS memory_count,
        (SELECT COUNT(*) FROM reflections WHERE milestone_id = m.id) AS reflection_count
      FROM milestones m ${asPartner ? 'WHERE m.published = 1' : ''} ORDER BY m.position, m.id`).all();
    return rows.map((m, i) => ({
      id: m.id, number: i + 1, title: m.title, start_date: m.start_date, end_date: m.end_date,
      status: m.status, published: !!m.published, summary: m.summary, month_index: m.month_index,
      has_letter: !!m.letter, media_count: m.media_count, memory_count: m.memory_count, reflection_count: m.reflection_count,
    }));
  }

  function nextConfirmed() {
    return db.prepare(`SELECT id, title, scheduled_at FROM memories
      WHERE status = 'confirmed' AND scheduled_at IS NOT NULL AND scheduled_at > ?
      ORDER BY scheduled_at LIMIT 1`).get(new Date().toISOString()) ?? null;
  }

  app.get('/api/journey', needUser, (req, res) => {
    const asPartner = partnerView(req);
    res.json({
      relationship_start: getSetting(db, 'relationship_start'),
      milestones: visibleMilestones(asPartner),
      next_activity: nextConfirmed(),
      server_time: Date.now(),
      viewer: { role: req.user.role, preview: req.user.role === 'admin' && asPartner },
    });
  });

  function memoryDetail(memId) {
    const x = db.prepare('SELECT * FROM memories WHERE id = ?').get(memId);
    if (!x) return null;
    x.media = db.prepare('SELECT md.* FROM memory_media mm JOIN media md ON md.id = mm.media_id WHERE mm.memory_id = ? ORDER BY md.id')
      .all(memId).map(mediaRow);
    return x;
  }

  app.get('/api/milestones/:id', needUser, (req, res) => {
    const id = intId(req.params.id);
    const asPartner = partnerView(req);
    const list = visibleMilestones(asPartner);
    const summary = list.find((m) => m.id === id);
    if (!summary) throw notFound();
    const m = db.prepare('SELECT * FROM milestones WHERE id = ?').get(id);
    const reflections = db.prepare(`SELECT r.id, r.text, r.created_at, r.user_id, u.display_name AS author, u.role AS author_role
      FROM reflections r JOIN users u ON u.id = r.user_id WHERE r.milestone_id = ? ORDER BY r.created_at, r.id`).all(id);
    // An upcoming chapter stays sealed for her: it is not a memory yet.
    const sealed = asPartner && m.status === 'upcoming';
    const chapter = {
      ...summary,
      sealed,
      letter: sealed ? '' : m.letter,
      media: sealed ? [] : db.prepare(`SELECT md.*, mm.caption FROM milestone_media mm JOIN media md ON md.id = mm.media_id
          WHERE mm.milestone_id = ? ORDER BY mm.position, md.id`).all(id).map((r) => ({ ...mediaRow(r), caption: r.caption })),
      moments: sealed ? [] : db.prepare('SELECT id, kind, text, created_at FROM moments WHERE milestone_id = ? ORDER BY id').all(id),
      memories: sealed ? [] : db.prepare(`SELECT memory_id FROM milestone_memories mm JOIN memories x ON x.id = mm.memory_id
          WHERE mm.milestone_id = ? ${asPartner ? "AND x.status IN ('confirmed','completed')" : ''} ORDER BY x.scheduled_at, x.id`)
        .all(id).map((r) => memoryDetail(r.memory_id)),
      reflections,
    };
    res.json(chapter);
  });

  app.post('/api/milestones/:id/reflections', needUser, (req, res) => {
    const id = intId(req.params.id);
    if (!visibleMilestones(req.user.role === 'partner').some((m) => m.id === id)) throw notFound();
    const text = str(req.body.text, { required: true, max: 5000, name: 'Reflection' });
    const r = db.prepare('INSERT INTO reflections (milestone_id, user_id, text) VALUES (?, ?, ?)').run(id, req.user.id, text);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  app.delete('/api/reflections/:id', needUser, (req, res) => {
    const id = intId(req.params.id);
    const r = db.prepare('SELECT user_id FROM reflections WHERE id = ?').get(id);
    if (!r) throw notFound();
    if (req.user.role !== 'admin' && r.user_id !== req.user.id) throw new HttpError(403, 'You can only remove your own reflections.');
    db.prepare('DELETE FROM reflections WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- admin: milestones -----------------------------------------------------
  function milestoneFields(body, existing = {}) {
    const merged = { ...existing, ...body };
    const f = {
      title: str(merged.title, { required: true, max: 120, name: 'Title' }),
      start_date: date(merged.start_date, { required: true, name: 'Start date' }),
      end_date: date(merged.end_date, { name: 'End date' }),
      status: merged.status,
      published: merged.published ? 1 : 0,
      summary: str(merged.summary, { max: 500, name: 'Short line' }),
      letter: str(merged.letter, { max: 50000, name: 'Letter' }),
    };
    if (!STATUSES.includes(f.status)) throw bad('Status must be completed, current or upcoming.');
    if (f.end_date && compareDates(f.end_date, f.start_date) < 0) throw bad('End date cannot be before the start date.');
    return f;
  }
  const getMilestone = (id) => db.prepare('SELECT * FROM milestones WHERE id = ?').get(id);
  const nextPosition = () => db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM milestones').get().p;

  app.get('/api/admin/milestones/:id', needAdmin, (req, res) => {
    const m = getMilestone(intId(req.params.id));
    if (!m) throw notFound();
    res.json(m);
  });

  app.post('/api/admin/milestones', needAdmin, (req, res) => {
    const f = milestoneFields(req.body);
    const r = db.prepare(`INSERT INTO milestones (position, title, start_date, end_date, status, published, summary, letter)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(nextPosition(), f.title, f.start_date, f.end_date, f.status, f.published, f.summary, f.letter);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  app.put('/api/admin/milestones/:id', needAdmin, (req, res) => {
    const id = intId(req.params.id);
    const m = getMilestone(id);
    if (!m) throw notFound();
    const f = milestoneFields(req.body, m);
    db.prepare(`UPDATE milestones SET title=?, start_date=?, end_date=?, status=?, published=?, summary=?, letter=?, updated_at=datetime('now')
      WHERE id=?`).run(f.title, f.start_date, f.end_date, f.status, f.published, f.summary, f.letter, id);
    res.json({ ok: true });
  });

  app.delete('/api/admin/milestones/:id', needAdmin, (req, res) => {
    const r = db.prepare('DELETE FROM milestones WHERE id = ?').run(intId(req.params.id));
    if (!r.changes) throw notFound();
    res.json({ ok: true });
  });

  app.put('/api/admin/milestones-order', needAdmin, (req, res) => {
    const ids = req.body.ids;
    const all = db.prepare('SELECT id FROM milestones').all().map((r) => r.id).sort((a, b) => a - b);
    if (!Array.isArray(ids) || ids.length !== all.length || [...ids].map(Number).sort((a, b) => a - b).some((v, i) => v !== all[i])) {
      throw bad('The order must list every chapter exactly once.');
    }
    tx(db, () => ids.forEach((id, i) => db.prepare('UPDATE milestones SET position = ? WHERE id = ?').run(i + 1, Number(id))));
    res.json({ ok: true });
  });

  app.post('/api/admin/milestones/sort-by-date', needAdmin, (req, res) => {
    const rows = db.prepare('SELECT id FROM milestones ORDER BY start_date, COALESCE(end_date, start_date), position').all();
    tx(db, () => rows.forEach((r, i) => db.prepare('UPDATE milestones SET position = ? WHERE id = ?').run(i + 1, r.id)));
    res.json({ ok: true });
  });

  app.post('/api/admin/milestones/generate', needAdmin, (req, res) => {
    const start = getSetting(db, 'relationship_start');
    if (!start) throw bad('Set the official relationship start date first.');
    const through = Number(req.body.through_month);
    if (!Number.isInteger(through) || through < 1 || through > 600) throw bad('Choose how many months to create (1 to 600).');
    const existing = new Set(db.prepare('SELECT month_index FROM milestones WHERE month_index IS NOT NULL').all().map((r) => r.month_index));
    const toCreate = monthlyChapters(start, through, today()).filter((c) => !existing.has(c.monthIndex));
    tx(db, () => {
      let pos = nextPosition();
      for (const c of toCreate) {
        db.prepare(`INSERT INTO milestones (position, title, start_date, end_date, status, published, month_index)
          VALUES (?, ?, ?, ?, ?, 0, ?)`).run(pos++, c.title, c.startDate, c.endDate, c.status, c.monthIndex);
      }
    });
    res.json({ created: toCreate.length, skipped: through - toCreate.length });
  });

  // moments & special messages
  app.post('/api/admin/milestones/:id/moments', needAdmin, (req, res) => {
    const id = intId(req.params.id);
    if (!getMilestone(id)) throw notFound();
    const kind = req.body.kind === 'message' ? 'message' : req.body.kind === 'moment' ? 'moment' : null;
    if (!kind) throw bad('Choose a moment or a message.');
    const text = str(req.body.text, { required: true, max: 5000, name: 'Text' });
    const r = db.prepare('INSERT INTO moments (milestone_id, kind, text) VALUES (?, ?, ?)').run(id, kind, text);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  app.delete('/api/admin/moments/:id', needAdmin, (req, res) => {
    const r = db.prepare('DELETE FROM moments WHERE id = ?').run(intId(req.params.id));
    if (!r.changes) throw notFound();
    res.json({ ok: true });
  });

  // --- admin: media (one stored copy per file, found by its fingerprint) ------
  app.post('/api/admin/media', needAdmin, upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) throw bad('Choose a file to upload.');
    try {
      const kind = ALLOWED_MIME[file.mimetype];
      if (!kind) throw bad('Only photos, videos and voice recordings can be uploaded.');
      const hash = await new Promise((resolve, reject) => {
        const h = crypto.createHash('sha256');
        fs.createReadStream(file.path).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
      });
      const existing = db.prepare('SELECT * FROM media WHERE sha256 = ?').get(hash);
      if (existing) return res.json({ media: mediaRow(existing), duplicate: true });
      const storedName = `${crypto.randomUUID()}`;
      fs.renameSync(file.path, path.join(mediaDir, storedName));
      const name = str(file.originalname, { max: 255 }) || 'upload';
      const r = db.prepare('INSERT INTO media (sha256, stored_name, mime, kind, original_name, size, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(hash, storedName, file.mimetype, kind, name, file.size, req.user.id);
      res.status(201).json({ media: mediaRow(db.prepare('SELECT * FROM media WHERE id = ?').get(Number(r.lastInsertRowid))), duplicate: false });
    } finally {
      fs.rm(file.path, { force: true }, () => {});
    }
  });

  app.get('/api/admin/media', needAdmin, (req, res) => {
    res.json(db.prepare(`SELECT md.*,
        (SELECT COUNT(*) FROM milestone_media WHERE media_id = md.id) + (SELECT COUNT(*) FROM memory_media WHERE media_id = md.id) AS uses
      FROM media md ORDER BY md.id DESC`).all().map((m) => ({ ...mediaRow(m), uses: m.uses })));
  });

  app.delete('/api/admin/media/:id', needAdmin, (req, res) => {
    const id = intId(req.params.id);
    const m = db.prepare('SELECT * FROM media WHERE id = ?').get(id);
    if (!m) throw notFound();
    db.prepare('DELETE FROM media WHERE id = ?').run(id);
    fs.rm(path.join(mediaDir, m.stored_name), { force: true }, () => {});
    res.json({ ok: true });
  });

  app.post('/api/admin/milestones/:id/media', needAdmin, (req, res) => {
    const id = intId(req.params.id);
    const mediaId = intId(req.body.media_id);
    if (!getMilestone(id) || !db.prepare('SELECT id FROM media WHERE id = ?').get(mediaId)) throw notFound();
    const pos = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM milestone_media WHERE milestone_id = ?').get(id).p;
    db.prepare(`INSERT INTO milestone_media (milestone_id, media_id, caption, position) VALUES (?, ?, ?, ?)
      ON CONFLICT(milestone_id, media_id) DO UPDATE SET caption = excluded.caption`)
      .run(id, mediaId, str(req.body.caption, { max: 300, name: 'Caption' }), pos);
    res.status(201).json({ ok: true });
  });
  app.delete('/api/admin/milestones/:id/media/:mediaId', needAdmin, (req, res) => {
    db.prepare('DELETE FROM milestone_media WHERE milestone_id = ? AND media_id = ?').run(intId(req.params.id), intId(req.params.mediaId));
    res.json({ ok: true });
  });

  // --- Our Little Memories -------------------------------------------------
  app.get('/api/memories', needUser, (req, res) => {
    const asPartner = partnerView(req);
    const rows = db.prepare(`SELECT x.*,
        (SELECT COUNT(*) FROM memory_media WHERE memory_id = x.id) AS media_count,
        (SELECT group_concat(milestone_id) FROM milestone_memories WHERE memory_id = x.id) AS chapter_ids
      FROM memories x ${asPartner ? "WHERE x.status IN ('confirmed','completed')" : ''}
      ORDER BY COALESCE(x.scheduled_at, x.created_at) DESC`).all();
    res.json(rows.map((r) => ({ ...r, chapter_ids: r.chapter_ids ? String(r.chapter_ids).split(',').map(Number) : [] })));
  });

  app.get('/api/memories/:id', needUser, (req, res) => {
    const x = memoryDetail(intId(req.params.id));
    if (!x || (partnerView(req) && !['confirmed', 'completed'].includes(x.status))) throw notFound();
    res.json(x);
  });

  app.put('/api/memories/:id/reply', needUser, (req, res) => {
    const id = intId(req.params.id);
    const x = db.prepare('SELECT status FROM memories WHERE id = ?').get(id);
    if (!x || (req.user.role === 'partner' && !['confirmed', 'completed'].includes(x.status))) throw notFound();
    if (req.user.role !== 'partner') throw new HttpError(403, 'Only she can write her reply.');
    db.prepare("UPDATE memories SET her_reply = ?, updated_at = datetime('now') WHERE id = ?")
      .run(str(req.body.text, { max: 20000, name: 'Reply' }), id);
    res.json({ ok: true });
  });

  function memoryFields(body, existing = {}) {
    const merged = { ...existing, ...body };
    let scheduled = merged.scheduled_at || null;
    if (scheduled) {
      const t = Date.parse(scheduled);
      if (Number.isNaN(t)) throw bad('Date and time is not valid.');
      scheduled = new Date(t).toISOString();
    }
    const f = {
      title: str(merged.title, { required: true, max: 160, name: 'Title' }),
      scheduled_at: scheduled,
      status: merged.status,
      invitation_letter: str(merged.invitation_letter, { max: 50000, name: 'Invitation letter' }),
      her_reply: str(merged.her_reply, { max: 20000, name: 'Her reply' }),
      activities: str(merged.activities, { max: 5000, name: 'Activities' }),
      after_letter: str(merged.after_letter, { max: 50000, name: 'After-date letter' }),
      reflection: str(merged.reflection, { max: 20000, name: 'Reflection' }),
    };
    if (!MEMORY_STATUSES.includes(f.status)) throw bad('Status must be planned, confirmed or completed.');
    if (f.status === 'confirmed' && !f.scheduled_at) throw bad('A confirmed date needs its date and time.');
    return f;
  }

  app.post('/api/admin/memories', needAdmin, (req, res) => {
    const f = memoryFields(req.body);
    const r = db.prepare(`INSERT INTO memories (title, scheduled_at, status, invitation_letter, her_reply, activities, after_letter, reflection)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(f.title, f.scheduled_at, f.status, f.invitation_letter, f.her_reply, f.activities, f.after_letter, f.reflection);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  app.put('/api/admin/memories/:id', needAdmin, (req, res) => {
    const id = intId(req.params.id);
    const x = db.prepare('SELECT * FROM memories WHERE id = ?').get(id);
    if (!x) throw notFound();
    const f = memoryFields(req.body, x);
    db.prepare(`UPDATE memories SET title=?, scheduled_at=?, status=?, invitation_letter=?, her_reply=?, activities=?, after_letter=?, reflection=?,
      updated_at=datetime('now') WHERE id=?`)
      .run(f.title, f.scheduled_at, f.status, f.invitation_letter, f.her_reply, f.activities, f.after_letter, f.reflection, id);
    res.json({ ok: true });
  });

  app.delete('/api/admin/memories/:id', needAdmin, (req, res) => {
    const r = db.prepare('DELETE FROM memories WHERE id = ?').run(intId(req.params.id));
    if (!r.changes) throw notFound();
    res.json({ ok: true });
  });

  app.post('/api/admin/memories/:id/media', needAdmin, (req, res) => {
    const id = intId(req.params.id);
    const mediaId = intId(req.body.media_id);
    if (!db.prepare('SELECT id FROM memories WHERE id = ?').get(id) || !db.prepare('SELECT id FROM media WHERE id = ?').get(mediaId)) throw notFound();
    db.prepare('INSERT OR IGNORE INTO memory_media (memory_id, media_id) VALUES (?, ?)').run(id, mediaId);
    res.status(201).json({ ok: true });
  });
  app.delete('/api/admin/memories/:id/media/:mediaId', needAdmin, (req, res) => {
    db.prepare('DELETE FROM memory_media WHERE memory_id = ? AND media_id = ?').run(intId(req.params.id), intId(req.params.mediaId));
    res.json({ ok: true });
  });

  app.post('/api/admin/milestones/:id/memories', needAdmin, (req, res) => {
    const id = intId(req.params.id);
    const memId = intId(req.body.memory_id);
    if (!getMilestone(id) || !db.prepare('SELECT id FROM memories WHERE id = ?').get(memId)) throw notFound();
    db.prepare('INSERT OR IGNORE INTO milestone_memories (milestone_id, memory_id) VALUES (?, ?)').run(id, memId);
    res.status(201).json({ ok: true });
  });
  app.delete('/api/admin/milestones/:id/memories/:memoryId', needAdmin, (req, res) => {
    db.prepare('DELETE FROM milestone_memories WHERE milestone_id = ? AND memory_id = ?').run(intId(req.params.id), intId(req.params.memoryId));
    res.json({ ok: true });
  });

  // --- static site -----------------------------------------------------------
  app.get('/js/dates.js', (req, res) => res.type('text/javascript').sendFile(path.join(ROOT, 'src', 'dates.js')));
  app.use(express.static(path.join(ROOT, 'public'), { index: 'index.html' }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // --- errors ----------------------------------------------------------------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is larger than 200 MB.' : 'Upload failed.' });
    }
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : err.message });
  });

  app.locals.db = db;
  return app;
}
