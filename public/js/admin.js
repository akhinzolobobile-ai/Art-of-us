import { el, icon, api, toast, field, dateRange, niceDateTime, toLocalInput, fromLocalInput, todayISO, STATUS_LABEL, ask } from './ui.js';
import { monthsCompleted } from '/js/dates.js';
import { invalidateJourney, startPreview } from './main.js';

export async function renderAdmin(root, parts) {
  invalidateJourney();
  const tab = parts[0] || 'chapters';
  const tabs = [['chapters', '#/admin', 'Chapters'], ['memories', '#/admin/memories', 'Memories'], ['media', '#/admin/media', 'Photos & media'], ['settings', '#/admin/settings', 'Settings']];
  const activeTab = tab === 'chapter' ? 'chapters' : tab === 'memory' ? 'memories' : tab;
  const head = el('div', {},
    el('header', { class: 'journey-title' }, el('h1', { text: 'Our Love Journey' }), el('p', { text: 'Administrator' })),
    el('div', { class: 'row', style: 'margin-bottom:20px' },
      el('nav', { class: 'admin-tabs', style: 'margin:0', 'aria-label': 'Admin sections' },
        tabs.map(([key, href, label]) => el('a', { href, class: key === activeTab ? 'active' : null, text: label }))),
      el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'btn ghost', text: 'Preview her view', onclick: () => startPreview('#/journey') })),
  );
  const body = el('div');
  root.replaceChildren(head, body);

  if (tab === 'chapter') return chapterEditor(body, parts[1]);
  if (tab === 'memory') return memoryEditor(body, parts[1]);
  if (tab === 'memories') return memoriesTab(body);
  if (tab === 'media') return mediaTab(body);
  if (tab === 'settings') return settingsTab(body);
  return chaptersTab(body);
}

const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
async function run(fn, okMsg) {
  try {
    const r = await fn();
    if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg);
    return r;
  } catch (e) { toast(e.message, true); throw e; }
}
const quiet = (p) => p.catch(() => {});

