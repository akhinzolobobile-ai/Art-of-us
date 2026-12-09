import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';

// Throwaway test accounts; generated fresh on every run, never real passwords.
const ADMIN_PW = `test-${crypto.randomBytes(6).toString('hex')}`;
const PARTNER_PW = `test-${crypto.randomBytes(6).toString('hex')}`;
const TODAY = '2025-03-15';

let server, base, dir, app;

class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body, { csrf = true } = {}) {
    const headers = {};
    if (csrf) headers['X-Requested-With'] = 'art-of-us';
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.arrayBuffer();
    return { status: res.status, data };
  }
  get(u) { return this.req('GET', u); }
  post(u, b, o) { return this.req('POST', u, b, o); }
  put(u, b) { return this.req('PUT', u, b); }
  del(u) { return this.req('DELETE', u); }
}

const admin = new Client();
const partner = new Client();
const stranger = new Client();

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const pngForm = (name = 'photo.png', bytes = PNG) => {
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type: 'image/png' }), name);
  return fd;
};

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aou-test-'));
  app = createApp({ dbFile: path.join(dir, 'test.db'), mediaDir: path.join(dir, 'media'), today: () => TODAY });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  app.locals.db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('first-time setup creates the administrator only once', async () => {
  assert.equal((await stranger.get('/api/session')).data.needsSetup, true);
  const r = await admin.post('/api/setup', { username: 'him', display_name: 'Him', password: ADMIN_PW });
  assert.equal(r.status, 201);
  assert.equal((await admin.get('/api/session')).data.user.role, 'admin');
  const again = await stranger.post('/api/setup', { username: 'x', display_name: 'X', password: 'whatever123' });
  assert.equal(again.status, 409);
});

test('changes without the site header are refused', async () => {
  const r = await admin.post('/api/admin/milestones', { title: 'X', start_date: '2025-01-01', status: 'completed' }, { csrf: false });
  assert.equal(r.status, 403);
});

test('admin creates her account; she can sign in; wrong passwords fail', async () => {
  assert.equal((await admin.post('/api/admin/partner', { username: 'her', display_name: 'Her', password: PARTNER_PW })).status, 201);
  assert.equal((await partner.post('/api/login', { username: 'her', password: 'wrong-password' })).status, 401);
  assert.equal((await partner.post('/api/login', { username: 'her', password: PARTNER_PW })).status, 200);
  assert.equal((await partner.get('/api/session')).data.user.role, 'partner');
});

test('strangers and her account cannot use admin features', async () => {
  assert.equal((await stranger.get('/api/journey')).status, 401);
  for (const [m, u, b] of [
    ['post', '/api/admin/milestones', { title: 'X', start_date: '2025-01-01', status: 'completed' }],
    ['get', '/api/admin/media'], ['get', '/api/admin/users'], ['put', '/api/admin/settings', { relationship_start: '2025-01-01' }],
    ['post', '/api/admin/milestones/generate', { through_month: 3 }], ['post', '/api/admin/memories', { title: 'x', status: 'planned' }],
  ]) {
    const r = await partner[m](u, b);
    assert.equal(r.status, 403, `${m} ${u}`);
  }
  assert.equal((await partner.post('/api/admin/media', pngForm())).status, 403);
});

test('monthly generation uses the start date, handles short months and never duplicates', async () => {
  assert.equal((await admin.post('/api/admin/milestones/generate', { through_month: 3 })).status, 400); // no start date yet
  assert.equal((await admin.put('/api/admin/settings', { relationship_start: '2025-02-30' })).status, 400);
  assert.equal((await admin.put('/api/admin/settings', { relationship_start: '2025-01-31' })).status, 200);
  const r = await admin.post('/api/admin/milestones/generate', { through_month: 3 });
  assert.deepEqual(r.data, { created: 3, skipped: 0 });
  const r2 = await admin.post('/api/admin/milestones/generate', { through_month: 4 });
  assert.deepEqual(r2.data, { created: 1, skipped: 3 });
  const j = (await admin.get('/api/journey')).data;
  assert.deepEqual(j.milestones.map((m) => [m.number, m.title, m.start_date, m.end_date, m.status, m.published]), [
    [1, 'Our First Month', '2025-01-31', '2025-02-28', 'completed', false],
    [2, 'Our Second Month', '2025-02-28', '2025-03-31', 'current', false],
    [3, 'Our Third Month', '2025-03-31', '2025-04-30', 'upcoming', false],
    [4, 'Our Fourth Month', '2025-04-30', '2025-05-31', 'upcoming', false],
  ]);
});

