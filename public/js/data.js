// Everything the pages read or write goes through here, to Supabase.
// The privacy rules live in the database (supabase/schema.sql); this file never relies
// on hiding things in the page. "preview" only imitates her view for the administrator.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, isConfigured } from './config.js';
import { monthlyChapters, compareDates } from './dates.js';

// Read this before Supabase tidies the address: an invitation or reset email link
// arrives as "#access_token=…&type=invite" (or type=recovery).
export const arrivedVia = /[#&]type=(invite|recovery)\b/.exec(location.hash)?.[1] || null;
export const arrivedWithToken = /access_token=|error_description=/.test(location.hash);
export const linkError = /error_description=([^&]+)/.exec(location.hash)?.[1];

export const supabase = isConfigured() ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
}) : null;

export class DataError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** Unwrap a Supabase reply, turning its errors into friendly messages. */
function check({ data, error }) {
  if (error) {
    const msg = String(error.message || '');
    if (/JWT|not authenticated|session/i.test(msg)) throw new DataError('Please sign in.', 401);
    if (/row-level security|permission denied/i.test(msg)) throw new DataError('You do not have permission to do that.', 403);
    if (/end_date_check|milestones_check/i.test(msg)) throw new DataError('End date cannot be before the start date.');
    if (/memories_check/i.test(msg)) throw new DataError('A confirmed date needs its date and time.');
    if (/check constraint/i.test(msg)) throw new DataError('Please check the fields: something is missing or too long.');
    throw new DataError(msg.replace(/^.*?: /, '') || 'Something went wrong.');
  }
  return data;
}
const notFound = () => new DataError('Not found.', 404);

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------
export async function currentUser() {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return null;
  const profile = check(await supabase.from('profiles').select('id, display_name, role, email').eq('id', session.user.id).maybeSingle());
  if (!profile) return { id: session.user.id, role: 'pending', display_name: session.user.email, email: session.user.email };
  return profile;
}

export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new DataError(/invalid/i.test(error.message) ? 'Wrong email or password.' : error.message, 401);
}

export async function signOut() { await supabase.auth.signOut(); }

export async function changeMyPassword(email, current, next) {
  if (!next || next.length < 8) throw new DataError('Password must be at least 8 characters.');
  const { error } = await supabase.auth.signInWithPassword({ email, password: current });
  if (error) throw new DataError('Current password is wrong.');
  check(await supabase.auth.updateUser({ password: next }));
}

export async function setNewPassword(next) {
  if (!next || next.length < 8) throw new DataError('Password must be at least 8 characters.');
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new DataError('This email link has expired or was already used. Ask for a new one.', 401);
  check(await supabase.auth.updateUser({ password: next }));
}

export async function sendPasswordReset(email) {
  const redirectTo = location.origin + location.pathname;
  check(await supabase.auth.resetPasswordForEmail(email, { redirectTo }));
}

export async function listProfiles() {
  return check(await supabase.from('profiles').select('id, email, display_name, role, created_at').order('created_at'));
}

export async function renameProfile(id, name) {
  name = String(name || '').trim();
  if (!name) throw new DataError('Name is required.');
  check(await supabase.from('profiles').update({ display_name: name }).eq('id', id));
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export async function getStartDate() {
  const row = check(await supabase.from('settings').select('value').eq('key', 'relationship_start').maybeSingle());
  return row?.value || null;
}

export async function getSetting(key) {
  const row = check(await supabase.from('settings').select('value').eq('key', key).maybeSingle());
  return row?.value ?? null;
}

export async function setSetting(key, value) {
  check(await supabase.from('settings').upsert({ key, value }));
}

export async function setStartDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new DataError('Choose a date.');
  check(await supabase.from('settings').upsert({ key: 'relationship_start', value: date }));
}

// ---------------------------------------------------------------------------
// Media: one private copy per file, found by its fingerprint
// ---------------------------------------------------------------------------
const KINDS = { image: 'image', video: 'video', audio: 'audio' };
const MAX_BYTES = 50 * 1024 * 1024;

async function signUrls(rows) {
  const paths = [...new Set(rows.map((r) => r.path))];
  if (!paths.length) return rows;
  const signed = check(await supabase.storage.from('media').createSignedUrls(paths, 60 * 60 * 6));
  const byPath = new Map(signed.map((s) => [s.path, s.signedUrl]));
  return rows.map((r) => ({ ...r, url: byPath.get(r.path) || '' }));
}
const mediaShape = (m) => ({ id: m.id, kind: m.kind, mime: m.mime, name: m.original_name, size: m.size, path: m.path });