// ---------------------------------------------------------------------------
// Chapters
// ---------------------------------------------------------------------------
async function chaptersTab(body) {
  const [journey, settings] = await Promise.all([api('GET', '/api/journey'), api('GET', '/api/settings')]);
  const start = settings.relationship_start;
  const list = journey.milestones;

  // Monthly generator
  const gen = el('section', { class: 'panel' }, el('h2', { text: 'Monthly chapters' }));
  if (!start) {
    gen.append(el('p', { class: 'muted', text: 'Set the official relationship start date first.' }), el('a', { class: 'btn ghost', href: '#/admin/settings', text: 'Go to settings' }));
  } else {
    const done = monthsCompleted(start, todayISO());
    const through = el('input', { type: 'number', min: 1, max: 600, value: String(Math.max(1, done + 1)), style: 'max-width:120px' });
    gen.append(
      el('p', { class: 'muted', text: `Counted from ${dateRange(start)}. Each month runs from one monthly date to the next; short months and leap years are handled. Existing monthly chapters are never duplicated. New ones start hidden from her.` }),
      el('form', { class: 'row', onsubmit: async (e) => {
        e.preventDefault();
        await quiet(run(() => api('POST', '/api/admin/milestones/generate', { through_month: Number(through.value) }),
          (r) => `Created ${r.created} chapter${r.created === 1 ? '' : 's'}${r.skipped ? `, ${r.skipped} already existed` : ''}.`));
        rerender();
      } }, el('label', { class: 'check' }, 'Create months 1 to ', through), el('button', { class: 'btn', type: 'submit', text: 'Create monthly chapters' })),
    );
  }

  // List
  const listBox = el('section', { class: 'panel' },
    el('div', { class: 'row', style: 'margin-bottom:12px' },
      el('h2', { text: 'All chapters', style: 'margin:0' }), el('span', { class: 'spacer' }),
      list.length > 1 ? el('button', { type: 'button', class: 'btn small ghost', text: 'Sort by date', onclick: async () => {
        await quiet(run(() => api('POST', '/api/admin/milestones/sort-by-date'), 'Sorted by date.'));
        rerender();
      } }) : null,
      el('a', { class: 'btn small', href: '#/admin/chapter/new', text: 'New chapter' })));
  if (!list.length) listBox.append(el('p', { class: 'muted', text: 'No chapters yet.' }));
  const ids = list.map((m) => m.id);
  const move = async (i, dir) => {
    const next = [...ids];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    await quiet(run(() => api('PUT', '/api/admin/milestones-order', { ids: next })));
    rerender();
  };
  listBox.append(el('ol', { class: 'mlist' }, list.map((m, i) => el('li', { class: 'mrow' },
    el('div', { class: 'num' }, icon('heart'), el('span', { text: String(m.number) })),
    el('div', {},
      el('div', { class: 't', text: m.title }),
      el('div', { class: 'd' }, dateRange(m.start_date, m.end_date), ' ',
        el('span', { class: `pill ${m.status}`, text: STATUS_LABEL[m.status] }), ' ',
        m.published ? el('span', { class: 'pill completed', text: 'Visible to her' }) : el('span', { class: 'pill draft', text: 'Hidden' }))),
    el('div', { class: 'acts' },
      el('button', { type: 'button', class: 'icon-btn', 'aria-label': `Move ${m.title} up`, text: '↑', disabled: i === 0, onclick: () => move(i, -1) }),
      el('button', { type: 'button', class: 'icon-btn', 'aria-label': `Move ${m.title} down`, text: '↓', disabled: i === list.length - 1, onclick: () => move(i, 1) }),
      el('button', { type: 'button', class: 'btn small ghost', text: m.published ? 'Hide' : 'Publish', onclick: async () => {
        await quiet(run(() => api('PUT', `/api/admin/milestones/${m.id}`, { published: !m.published }), m.published ? 'Hidden from her.' : 'Published for her.'));
        rerender();
      } }),
      el('a', { class: 'btn small ghost', href: `#/admin/chapter/${m.id}`, text: 'Edit' }),
      el('button', { type: 'button', class: 'btn small danger', text: 'Delete', onclick: async () => {
        if (!ask(`Delete “${m.title}”? Its letter, moments and reflections are removed. Photos stay in the media library.`)) return;
        await quiet(run(() => api('DELETE', `/api/admin/milestones/${m.id}`), 'Chapter deleted.'));
        rerender();
      } }),
    ),
  ))));
  body.replaceChildren(gen, listBox);
}