let talking, firstDate;
test('create, edit, validate, reorder and delete chapters', async () => {
  talking = (await admin.post('/api/admin/milestones', { title: 'The Talking Stage', start_date: '2024-12-01', end_date: '2025-01-30', status: 'completed', published: true, letter: 'Dear you' })).data.id;
  firstDate = (await admin.post('/api/admin/milestones', { title: 'Our First Date', start_date: '2025-02-14', status: 'completed', published: true })).data.id;
  assert.equal((await admin.post('/api/admin/milestones', { title: '', start_date: '2025-01-01', status: 'completed' })).status, 400);
  assert.equal((await admin.post('/api/admin/milestones', { title: 'X', start_date: '2025-02-01', end_date: '2025-01-01', status: 'completed' })).status, 400);
  assert.equal((await admin.post('/api/admin/milestones', { title: 'X', start_date: '2025-01-01', status: 'old' })).status, 400);

  assert.equal((await admin.put(`/api/admin/milestones/${firstDate}`, { summary: 'Roses and nerves' })).status, 200);
  assert.equal((await admin.get(`/api/admin/milestones/${firstDate}`)).data.summary, 'Roses and nerves');

  assert.equal((await admin.post('/api/admin/milestones/sort-by-date')).status, 200);
  let titles = (await admin.get('/api/journey')).data.milestones.map((m) => m.title);
  assert.deepEqual(titles, ['The Talking Stage', 'Our First Month', 'Our First Date', 'Our Second Month', 'Our Third Month', 'Our Fourth Month']);

  const ids = (await admin.get('/api/journey')).data.milestones.map((m) => m.id);
  const swapped = [ids[1], ids[0], ...ids.slice(2)];
  assert.equal((await admin.put('/api/admin/milestones-order', { ids: swapped })).status, 200);
  titles = (await admin.get('/api/journey')).data.milestones.map((m) => m.title);
  assert.equal(titles[0], 'Our First Month');
  assert.equal((await admin.put('/api/admin/milestones-order', { ids: ids.slice(1) })).status, 400);

  const tmp = (await admin.post('/api/admin/milestones', { title: 'Temp', start_date: '2025-01-01', status: 'upcoming' })).data.id;
  assert.equal((await admin.del(`/api/admin/milestones/${tmp}`)).status, 200);
  assert.equal((await admin.get(`/api/admin/milestones/${tmp}`)).status, 404);
});

test('she only sees published chapters, numbered in order', async () => {
  const j = (await partner.get('/api/journey')).data;
  assert.deepEqual(j.milestones.map((m) => [m.number, m.title]), [[1, 'The Talking Stage'], [2, 'Our First Date']]);
  const hidden = (await admin.get('/api/journey')).data.milestones.find((m) => !m.published);
  assert.equal((await partner.get(`/api/milestones/${hidden.id}`)).status, 404);
  // the admin preview shows exactly the same list
  const pv = (await admin.get('/api/journey?preview=partner')).data;
  assert.deepEqual(pv.milestones.map((m) => m.title), j.milestones.map((m) => m.title));
  assert.equal(pv.viewer.preview, true);
});

test('upcoming chapters stay sealed for her', async () => {
  const id = (await admin.post('/api/admin/milestones', { title: 'Future Chapters', start_date: '2026-06-01', status: 'upcoming', published: true, letter: 'Secret' })).data.id;
  await admin.post(`/api/admin/milestones/${id}/moments`, { kind: 'moment', text: 'Not yet' });
  const c = (await partner.get(`/api/milestones/${id}`)).data;
  assert.equal(c.sealed, true);
  assert.equal(c.letter, '');
  assert.deepEqual(c.moments, []);
  const a = (await admin.get(`/api/milestones/${id}`)).data;
  assert.equal(a.sealed, false);
  assert.equal(a.letter, 'Secret');
});

let photoId;
test('uploads are private, typed and never stored twice', async () => {
  const up = await admin.post('/api/admin/media', pngForm('first.png'));
  assert.equal(up.status, 201);
  assert.equal(up.data.duplicate, false);
  photoId = up.data.media.id;
  const dup = await admin.post('/api/admin/media', pngForm('same-picture-renamed.png'));
  assert.equal(dup.data.duplicate, true);
  assert.equal(dup.data.media.id, photoId);
  assert.equal(fs.readdirSync(path.join(dir, 'media')).filter((f) => !f.startsWith('.')).length, 1);

  const fd = new FormData();
  fd.append('file', new Blob(['<script>'], { type: 'text/html' }), 'x.html');
  assert.equal((await admin.post('/api/admin/media', fd)).status, 400);

  assert.equal((await stranger.get(`/media/${photoId}`)).status, 401);
  assert.equal((await partner.get(`/media/${photoId}`)).status, 404); // not in any of her chapters yet
  assert.equal((await admin.get(`/media/${photoId}`)).status, 200);

  await admin.post(`/api/admin/milestones/${firstDate}/media`, { media_id: photoId, caption: 'Us' });
  const r = await partner.get(`/media/${photoId}`);
  assert.equal(r.status, 200);
  assert.equal(Buffer.from(r.data).equals(PNG), true);
  const c = (await partner.get(`/api/milestones/${firstDate}`)).data;
  assert.deepEqual(c.media.map((m) => [m.id, m.caption, m.kind]), [[photoId, 'Us', 'image']]);
});

