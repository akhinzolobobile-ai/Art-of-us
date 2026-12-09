import { el, icon, toast, heartBadge, dateRange, niceDate, niceDateTime, reducedMotion, STATUS_LABEL, todayISO, ask } from './ui.js';
import { durationBetween } from './dates.js';
import { state, asPartner, isAdminView } from './main.js';
import * as data from './data.js';

const STAMP_QUOTE = 'In every lifetime, I would still find my way to you.';
let timers = [];
const clearTimers = () => { timers.forEach(clearInterval); timers = []; };

// ---------------------------------------------------------------------------
// The timeline page
// ---------------------------------------------------------------------------
export async function renderJourney(root) {
  clearTimers();
  const j = await data.journey(asPartner());
  const page = el('div', { class: 'timeline-page' });

  page.append(el('header', { class: 'journey-title' },
    el('h1', { text: 'Our Love Journey' }),
    el('div', { class: 'flourish' }, icon('heart')),
    el('p', { text: 'Every heart is a chapter of us.' }),
  ));

  page.append(el('div', { class: 'counters' }, timeTogether(j), countdown(j)));

  if (j.milestones.length) {
    const list = el('ol', { class: 'timeline', 'aria-label': 'Our chapters' });
    for (const m of j.milestones) list.append(el('li', { class: 'reveal' }, card(m)));
    page.append(list);
  } else {
    page.append(el('div', { class: 'panel empty' },
      el('h2', { text: 'Our first chapter is waiting' }),
      isAdminView()
        ? [el('p', { class: 'muted', text: 'Add chapters or create the monthly ones from your start date.' }),
          el('a', { class: 'btn', href: '#/admin', text: 'Open admin' })]
        : el('p', { class: 'muted', text: 'Chapters will appear here as they are written.' }),
    ));
  }

  page.append(futureSection());
  root.replaceChildren(page);
  revealOnScroll(page);
}

function timeTogether(data) {
  const box = el('section', { class: 'panel counter', 'aria-live': 'off' });
  box.append(el('h2', { text: 'Our Time Together' }));
  const start = data.relationship_start;
  if (!start) {
    box.append(el('p', { class: 'sub', text: 'Our official date has not been set yet.' }));
    if (isAdminView()) box.append(el('a', { class: 'btn small ghost', href: '#/admin/settings', text: 'Set our date' }));
    return box;
  }
  box.append(el('p', { class: 'sub', text: `Since ${niceDate(start)}` }));
  const tiles = el('div', { class: 'tiles' });
  const extra = el('p', { class: 'when' });
  box.append(tiles, extra);
  const draw = () => {
    const d = durationBetween(start, todayISO());
    if (d.notStarted) { tiles.replaceChildren(); extra.textContent = `Our story begins on ${niceDate(start)}.`; return; }
    tiles.replaceChildren(tile(d.years, d.years === 1 ? 'Year' : 'Years'), tile(d.months, d.months === 1 ? 'Month' : 'Months'), tile(d.days, d.days === 1 ? 'Day' : 'Days'));
    extra.textContent = `${d.totalDays.toLocaleString()} days of us`;
  };
  draw();
  timers.push(setInterval(draw, 60000));
  return box;
}

function countdown(data) {
  const box = el('section', { class: 'panel counter' });
  box.append(el('h2', { text: 'Our Next Memory' }), el('p', { class: 'sub', text: 'Counting down to another beautiful memory.' }));
  const next = data.next_activity;
  if (!next) {
    box.append(el('p', { class: 'when', text: 'No date is confirmed yet.' }));
    if (isAdminView()) box.append(el('p', {}, el('a', { class: 'btn small ghost', href: '#/admin/memories', text: 'Confirm a date' })));
    return box;
  }
  const offset = data.server_time - Date.now(); // keep in step with the server clock
  const target = Date.parse(next.scheduled_at);
  const tiles = el('div', { class: 'tiles', role: 'timer', 'aria-label': `Time until ${next.title}` });
  box.append(tiles, el('p', { class: 'what', text: next.title }), el('p', { class: 'when', text: niceDateTime(next.scheduled_at) }));
  const draw = () => {
    let ms = target - (Date.now() + offset);
    if (ms <= 0) {
      tiles.replaceChildren(el('p', { class: 'what', text: 'It’s time. Enjoy every moment.' }));
      clearTimers();
      return;
    }
    const s = Math.floor(ms / 1000);
    tiles.replaceChildren(tile(Math.floor(s / 86400), 'Days'), tile(Math.floor((s % 86400) / 3600), 'Hours'),
      tile(Math.floor((s % 3600) / 60), 'Minutes'), tile(s % 60, 'Seconds'));
  };
  draw();
  timers.push(setInterval(draw, 1000));
  return box;
}