async function chapterEditor(body, idParam) {
  const isNew = idParam === 'new';
  const m = isNew ? { title: '', start_date: '', end_date: '', status: 'upcoming', published: 0, summary: '', letter: '' }
    : await api('GET', `/api/admin/milestones/${Number(idParam)}`);

  const title = el('input', { type: 'text', value: m.title, required: true, maxlength: 120, placeholder: 'e.g. Our First Date' });
  const startD = el('input', { type: 'date', value: m.start_date, required: true });
  const endD = el('input', { type: 'date', value: m.end_date || '' });
  const status = el('select', {}, ['completed', 'current', 'upcoming'].map((s) => el('option', { value: s, text: STATUS_LABEL[s] === 'Now' ? 'Current' : STATUS_LABEL[s] })));
  status.value = m.status;
  const published = el('input', { type: 'checkbox', checked: !!m.published });
  const summary = el('input', { type: 'text', value: m.summary, maxlength: 500, placeholder: 'A short line shown on the card' });
  const letter = el('textarea', { class: 'letter-input', maxlength: 50000, placeholder: 'My love, …' });
  letter.value = m.letter;

  const form = el('form', { class: 'panel', onsubmit: async (e) => {
    e.preventDefault();
    const payload = { title: title.value, start_date: startD.value, end_date: endD.value || null, status: status.value,
      published: published.checked, summary: summary.value, letter: letter.value };
    if (isNew) {
      const r = await quiet(run(() => api('POST', '/api/admin/milestones', payload), 'Chapter created.'));
      if (r) location.hash = `#/admin/chapter/${r.id}`;
    } else {
      await quiet(run(() => api('PUT', `/api/admin/milestones/${m.id}`, payload), 'Saved.'));
    }
  } },
  el('div', { class: 'row', style: 'margin-bottom:10px' },
    el('a', { href: '#/admin', text: '← All chapters' }), el('span', { class: 'spacer' }),
    !isNew ? el('button', { type: 'button', class: 'btn small ghost', text: 'Preview as her', onclick: () => startPreview(`#/chapter/${m.id}`) }) : null),
  el('h2', { text: isNew ? 'New chapter' : 'Edit chapter' }),
  field('Title', title),
  el('div', { class: 'grid2' }, field('Start date', startD), field('End date (optional)', endD)),
  el('div', { class: 'grid2' }, field('Status', status), el('div', { class: 'field', style: 'padding-top:30px' }, el('label', { class: 'check' }, published, 'Visible to her'))),
  field('Short line on the card (optional)', summary),
  field('Chapter letter', letter),
  el('div', { class: 'row' }, el('button', { class: 'btn', type: 'submit', text: isNew ? 'Create chapter' : 'Save chapter' }),
    !isNew ? el('button', { type: 'button', class: 'btn danger', text: 'Delete chapter', onclick: async () => {
      if (!ask(`Delete “${m.title}”? Photos stay in the media library.`)) return;
      await quiet(run(() => api('DELETE', `/api/admin/milestones/${m.id}`), 'Chapter deleted.'));
      location.hash = '#/admin';
    } }) : null),
  );
  body.replaceChildren(form);
  if (isNew) return;

  const chapter = await api('GET', `/api/milestones/${m.id}`);
  const [library, memories] = await Promise.all([api('GET', '/api/admin/media'), api('GET', '/api/memories')]);
  const refresh = () => chapterEditor(body, idParam);

  // media
  const caption = el('input', { type: 'text', maxlength: 300, placeholder: 'Caption (optional)' });
  const attach = async (mediaId) => {
    await quiet(run(() => api('POST', `/api/admin/milestones/${m.id}/media`, { media_id: mediaId, caption: caption.value }), 'Added to this chapter.'));
    refresh();
  };
  const mediaSec = el('section', { class: 'panel' }, el('h2', { text: 'Photos, videos & voice recordings' }),
    field('Caption for the next item', caption),
    uploader(attach),
    libraryPicker(library.filter((x) => !chapter.media.some((c) => c.id === x.id)), attach),
    chapter.media.length ? el('div', { class: 'media-grid', style: 'margin-top:16px' }, chapter.media.map((x) => mediaTile(x, [
      x.caption ? el('div', { text: x.caption }) : null,
      el('button', { type: 'button', class: 'btn small danger', text: 'Remove', onclick: async () => {
        await quiet(run(() => api('DELETE', `/api/admin/milestones/${m.id}/media/${x.id}`), 'Removed from this chapter.'));
        refresh();
      } })]))) : el('p', { class: 'muted', text: 'Nothing added yet.' }),
  );

  // moments & messages
  const kind = el('select', {}, el('option', { value: 'moment', text: 'Memorable moment' }), el('option', { value: 'message', text: 'Special message' }));
  const mtext = el('textarea', { maxlength: 5000, required: true });
  const momentsSec = el('section', { class: 'panel' }, el('h2', { text: 'Moments & special messages' }),
    el('form', { onsubmit: async (e) => {
      e.preventDefault();
      await quiet(run(() => api('POST', `/api/admin/milestones/${m.id}/moments`, { kind: kind.value, text: mtext.value }), 'Added.'));
      refresh();
    } }, field('Type', kind), field('Text', mtext), el('button', { class: 'btn', type: 'submit', text: 'Add' })),
    el('div', { class: 'notes', style: 'margin-top:14px' }, chapter.moments.map((x) => el('div', { class: `note ${x.kind}` }, x.text,
      el('span', { class: 'by' }, x.kind === 'message' ? 'Special message · ' : 'Moment · ',
        el('button', { type: 'button', class: 'link', text: 'Remove', onclick: async () => {
          await quiet(run(() => api('DELETE', `/api/admin/moments/${x.id}`), 'Removed.'));
          refresh();
        } }))))),
  );

  // memories
  const attachedIds = new Set(chapter.memories.map((x) => x.id));
  const pick = el('select', {}, el('option', { value: '', text: 'Choose a memory…' }),
    memories.filter((x) => !attachedIds.has(x.id)).map((x) => el('option', { value: String(x.id), text: `${x.title}${x.scheduled_at ? ` · ${niceDateTime(x.scheduled_at)}` : ''}` })));
  const memSec = el('section', { class: 'panel' }, el('h2', { text: 'Dates from Our Little Memories' }),
    memories.length ? el('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault();
      if (!pick.value) return;
      await quiet(run(() => api('POST', `/api/admin/milestones/${m.id}/memories`, { memory_id: Number(pick.value) }), 'Memory attached.'));
      refresh();
    } }, el('div', { style: 'flex:1;min-width:220px' }, pick), el('button', { class: 'btn', type: 'submit', text: 'Attach' }))
      : el('p', { class: 'muted' }, 'No memories saved yet. ', el('a', { href: '#/admin/memory/new', text: 'Add one' })),
    el('ul', { class: 'mlist', style: 'margin-top:12px' }, chapter.memories.map((x) => el('li', { class: 'mrow' },
      el('div', { class: 'num' }, icon('heart')),
      el('div', {}, el('div', { class: 't', text: x.title }), el('div', { class: 'd', text: x.scheduled_at ? niceDateTime(x.scheduled_at) : '' })),
      el('div', { class: 'acts' },
        el('a', { class: 'btn small ghost', href: `#/admin/memory/${x.id}`, text: 'Edit' }),
        el('button', { type: 'button', class: 'btn small danger', text: 'Detach', onclick: async () => {
          await quiet(run(() => api('DELETE', `/api/admin/milestones/${m.id}/memories/${x.id}`), 'Detached.'));
          refresh();
        } }))))),
  );

  body.append(el('div', { class: 'split', style: 'margin-top:20px' }, mediaSec, el('div', {}, momentsSec, memSec)));
}