async function sha256(file) {
  const buf = await file.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function uploadMedia(file) {
  const kind = KINDS[(file.type || '').split('/')[0]];
  if (!kind) throw new DataError('Only photos, videos and voice recordings can be uploaded.');
  if (file.size > MAX_BYTES) throw new DataError('That file is larger than 50 MB.');
  const hash = await sha256(file);
  const existing = check(await supabase.from('media').select('*').eq('sha256', hash).maybeSingle());
  if (existing) return { media: mediaShape(existing), duplicate: true };
  const up = await supabase.storage.from('media').upload(hash, file, { contentType: file.type, upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) throw new DataError(up.error.message);
  const { data: { user } } = await supabase.auth.getUser();
  const row = check(await supabase.from('media').insert({
    sha256: hash, path: hash, mime: file.type, kind, original_name: (file.name || 'upload').slice(0, 255), size: file.size, uploaded_by: user.id,
  }).select().single());
  return { media: mediaShape(row), duplicate: false };
}

export async function listMedia() {
  const rows = check(await supabase.from('media').select('*, milestone_media(count), memory_media(count)').order('id', { ascending: false }));
  return signUrls(rows.map((m) => ({ ...mediaShape(m), uses: (m.milestone_media?.[0]?.count || 0) + (m.memory_media?.[0]?.count || 0) })));
}

export async function deleteMedia(id) {
  const m = check(await supabase.from('media').select('path').eq('id', id).maybeSingle());
  if (!m) throw notFound();
  check(await supabase.from('media').delete().eq('id', id));
  await supabase.storage.from('media').remove([m.path]);
}

// ---------------------------------------------------------------------------
// The journey
// ---------------------------------------------------------------------------
const SELECT_CHAPTER_LIST = '*, milestone_letters(letter), milestone_media(count), milestone_memories(count), reflections(count)';

/** Chapters as she sees them (asPartner) or as the administrator sees them. */
export async function journey(asPartner) {
  let rows = check(await supabase.from('milestones').select(SELECT_CHAPTER_LIST).order('position').order('id'));
  if (asPartner) rows = rows.filter((m) => m.published);
  const milestones = rows.map((m, i) => {
    const sealed = asPartner && m.status === 'upcoming';
    const letter = Array.isArray(m.milestone_letters) ? m.milestone_letters[0]?.letter : m.milestone_letters?.letter;
    return {
      id: m.id, number: i + 1, title: m.title, start_date: m.start_date, end_date: m.end_date, status: m.status,
      published: m.published, summary: m.summary, month_index: m.month_index,
      has_letter: !sealed && !!letter,
      media_count: sealed ? 0 : m.milestone_media?.[0]?.count || 0,
      memory_count: sealed ? 0 : m.milestone_memories?.[0]?.count || 0,
      reflection_count: m.reflections?.[0]?.count || 0,
    };
  });
  const [start, next, now] = await Promise.all([getStartDate(), nextConfirmed(), serverNow()]);
  return { relationship_start: start, milestones, next_activity: next, server_time: now };
}

async function nextConfirmed() {
  const rows = check(await supabase.from('memories').select('id, title, scheduled_at').eq('status', 'confirmed')
    .gt('scheduled_at', new Date().toISOString()).order('scheduled_at').limit(1));
  return rows[0] || null;
}

async function serverNow() {
  const { data, error } = await supabase.rpc('server_now');
  return error ? Date.now() : Date.parse(data);
}

const SELECT_CHAPTER = `*, milestone_letters(letter),
  milestone_media(caption, position, media(*)),
  moments(id, kind, text, created_at),
  milestone_memories(memories(*, memory_media(media(*)))),
  reflections(id, text, created_at, user_id, profiles(display_name, role))`;

export async function chapter(id, asPartner) {
  const list = await journey(asPartner);
  const summary = list.milestones.find((m) => m.id === id);
  if (!summary) throw notFound();
  const m = check(await supabase.from('milestones').select(SELECT_CHAPTER).eq('id', id).maybeSingle());
  if (!m) throw notFound();
  const sealed = asPartner && m.status === 'upcoming';
  const letterRow = Array.isArray(m.milestone_letters) ? m.milestone_letters[0] : m.milestone_letters;
  let media = (m.milestone_media || []).filter((x) => x.media).sort((a, b) => a.position - b.position)
    .map((x) => ({ ...mediaShape(x.media), caption: x.caption }));
  let memories = (m.milestone_memories || []).map((x) => x.memories).filter(Boolean)
    .filter((x) => !asPartner || ['confirmed', 'completed'].includes(x.status))
    .sort((a, b) => String(a.scheduled_at || '').localeCompare(String(b.scheduled_at || '')))
    .map((x) => ({ ...x, media: (x.memory_media || []).map((mm) => mm.media).filter(Boolean).map(mediaShape) }));
  if (sealed) { media = []; memories = []; }
  // sign every file once
  const signed = await signUrls([...media, ...memories.flatMap((x) => x.media)]);
  const urlOf = new Map(signed.map((s) => [s.path, s.url]));
  media = media.map((x) => ({ ...x, url: urlOf.get(x.path) }));
  memories = memories.map((x) => ({ ...x, media: x.media.map((y) => ({ ...y, url: urlOf.get(y.path) })) }));
  return {
    ...summary,
    sealed,
    letter: sealed ? '' : letterRow?.letter || '',
    media,
    moments: sealed ? [] : (m.moments || []).sort((a, b) => a.id - b.id),
    memories,
    reflections: (m.reflections || []).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((r) => ({ id: r.id, text: r.text, created_at: r.created_at, user_id: r.user_id, author: r.profiles?.display_name || '', author_role: r.profiles?.role })),
  };
}

export async function addReflection(milestoneId, text) {
  text = String(text || '').trim();
  if (!text) throw new DataError('Write something first.');
  check(await supabase.from('reflections').insert({ milestone_id: milestoneId, text }));
}

export async function deleteReflection(id) {
  const rows = check(await supabase.from('reflections').delete().eq('id', id).select('id'));
  if (!rows.length) throw new DataError('You can only remove your own reflections.', 403);
}

// ---------------------------------------------------------------------------
// Admin: chapters
// ---------------------------------------------------------------------------
export async function getMilestone(id) {
  const m = check(await supabase.from('milestones').select('*, milestone_letters(letter)').eq('id', id).maybeSingle());
  if (!m) throw notFound();
  const letterRow = Array.isArray(m.milestone_letters) ? m.milestone_letters[0] : m.milestone_letters;
  return { ...m, letter: letterRow?.letter || '' };
}

function milestoneFields(f) {
  const title = String(f.title || '').trim();
  if (!title) throw new DataError('Title is required.');
  if (!f.start_date) throw new DataError('Start date is required.');
  if (f.end_date && compareDates(f.end_date, f.start_date) < 0) throw new DataError('End date cannot be before the start date.');
  return { title, start_date: f.start_date, end_date: f.end_date || null, status: f.status, published: !!f.published,
    summary: String(f.summary || '').trim(), updated_at: new Date().toISOString() };
}

export async function saveMilestone(id, f) {
  const fields = milestoneFields(f);
  let rowId = id;
  if (!id) {
    const last = check(await supabase.from('milestones').select('position').order('position', { ascending: false }).limit(1));
    rowId = check(await supabase.from('milestones').insert({ ...fields, position: (last[0]?.position || 0) + 1 }).select('id').single()).id;
  } else {
    check(await supabase.from('milestones').update(fields).eq('id', id));
  }
  check(await supabase.from('milestone_letters').upsert({ milestone_id: rowId, letter: String(f.letter || '') }));
  return rowId;
}

export async function setPublished(id, published) {
  check(await supabase.from('milestones').update({ published }).eq('id', id));
}

export async function deleteMilestone(id) {
  check(await supabase.from('milestones').delete().eq('id', id));
}

export async function reorder(ids) {
  check(await supabase.rpc('reorder_milestones', { ids }));
}

export async function sortByDate() {
  const rows = check(await supabase.from('milestones').select('id, start_date, end_date, position'));
  rows.sort((a, b) => a.start_date.localeCompare(b.start_date) || String(a.end_date || a.start_date).localeCompare(String(b.end_date || b.start_date)) || a.position - b.position);
  await reorder(rows.map((r) => r.id));
}

export async function generateMonthly(throughMonth, today) {
  const start = await getStartDate();
  if (!start) throw new DataError('Set the official relationship start date first.');
  if (!Number.isInteger(throughMonth) || throughMonth < 1 || throughMonth > 600) throw new DataError('Choose how many months to create (1 to 600).');
  const existing = new Set(check(await supabase.from('milestones').select('month_index').not('month_index', 'is', null)).map((r) => r.month_index));
  const todo = monthlyChapters(start, throughMonth, today).filter((c) => !existing.has(c.monthIndex));
  if (todo.length) {
    const last = check(await supabase.from('milestones').select('position').order('position', { ascending: false }).limit(1));
    let pos = (last[0]?.position || 0) + 1;
    const created = check(await supabase.from('milestones').upsert(todo.map((c) => ({
      position: pos++, title: c.title, start_date: c.startDate, end_date: c.endDate, status: c.status, published: false, month_index: c.monthIndex,
    })), { onConflict: 'month_index', ignoreDuplicates: true }).select('id'));
    return { created: created.length, skipped: throughMonth - created.length };
  }
  return { created: 0, skipped: throughMonth };
}

export async function addMoment(milestoneId, kind, text) {
  text = String(text || '').trim();
  if (!text) throw new DataError('Write something first.');
  check(await supabase.from('moments').insert({ milestone_id: milestoneId, kind, text }));
}
export async function deleteMoment(id) { check(await supabase.from('moments').delete().eq('id', id)); }

export async function attachMediaToChapter(milestoneId, mediaId, caption) {
  const last = check(await supabase.from('milestone_media').select('position').eq('milestone_id', milestoneId).order('position', { ascending: false }).limit(1));
  check(await supabase.from('milestone_media').upsert({ milestone_id: milestoneId, media_id: mediaId, caption: String(caption || '').trim(), position: (last[0]?.position || 0) + 1 }));
}
export async function detachMediaFromChapter(milestoneId, mediaId) {
  check(await supabase.from('milestone_media').delete().eq('milestone_id', milestoneId).eq('media_id', mediaId));
}
export async function attachMemoryToChapter(milestoneId, memoryId) {
  check(await supabase.from('milestone_memories').upsert({ milestone_id: milestoneId, memory_id: memoryId }, { ignoreDuplicates: true }));
}
export async function detachMemoryFromChapter(milestoneId, memoryId) {
  check(await supabase.from('milestone_memories').delete().eq('milestone_id', milestoneId).eq('memory_id', memoryId));
}

// ---------------------------------------------------------------------------
// Our Little Memories
// ---------------------------------------------------------------------------
export async function listMemories(asPartner) {
  let rows = check(await supabase.from('memories').select('*, memory_media(count), milestone_memories(milestone_id)'));
  if (asPartner) rows = rows.filter((x) => ['confirmed', 'completed'].includes(x.status));
  rows.sort((a, b) => String(b.scheduled_at || b.created_at).localeCompare(String(a.scheduled_at || a.created_at)));
  return rows.map((x) => ({ ...x, media_count: x.memory_media?.[0]?.count || 0, chapter_ids: (x.milestone_memories || []).map((c) => c.milestone_id) }));
}

export async function getMemory(id, asPartner) {
  const x = check(await supabase.from('memories').select('*, memory_media(media(*))').eq('id', id).maybeSingle());
  if (!x || (asPartner && !['confirmed', 'completed'].includes(x.status))) throw notFound();
  const media = await signUrls((x.memory_media || []).map((m) => m.media).filter(Boolean).map(mediaShape));
  return { ...x, media };
}

export async function saveMemory(id, f) {
  const title = String(f.title || '').trim();
  if (!title) throw new DataError('Title is required.');
  if (f.status === 'confirmed' && !f.scheduled_at) throw new DataError('A confirmed date needs its date and time.');
  const fields = {
    title, scheduled_at: f.scheduled_at || null, status: f.status,
    invitation_letter: f.invitation_letter || '', her_reply: f.her_reply || '', activities: f.activities || '',
    after_letter: f.after_letter || '', reflection: f.reflection || '', updated_at: new Date().toISOString(),
  };
  if (id) { check(await supabase.from('memories').update(fields).eq('id', id)); return id; }
  return check(await supabase.from('memories').insert(fields).select('id').single()).id;
}

export async function deleteMemory(id) { check(await supabase.from('memories').delete().eq('id', id)); }

export async function attachMediaToMemory(memoryId, mediaId) {
  check(await supabase.from('memory_media').upsert({ memory_id: memoryId, media_id: mediaId }, { ignoreDuplicates: true }));
}
export async function detachMediaFromMemory(memoryId, mediaId) {
  check(await supabase.from('memory_media').delete().eq('memory_id', memoryId).eq('media_id', mediaId));
}

export async function setHerReply(memoryId, text) {
  check(await supabase.rpc('set_her_reply', { p_memory: memoryId, p_text: text }));
}
