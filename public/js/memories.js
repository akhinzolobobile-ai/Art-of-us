import { el, icon, api, toast, niceDateTime, STATUS_LABEL } from './ui.js';
import { memoryCard } from './journey.js';
import { state, pv } from './main.js';

export async function renderMemories(root) {
  const list = await api('GET', `/api/memories${pv()}`);
  const isAdmin = state.user.role === 'admin' && !state.preview;
  const page = el('div', {},
    el('header', { class: 'journey-title' },
      el('h1', { text: 'Our Little Memories' }),
      el('div', { class: 'flourish' }, icon('heart')),
      el('p', { text: 'Every invitation, every reply, every date.' })),
  );
  if (isAdmin) page.append(el('p', { class: 'center' }, el('a', { class: 'btn', href: '#/admin/memory/new', text: 'Add a date or invitation' })));
  if (!list.length) {
    page.append(el('div', { class: 'panel empty' }, el('p', { class: 'muted', text: 'No memories have been saved yet.' })));
  } else {
    page.append(el('ul', { class: 'mlist', style: 'max-width:760px;margin:0 auto' }, list.map((x) => el('li', { class: 'mrow' },
      el('div', { class: 'num' }, icon('heart')),
      el('div', {},
        el('div', { class: 't', text: x.title }),
        el('div', { class: 'd' },
          el('span', { class: `pill ${x.status}`, text: STATUS_LABEL[x.status] }), ' ',
          x.scheduled_at ? niceDateTime(x.scheduled_at) : 'Date not set')),
      el('div', { class: 'acts' },
        el('a', { class: 'btn small ghost', href: `#/memories/${x.id}`, text: 'Open' }),
        isAdmin ? el('a', { class: 'btn small ghost', href: `#/admin/memory/${x.id}`, text: 'Edit' }) : null),
    ))));
  }
  root.replaceChildren(page);
}

export async function renderMemory(root, id) {
  const x = await api('GET', `/api/memories/${id}${pv()}`);
  const page = el('div', { style: 'max-width:760px;margin:0 auto' },
    el('p', {}, el('a', { href: '#/memories', text: '← All our memories' })),
    memoryCard(x));
  if (state.user.role === 'partner') {
    const ta = el('textarea', { 'aria-label': 'Your reply', maxlength: 20000 });
    ta.value = x.her_reply || '';
    page.append(el('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      try {
        await api('PUT', `/api/memories/${id}/reply`, { text: ta.value });
        toast('Your reply is saved.');
        renderMemory(root, id);
      } catch (ex) { toast(ex.message, true); }
    } }, el('h2', { text: x.her_reply ? 'Change your reply' : 'Write your reply' }), ta,
    el('div', { class: 'row', style: 'margin-top:10px' }, el('button', { class: 'btn', type: 'submit', text: 'Save my reply' }))));
  }
  root.replaceChildren(page);
}