// ---------------------------------------------------------------------------
// Media helpers
// ---------------------------------------------------------------------------
async function uploadFile(file) {
  const fd = new FormData();
  fd.append('file', file);
  const r = await api('POST', '/api/admin/media', fd);
  if (r.duplicate) toast('This file was already in the library, so it was reused.');
  return r.media;
}

/** Upload button plus an in-browser voice recorder (only shown where the browser supports recording). */
function uploader(onMedia) {
  const status = el('span', { class: 'muted' });
  const input = el('input', { type: 'file', accept: 'image/*,video/*,audio/*', multiple: true, 'aria-label': 'Upload photos, videos or voice recordings' });
  input.addEventListener('change', async () => {
    const files = [...input.files];
    for (const [i, f] of files.entries()) {
      status.textContent = `Uploading ${i + 1} of ${files.length}…`;
      try { const media = await uploadFile(f); await onMedia(media.id); } catch (e) { toast(e.message, true); }
    }
    status.textContent = '';
    input.value = '';
  });
  // The real file input sits invisibly over the button, so the whole button opens it.
  input.style.cssText = 'position:absolute;inset:0;opacity:0;cursor:pointer;width:100%';
  const box = el('div', { class: 'row', style: 'margin-bottom:12px' },
    el('label', { class: 'btn ghost', style: 'position:relative;overflow:hidden' }, 'Upload files', input), status);

  if (window.MediaRecorder && navigator.mediaDevices?.getUserMedia) {
    let rec = null; let chunks = [];
    const btn = el('button', { type: 'button', class: 'btn ghost', text: 'Record a voice note' });
    btn.addEventListener('click', async () => {
      if (rec) { rec.stop(); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
        rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
        chunks = [];
        rec.ondataavailable = (e) => chunks.push(e.data);
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const mime = (rec.mimeType || 'audio/webm').split(';')[0];
          rec = null;
          btn.textContent = 'Record a voice note';
          btn.classList.remove('recording');
          const ext = mime.split('/')[1] || 'webm';
          const file = new File(chunks, `voice-note-${new Date().toISOString().slice(0, 16).replace(':', '')}.${ext}`, { type: mime });
          status.textContent = 'Saving voice note…';
          try { const media = await uploadFile(file); await onMedia(media.id); } catch (e) { toast(e.message, true); }
          status.textContent = '';
        };
        rec.start();
        btn.textContent = '■ Stop recording';
        btn.classList.add('recording');
      } catch { toast('The microphone could not be used.', true); }
    });
    box.append(btn);
  }
  return box;
}