const tile = (n, label) => el('div', { class: 'tile' }, el('b', { text: String(n) }), el('small', { text: label }));

function card(m) {
  const cls = ['card', m.status, !m.published ? 'draft' : ''].join(' ');
  const meta = [];
  if (m.status !== 'upcoming' || !asPartner()) {
    if (m.has_letter) meta.push('A letter');
    if (m.media_count) meta.push(`${m.media_count} keepsake${m.media_count === 1 ? '' : 's'}`);
    if (m.memory_count) meta.push(`${m.memory_count} date${m.memory_count === 1 ? '' : 's'}`);
  }
  if (m.reflection_count) meta.push(`${m.reflection_count} reflection${m.reflection_count === 1 ? '' : 's'}`);
  return el('button', {
    type: 'button', class: cls, onclick: () => { location.hash = `#/chapter/${m.id}`; },
    'aria-label': `Chapter ${m.number}: ${m.title}. ${STATUS_LABEL[m.status]}. Open chapter.`,
  },
  heartBadge(m.number),
  el('div', { class: 'status-tag' },
    el('span', { class: `pill ${m.status}`, text: STATUS_LABEL[m.status] }),
    !m.published ? [' ', el('span', { class: 'pill draft', text: 'Hidden from her' })] : null),
  el('h3', { text: m.title }),
  el('div', { class: 'dates', text: dateRange(m.start_date, m.end_date) }),
  m.summary ? el('p', { class: 'summary', text: m.summary }) : null,
  meta.length ? el('div', { class: 'meta' }, meta.map((t) => el('span', { text: t }))) : null,
  el('div', { class: 'open-hint', text: m.status === 'upcoming' ? 'Still to be written' : 'Open this chapter' }),
  );
}

function futureSection() {
  return el('section', { class: 'future reveal', 'aria-label': 'Our story is still being written' },
    el('svg', { class: 'flying-arrow a1', 'aria-hidden': 'true' }, el('use', { href: '#i-arrow' })),
    el('svg', { class: 'flying-arrow a2', 'aria-hidden': 'true' }, el('use', { href: '#i-arrow' })),
    el('svg', { class: 'flying-arrow a3', 'aria-hidden': 'true' }, el('use', { href: '#i-arrow' })),
    icon('heart', 'future-heart'),
    el('h2', { text: 'Our story is still being written…' }),
    el('p', { text: 'There are still so many beautiful chapters waiting for us.' }),
    el('p', { class: 'last-line', text: '“We haven’t written the whole story yet. And that’s my favourite part.”' }),
  );
}

function revealOnScroll(page) {
  const items = page.querySelectorAll('.reveal');
  if (reducedMotion() || !('IntersectionObserver' in window)) { items.forEach((i) => i.classList.add('in')); return; }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { threshold: 0.12 });
  items.forEach((i) => io.observe(i));
}

// ---------------------------------------------------------------------------
// One chapter, opened over the timeline
// ---------------------------------------------------------------------------
let overlay = null;
let lastFocus = null;

function onKey(e) { if (e.key === 'Escape' && overlay && !document.querySelector('.lightbox')) location.hash = '#/journey'; }

export function closeChapter() {
  if (!overlay) return;
  overlay.remove();
  overlay = null;
  document.body.style.overflow = '';
  document.removeEventListener('keydown', onKey);
  lastFocus?.focus?.();
}

export async function openChapter(id) {
  const c = await data.chapter(id, asPartner());
  const fresh = !overlay;
  if (fresh) {
    lastFocus = document.activeElement;
    overlay = el('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': c.title,
      onclick: (e) => { if (e.target === overlay) location.hash = '#/journey'; } });
    document.getElementById('overlay-root').append(overlay);
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
  }
  overlay.replaceChildren(chapterView(c, fresh));
  if (fresh) overlay.querySelector('.close').focus();
}

