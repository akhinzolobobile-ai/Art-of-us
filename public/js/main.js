import { el, icon, api, toast, field } from './ui.js';
import { renderJourney, openChapter, closeChapter } from './journey.js';
import { renderMemories, renderMemory } from './memories.js';
import { renderAdmin } from './admin.js';

export const state = {
  user: null,
  preview: sessionStorage.getItem('aou-preview') === '1',
};

/** Query string that asks the server for her view while the admin previews. */
export const pv = () => (state.user?.role === 'admin' && state.preview ? '?preview=partner' : '');
export const asPartner = () => state.user?.role === 'partner' || (state.user?.role === 'admin' && state.preview);

export function setPreview(on) {
  state.preview = on;
  sessionStorage.setItem('aou-preview', on ? '1' : '0');
  location.hash = on ? '#/journey' : '#/admin';
  if (location.hash === (on ? '#/journey' : '#/admin')) route();
}

/** Admin: see a page exactly as she will. */
export function startPreview(hash = '#/journey') {
  state.preview = true;
  sessionStorage.setItem('aou-preview', '1');
  currentView = '';
  location.hash = hash;
}

const app = document.getElementById('app');
let currentView = '';

function drawChrome(path) {
  const top = document.getElementById('topbar');
  const banner = document.getElementById('preview-banner');
  top.hidden = !state.user;
  banner.hidden = !(state.user?.role === 'admin' && state.preview);
  if (!state.user) return;
  const nav = document.getElementById('nav');
  const link = (href, text) => el('a', { href, class: path.startsWith(href.slice(1)) ? 'active' : null, text });
  nav.replaceChildren(...[
    link('#/journey', 'Our Love Journey'),
    link('#/memories', 'Our Little Memories'),
    state.user.role === 'admin' && !state.preview ? link('#/admin', 'Admin') : null,
    el('button', { type: 'button', text: 'Sign out', onclick: signOut }),
  ].filter(Boolean));
}

async function signOut() {
  await api('POST', '/api/logout');
  state.user = null;
  state.preview = false;
  sessionStorage.removeItem('aou-preview');
  location.hash = '#/login';
}

export async function route() {
  const path = location.hash.replace(/^#/, '') || '/journey';
  if (!state.user) {
    const s = await api('GET', '/api/session');
    state.user = s.user;
    if (!s.user) {
      drawChrome(path);
      currentView = s.needsSetup ? 'setup' : 'login';
      return s.needsSetup ? renderSetup() : renderLogin();
    }
  }
  if (state.user.role !== 'admin') state.preview = false;
  drawChrome(path);
  const parts = path.split('/').filter(Boolean);

  try {
    if (parts[0] === 'chapter' && parts[1]) {
      if (currentView !== 'journey') { await renderJourney(app); currentView = 'journey'; }
      return openChapter(Number(parts[1]));
    }
    closeChapter();
    if (parts[0] === 'memories') {
      currentView = 'memories';
      return parts[1] ? renderMemory(app, Number(parts[1])) : renderMemories(app);
    }
    if (parts[0] === 'admin' && state.user.role === 'admin') {
      if (state.preview) { state.preview = false; sessionStorage.setItem('aou-preview', '0'); drawChrome(path); }
      currentView = 'admin';
      return renderAdmin(app, parts.slice(1));
    }
    if (parts[0] !== 'journey') { location.hash = '#/journey'; return; }
    if (currentView !== 'journey' || !app.querySelector('.timeline-page')) await renderJourney(app);
    currentView = 'journey';
  } catch (e) {
    if (e.status === 401) { state.user = null; location.hash = '#/login'; return route(); }
    app.replaceChildren(el('div', { class: 'panel empty' }, el('h2', { text: 'This page could not be opened' }), el('p', { class: 'muted', text: e.message }),
      el('a', { class: 'btn', href: '#/journey', text: 'Back to our journey' })));
  }
}

/** Force the journey to be drawn again next time (after changes). */
export function invalidateJourney() { currentView = ''; }

// --- sign in & first-time setup ------------------------------------------------
function authShell(title, subtitle, form) {
  app.replaceChildren(el('div', { class: 'auth' },
    icon('heart', 'auth-heart'),
    el('h1', { text: title }),
    el('p', { class: 'quote', text: subtitle }),
    el('div', { class: 'panel' }, form),
  ));
}

function renderLogin() {
  const username = el('input', { type: 'text', autocomplete: 'username', required: true });
  const password = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const err = el('p', { class: 'error' });
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      try {
        await api('POST', '/api/login', { username: username.value, password: password.value });
        state.user = null;
        location.hash = '#/journey';
        route();
      } catch (ex) { err.textContent = ex.message; }
    },
  }, field('Username', username), field('Password', password), err, el('button', { class: 'btn', type: 'submit', text: 'Come in' }));
  authShell('The Art of Us', 'In every lifetime, I would still find my way to you.', form);
  username.focus();
}

function renderSetup() {
  const name = el('input', { type: 'text', required: true, maxlength: 60 });
  const username = el('input', { type: 'text', autocomplete: 'username', required: true, maxlength: 40 });
  const password = el('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const err = el('p', { class: 'error' });
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      try {
        await api('POST', '/api/setup', { display_name: name.value, username: username.value, password: password.value });
        state.user = null;
        toast('Your administrator account is ready.');
        location.hash = '#/admin/settings';
        route();
      } catch (ex) { err.textContent = ex.message; }
    },
  },
  el('p', { class: 'muted', text: 'First visit: create your administrator account. Her account is added afterwards in Admin → Settings.' }),
  field('Your name', name), field('Username', username), field('Password (8+ characters)', password), err,
  el('button', { class: 'btn', type: 'submit', text: 'Create my account' }));
  authShell('Welcome', 'Let’s begin our story.', form);
  name.focus();
}

document.getElementById('exit-preview').addEventListener('click', () => setPreview(false));
window.addEventListener('hashchange', route);
route().catch((e) => toast(e.message, true));