function libraryPicker(items, onPick) {
  if (!items.length) return null;
  const sel = el('select', {}, el('option', { value: '', text: 'Or reuse something already uploaded…' }),
    items.map((x) => el('option', { value: String(x.id), text: `${x.kind === 'image' ? 'Photo' : x.kind === 'video' ? 'Video' : 'Voice'} · ${x.name}` })));
  return el('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); if (sel.value) onPick(Number(sel.value)); } },
    el('div', { style: 'flex:1;min-width:220px' }, sel), el('button', { class: 'btn ghost', type: 'submit', text: 'Add' }));
}

function mediaTile(x, extra = []) {
  const preview = x.kind === 'image' ? el('img', { src: x.url, alt: x.name, loading: 'lazy' })
    : x.kind === 'video' ? el('video', { src: x.url, preload: 'metadata', controls: true })
      : [el('div', { class: 'audio-thumb', 'aria-hidden': 'true', text: '♪' }), el('audio', { src: x.url, controls: true, preload: 'none' })];
  return el('div', { class: 'media-item' }, preview, el('div', { class: 'name', text: x.name }), extra);
}

async function mediaTab(body) {
  const items = await api('GET', '/api/admin/media');
  body.replaceChildren(el('section', { class: 'panel' },
    el('h2', { text: 'Photos & media' }),
    el('p', { class: 'muted', text: 'Files are private: only the two of you can open them, and she only sees what is in her published chapters and dates. Uploading the same file twice keeps a single copy.' }),
    uploader(async () => { mediaTab(body); }),
    items.length ? el('div', { class: 'media-grid' }, items.map((x) => mediaTile(x, [
      el('div', { class: 'muted', text: x.uses ? `Used ${x.uses}×` : 'Not used yet' }),
      el('button', { type: 'button', class: 'btn small danger', text: 'Delete', onclick: async () => {
        if (!ask(`Delete “${x.name}” for good?${x.uses ? ` It is used in ${x.uses} place(s) and will disappear from them.` : ''}`)) return;
        await quiet(run(() => api('DELETE', `/api/admin/media/${x.id}`), 'Deleted.'));
        mediaTab(body);
      } })]))) : el('p', { class: 'muted', text: 'Nothing uploaded yet.' }),
  ));
}

// ---------------------------------------------------------------------------
// Our Little Memories
// ---------------------------------------------------------------------------
async function memoriesTab(body) {
  const list = await api('GET', '/api/memories');
  body.replaceChildren(el('section', { class: 'panel' },
    el('div', { class: 'row', style: 'margin-bottom:12px' }, el('h2', { text: 'Our Little Memories', style: 'margin:0' }), el('span', { class: 'spacer' }),
      el('a', { class: 'btn small', href: '#/admin/memory/new', text: 'New date or invitation' })),
    el('p', { class: 'muted', text: 'A confirmed date with a time drives the countdown on the journey. Planned dates stay hidden from her until you confirm them.' }),
    list.length ? el('ul', { class: 'mlist' }, list.map((x) => el('li', { class: 'mrow' },
      el('div', { class: 'num' }, icon('heart')),
      el('div', {}, el('div', { class: 't', text: x.title }),
        el('div', { class: 'd' }, el('span', { class: `pill ${x.status}`, text: STATUS_LABEL[x.status] }), ' ',
          x.scheduled_at ? niceDateTime(x.scheduled_at) : 'No date yet', x.chapter_ids.length ? ` · in ${x.chapter_ids.length} chapter(s)` : '')),
      el('div', { class: 'acts' }, el('a', { class: 'btn small ghost', href: `#/admin/memory/${x.id}`, text: 'Edit' }))))) : el('p', { class: 'muted', text: 'No memories yet.' }),
  ));
}