function chapterView(c, animate) {
  const partnerEyes = asPartner();
  const box = el('article', { class: 'chapter' },
    el('button', { type: 'button', class: 'icon-btn close', 'aria-label': 'Close chapter', text: '✕', onclick: () => { location.hash = '#/journey'; } }),
    el('header', { class: 'chapter-head' },
      heartBadge(c.number),
      el('span', { class: `pill ${c.status}`, text: STATUS_LABEL[c.status] }),
      el('h1', { text: c.title }),
      el('div', { class: 'dates', text: dateRange(c.start_date, c.end_date) }),
      c.summary ? el('p', { class: 'muted', style: 'font-family:var(--soft);font-style:italic;font-size:1.2rem', text: c.summary }) : null,
    ),
  );

  if (c.sealed) {
    box.append(el('div', { class: 'sealed panel' },
      icon('heart', 'future-heart'),
      el('p', { text: 'This chapter has not been written yet.' }),
      el('p', { class: 'muted', text: c.start_date ? `It begins ${niceDate(c.start_date)}.` : 'It is still ahead of us.' }),
    ));
  } else {
    if (!partnerEyes && c.status === 'upcoming') {
      box.append(el('p', { class: 'panel center muted', text: 'Upcoming: she sees this chapter sealed until you mark it current or completed.' }));
    }
    let any = false;
    if (c.letter) { any = true; box.append(letterSection(c.letter, animate)); }
    const photos = c.media.filter((m) => m.kind === 'image');
    const videos = c.media.filter((m) => m.kind === 'video');
    const voices = c.media.filter((m) => m.kind === 'audio');
    if (photos.length) { any = true; box.append(section('Photographs', gallery(photos))); }
    if (videos.length) { any = true; box.append(section('Videos', el('div', { class: 'videos' }, videos.map(videoEl)))); }
    if (voices.length) { any = true; box.append(section('Voice recordings', voices.map(voiceEl))); }
    const moments = c.moments.filter((m) => m.kind === 'moment');
    const messages = c.moments.filter((m) => m.kind === 'message');
    if (moments.length) { any = true; box.append(section('Memorable moments', el('div', { class: 'notes' }, moments.map((m) => el('div', { class: 'note', text: m.text }))))); }
    if (messages.length) { any = true; box.append(section('Special messages', el('div', { class: 'notes' }, messages.map((m) => el('div', { class: 'note message', text: m.text }))))); }
    if (c.memories.length) { any = true; box.append(section('Our dates in this chapter', c.memories.map((x) => memoryCard(x)))); }
    if (!any) box.append(el('p', { class: 'center muted', style: 'font-family:var(--soft);font-size:1.25rem;font-style:italic', text: 'The pages of this chapter are still being filled.' }));
  }

  box.append(reflectionsSection(c));
  return box;
}

function section(title, ...content) {
  return el('section', {}, el('h2', {}, icon('heart'), title), ...content);
}

export function parchment(text, { unfold = false } = {}) {
  return el('div', { class: `parchment${unfold ? ' unfold' : ''}` },
    el('div', { class: 'stamp', 'aria-label': `Postage stamp: ${STAMP_QUOTE}` },
      el('div', { class: 'inner' }, icon('heart'), STAMP_QUOTE)),
    el('div', { class: 'postmark', 'aria-hidden': 'true', text: 'The Art of Us' }),
    el('div', { class: 'letter-text with-stamp', text }),
  );
}

function letterSection(text, animate) {
  return el('section', {}, el('h2', {}, icon('heart'), 'A letter for you'), envelopeLetter(text, { animate }));
}