let memId;
test('memories attach to chapters and keep invitations, replies and letters', async () => {
  memId = (await admin.post('/api/admin/memories', {
    title: 'Dinner by the sea', status: 'completed', scheduled_at: '2025-02-14T18:30:00+02:00',
    invitation_letter: 'Will you join me?', activities: 'Dinner, a walk', after_letter: 'Thank you', reflection: 'Perfect',
  })).data.id;
  await admin.post(`/api/admin/memories/${memId}/media`, { media_id: photoId }); // same file, reused
  assert.equal((await admin.post(`/api/admin/milestones/${firstDate}/memories`, { memory_id: memId })).status, 201);
  const c = (await partner.get(`/api/milestones/${firstDate}`)).data;
  assert.equal(c.memories.length, 1);
  assert.equal(c.memories[0].invitation_letter, 'Will you join me?');
  assert.equal(c.memories[0].scheduled_at, '2025-02-14T16:30:00.000Z');
  assert.equal(c.memories[0].media[0].id, photoId);

  assert.equal((await partner.put(`/api/memories/${memId}/reply`, { text: 'Yes, always.' })).status, 200);
  assert.equal((await admin.get(`/api/memories/${memId}`)).data.her_reply, 'Yes, always.');
  assert.equal((await admin.put(`/api/memories/${memId}/reply`, { text: 'not mine' })).status, 403);

  const planned = (await admin.post('/api/admin/memories', { title: 'Surprise', status: 'planned' })).data.id;
  assert.equal((await partner.get(`/api/memories/${planned}`)).status, 404);
  assert.equal((await partner.get('/api/memories')).data.some((x) => x.id === planned), false);
  assert.equal((await admin.post('/api/admin/memories', { title: 'No time', status: 'confirmed' })).status, 400);
});

test('the countdown targets the earliest confirmed future date', async () => {
  const soon = new Date(Date.now() + 3 * 86400000).toISOString();
  const later = new Date(Date.now() + 9 * 86400000).toISOString();
  const past = new Date(Date.now() - 86400000).toISOString();
  await admin.post('/api/admin/memories', { title: 'Later', status: 'confirmed', scheduled_at: later });
  await admin.post('/api/admin/memories', { title: 'Soon', status: 'confirmed', scheduled_at: soon });
  await admin.post('/api/admin/memories', { title: 'Past', status: 'confirmed', scheduled_at: past });
  await admin.post('/api/admin/memories', { title: 'Only planned', status: 'planned', scheduled_at: new Date(Date.now() + 86400000).toISOString() });
  const j = (await partner.get('/api/journey')).data;
  assert.equal(j.next_activity.title, 'Soon');
  assert.equal(j.next_activity.scheduled_at, soon);
  assert.ok(Math.abs(j.server_time - Date.now()) < 5000);
});

test('she can add and remove her own reflections, not his', async () => {
  const r = await partner.post(`/api/milestones/${firstDate}/reflections`, { text: 'I was so nervous' });
  assert.equal(r.status, 201);
  const his = (await admin.post(`/api/milestones/${firstDate}/reflections`, { text: 'So was I' })).data.id;
  assert.equal((await partner.del(`/api/reflections/${his}`)).status, 403);
  assert.equal((await partner.del(`/api/reflections/${r.data.id}`)).status, 200);
  const hidden = (await admin.get('/api/journey')).data.milestones.find((m) => !m.published);
  assert.equal((await partner.post(`/api/milestones/${hidden.id}/reflections`, { text: 'x' })).status, 404);
});

test('deleting a chapter keeps the shared photo for the memory that uses it', async () => {
  assert.equal((await admin.del(`/api/admin/milestones/${firstDate}`)).status, 200);
  assert.equal((await admin.get(`/media/${photoId}`)).status, 200);
  assert.equal((await partner.get(`/media/${photoId}`)).status, 200); // still visible through the completed memory
});

test('resetting her password signs her out', async () => {
  const pw2 = `test-${crypto.randomBytes(6).toString('hex')}`;
  assert.equal((await admin.put('/api/admin/partner/password', { password: pw2 })).status, 200);
  assert.equal((await partner.get('/api/journey')).status, 401);
  assert.equal((await partner.post('/api/login', { username: 'her', password: pw2 })).status, 200);
});