async function memoryEditor(body, idParam) {
  const isNew = idParam === 'new';
  const x = isNew ? { title: '', scheduled_at: null, status: 'planned', invitation_letter: '', her_reply: '', activities: '', after_letter: '', reflection: '', media: [] }
    : await api('GET', `/api/memories/${Number(idParam)}`);
  const title = el('input', { type: 'text', value: x.title, required: true, maxlength: 160, placeholder: 'e.g. Picnic at the botanical garden' });
  const when = el('input', { type: 'datetime-local', value: toLocalInput(x.scheduled_at) });
  const status = el('select', {}, ['planned', 'confirmed', 'completed'].map((s) => el('option', { value: s, text: STATUS_LABEL[s] })));
  status.value = x.status;
  const ta = (v, cls = '') => { const t = el('textarea', { class: cls, maxlength: 50000 }); t.value = v || ''; return t; };
  const inv = ta(x.invitation_letter, 'letter-input');
  const reply = ta(x.her_reply);
  const acts = ta(x.activities);
  const after = ta(x.after_letter, 'letter-input');
  const refl = ta(x.reflection);

  const form = el('form', { class: 'panel', onsubmit: async (e) => {
    e.preventDefault();
    const payload = { title: title.value, scheduled_at: fromLocalInput(when.value), status: status.value, invitation_letter: inv.value,
      her_reply: reply.value, activities: acts.value, after_letter: after.value, reflection: refl.value };
    if (isNew) {
      const r = await quiet(run(() => api('POST', '/api/admin/memories', payload), 'Memory saved.'));
      if (r) location.hash = `#/admin/memory/${r.id}`;
    } else await quiet(run(() => api('PUT', `/api/admin/memories/${x.id}`, payload), 'Saved.'));
  } },
  el('p', {}, el('a', { href: '#/admin/memories', text: '← All memories' })),
  el('h2', { text: isNew ? 'New date or invitation' : 'Edit memory' }),
  field('Title', title),
  el('div', { class: 'grid2' }, field('Date and time', when), field('Status', status)),
  field('Invitation letter', inv),
  field('Her reply (she can also write this herself)', reply),
  field('Activities we chose', acts),
  field('After-date letter', after),
  field('Shared reflections', refl),
  el('div', { class: 'row' }, el('button', { class: 'btn', type: 'submit', text: isNew ? 'Save memory' : 'Save changes' }),
    !isNew ? el('button', { type: 'button', class: 'btn danger', text: 'Delete memory', onclick: async () => {
      if (!ask(`Delete “${x.title}”? Its photos stay in the media library.`)) return;
      await quiet(run(() => api('DELETE', `/api/admin/memories/${x.id}`), 'Memory deleted.'));
      location.hash = '#/admin/memories';
    } }) : null),
  );
  body.replaceChildren(form);
  if (isNew) return;

  const [library, journey] = await Promise.all([api('GET', '/api/admin/media'), api('GET', '/api/journey')]);
  const refresh = () => memoryEditor(body, idParam);
  const attach = async (mediaId) => {
    await quiet(run(() => api('POST', `/api/admin/memories/${x.id}/media`, { media_id: mediaId }), 'Added.'));
    refresh();
  };
  const chapterPick = el('select', {}, el('option', { value: '', text: 'Choose a chapter…' }),
    journey.milestones.map((m) => el('option', { value: String(m.id), text: `${m.number}. ${m.title}` })));
  body.append(el('div', { class: 'split', style: 'margin-top:20px' },
    el('section', { class: 'panel' }, el('h2', { text: 'Photos, videos & voice' }),
      uploader(attach),
      libraryPicker(library.filter((l) => !x.media.some((mm) => mm.id === l.id)), attach),
      x.media.length ? el('div', { class: 'media-grid', style: 'margin-top:14px' }, x.media.map((mm) => mediaTile(mm, [
        el('button', { type: 'button', class: 'btn small danger', text: 'Remove', onclick: async () => {
          await quiet(run(() => api('DELETE', `/api/admin/memories/${x.id}/media/${mm.id}`), 'Removed.'));
          refresh();
        } })]))) : el('p', { class: 'muted', text: 'Nothing added yet.' })),
    el('section', { class: 'panel' }, el('h2', { text: 'Add to a chapter' }),
      journey.milestones.length ? el('form', { class: 'row', onsubmit: async (e) => {
        e.preventDefault();
        if (!chapterPick.value) return;
        await quiet(run(() => api('POST', `/api/admin/milestones/${chapterPick.value}/memories`, { memory_id: x.id }), 'Added to the chapter.'));
      } }, el('div', { style: 'flex:1;min-width:200px' }, chapterPick), el('button', { class: 'btn', type: 'submit', text: 'Attach' }))
        : el('p', { class: 'muted', text: 'Create a chapter first.' })),
  ));
}