/** A sealed envelope that opens into the parchment letter when tapped. */
export function envelopeLetter(text, { animate = true, hintText = 'Tap the envelope to open your letter', label = 'Open the letter' } = {}) {
  if (!animate || reducedMotion()) return parchment(text);
  const env = el('button', { type: 'button', class: 'envelope', 'aria-label': label },
    el('div', { class: 'body' }), el('div', { class: 'peek' }), el('div', { class: 'pocket' }), el('div', { class: 'flap' }), icon('heart', 'seal'));
  const hint = el('p', { class: 'envelope-hint', text: hintText });
  const stage = el('div', { class: 'envelope-stage' }, env, hint);
  env.addEventListener('click', () => {
    if (env.classList.contains('open')) return;
    env.classList.add('open');
    hint.textContent = '';
    setTimeout(() => {
      const p = parchment(text, { unfold: true });
      stage.replaceWith(p);
      p.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 1500);
  });
  return stage;
}

function gallery(photos) {
  return el('div', { class: 'gallery' }, photos.map((p) => el('figure', { class: 'photo' },
    el('button', { type: 'button', 'aria-label': `View ${p.caption || 'photo'} larger`, onclick: () => lightbox(p) },
      el('img', { src: p.url, alt: p.caption || 'A photo from this chapter', loading: 'lazy' })),
    p.caption ? el('figcaption', { text: p.caption }) : null,
  )));
}

function lightbox(p) {
  const lb = el('button', { type: 'button', class: 'lightbox', 'aria-label': 'Close photo', onclick: () => lb.remove() },
    el('img', { src: p.url, alt: p.caption || 'Photo' }));
  const esc = (e) => { if (e.key === 'Escape') { lb.remove(); document.removeEventListener('keydown', esc); } };
  document.addEventListener('keydown', esc);
  document.body.append(lb);
  lb.focus();
}

const videoEl = (v) => el('figure', { style: 'margin:0' },
  el('video', { src: v.url, controls: true, preload: 'metadata', playsinline: true }),
  v.caption ? el('figcaption', { class: 'muted center', text: v.caption }) : null);

const voiceEl = (a) => el('div', { class: 'voice' },
  el('span', { class: 'label', text: a.caption || 'A voice note' }),
  el('audio', { src: a.url, controls: true, preload: 'metadata' }));

export function memoryCard(x) {
  const block = (title, text, letterish) => (text ? el('div', { class: `block${letterish ? ' letterish' : ''}` }, el('h4', { text: title }), el('p', { text })) : null);
  const photos = x.media.filter((m) => m.kind === 'image');
  return el('div', { class: 'memory' },
    el('h3', { text: x.title }),
    el('div', { class: 'row' },
      el('span', { class: `pill ${x.status}`, text: STATUS_LABEL[x.status] }),
      x.scheduled_at ? el('span', { class: 'muted', text: niceDateTime(x.scheduled_at) }) : null),
    x.invitation_letter ? el('div', { class: 'block' }, el('h4', { text: 'The invitation' }),
      envelopeLetter(x.invitation_letter, { hintText: 'Tap to open your invitation', label: 'Open the invitation' })) : null,
    block('Her reply', x.her_reply),
    block('What we chose to do', x.activities),
    block('After our date', x.after_letter, true),
    block('Shared reflections', x.reflection),
    photos.length ? el('div', { class: 'block' }, gallery(photos)) : null,
    x.media.filter((m) => m.kind === 'video').map(videoEl),
    x.media.filter((m) => m.kind === 'audio').map(voiceEl),
  );
}

function reflectionsSection(c) {
  const sec = section('Our reflections');
  if (c.reflections.length) {
    sec.append(el('div', { class: 'notes' }, c.reflections.map((r) => el('div', { class: 'note' },
      r.text,
      el('span', { class: 'by' }, `${r.author} · ${new Date(r.created_at).toLocaleDateString()}`,
        (r.user_id === state.user.id || (isAdminView()))
          ? [' · ', el('button', { type: 'button', class: 'link', text: 'Remove', onclick: async () => {
            if (!ask('Remove this reflection?')) return;
            await data.deleteReflection(r.id).catch((ex) => toast(ex.message, true));
            openChapter(c.id);
          } })] : null),
    ))));
  } else {
    sec.append(el('p', { class: 'muted', text: 'No reflections yet.' }));
  }
  if (state.user.role === 'admin' && state.preview) {
    sec.append(el('p', { class: 'muted', text: 'She can write her own reflection here.' }));
    return sec;
  }
  const ta = el('textarea', { maxlength: 5000, 'aria-label': 'Write a reflection', placeholder: 'What do you remember, feel or hope about this chapter?' });
  const form = el('form', { class: 'reflect-form', onsubmit: async (e) => {
    e.preventDefault();
    if (!ta.value.trim()) return;
    try {
      await data.addReflection(c.id, ta.value);
      toast('Your reflection was added.');
      openChapter(c.id);
    } catch (ex) { toast(ex.message, true); }
  } }, ta, el('div', { class: 'row', style: 'margin-top:10px' }, el('button', { class: 'btn', type: 'submit', text: 'Add my reflection' })));
  sec.append(form);
  return sec;
}