// ---------------------------------------------------------------------------
// Settings & accounts
// ---------------------------------------------------------------------------
async function settingsTab(body) {
  const [settings, users] = await Promise.all([api('GET', '/api/settings'), api('GET', '/api/admin/users')]);
  const partner = users.find((u) => u.role === 'partner');

  const startIn = el('input', { type: 'date', value: settings.relationship_start || '', required: true });
  const dateForm = el('form', { class: 'panel', onsubmit: async (e) => {
    e.preventDefault();
    await quiet(run(() => api('PUT', '/api/admin/settings', { relationship_start: startIn.value }), 'Our date is saved.'));
  } }, el('h2', { text: 'Our official date' }), field('The day our relationship officially began', startIn),
  el('button', { class: 'btn', type: 'submit', text: 'Save date' }));

  let herBox;
  if (!partner) {
    const n = el('input', { type: 'text', required: true, maxlength: 60 });
    const u = el('input', { type: 'text', required: true, maxlength: 40, autocomplete: 'off' });
    const p = el('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' });
    herBox = el('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      await quiet(run(() => api('POST', '/api/admin/partner', { display_name: n.value, username: u.value, password: p.value }), 'Her account is ready.'));
      settingsTab(body);
    } }, el('h2', { text: 'Her account' }), el('p', { class: 'muted', text: 'She can read every published chapter, open letters and memories, and add her reflections and replies. She cannot change anything else.' }),
    field('Her name', n), field('Her username', u), field('A first password for her (8+ characters)', p),
    el('button', { class: 'btn', type: 'submit', text: 'Create her account' }));
  } else {
    const p = el('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' });
    herBox = el('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      await quiet(run(() => api('PUT', '/api/admin/partner/password', { password: p.value }), 'Her password was reset.'));
      p.value = '';
    } }, el('h2', { text: 'Her account' }), el('p', {}, `${partner.display_name} signs in as `, el('b', { text: partner.username }), '.'),
    field('Set a new password for her', p), el('button', { class: 'btn ghost', type: 'submit', text: 'Reset her password' }));
  }

  const cur = el('input', { type: 'password', required: true, autocomplete: 'current-password' });
  const nxt = el('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' });
  const mine = el('form', { class: 'panel', onsubmit: async (e) => {
    e.preventDefault();
    await quiet(run(() => api('POST', '/api/account/password', { current: cur.value, next: nxt.value }), 'Your password was changed.'));
    cur.value = ''; nxt.value = '';
  } }, el('h2', { text: 'My password' }), field('Current password', cur), field('New password', nxt), el('button', { class: 'btn ghost', type: 'submit', text: 'Change my password' }));

  body.replaceChildren(el('div', { class: 'split' }, el('div', {}, dateForm, mine), herBox));
}
