import { el, icon, toast, field } from './ui.js';
import { isConfigured } from './config.js';
import { supabase, currentUser, signIn, signOut as doSignOut, setNewPassword, changeMyPassword, arrivedVia, arrivedWithToken, linkError } from './data.js';
import { renderJourney, openChapter, closeChapter } from './journey.js';
import { renderMemories, renderMemory } from './memories.js';
import { renderAdmin } from './admin.js';
import { showInvitation, hasSeenInvitation } from './welcome.js';

export const state = {
  user: null,
  preview: sessionStorage.getItem('aou-preview') === '1',
  recovering: !!arrivedVia && !linkError, // came from an invitation or password-reset email
  inviting: arrivedVia === 'invite',
};
let pendingLink = arrivedWithToken;

/** True when the page should look exactly as she sees it. */
export const asPartner = () => state.user?.role === 'partner' || (state.user?.role === 'admin' && state.preview);
export const isAdminView = () => state.user?.role === 'admin' && !state.preview;

export function setPreview(on) {
  state.preview = on;
  sessionStorage.setItem('aou-preview', on ? '1' : '0');
  currentView = '';
  const target = on ? '#/journey' : '#/admin';
  if (location.hash === target) route(); else location.hash = target;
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
  const signedIn = !!state.user && ['admin', 'partner'].includes(state.user.role);
  top.hidden = !signedIn;
  banner.hidden = !(state.user?.role === 'admin' && state.preview);
  if (!signedIn) return;
  const nav = document.getElementById('nav');
  const link = (href, text) => el('a', { href, class: path.startsWith(href.slice(1)) ? 'active' : null, text });
  nav.replaceChildren(...[
    link('#/journey', 'Our Love Journey'),
    link('#/memories', 'Our Little Memories'),
    isAdminView() ? link('#/admin', 'Admin') : link('#/account', 'My password'),
    el('button', { type: 'button', text: 'Sign out', onclick: signOut }),
  ].filter(Boolean));
}

async function signOut() {
  await doSignOut();
  state.user = null;
  state.preview = false;
  sessionStorage.removeItem('aou-preview');
  currentView = '';
  location.hash = '#/login';
  route();
}

export async function route() {
  if (!isConfigured()) { drawChrome(''); return renderNotConfigured(); }
  if (pendingLink) {
    // Let Supabase finish reading the email link, then tidy the address bar.
    pendingLink = false;
    await supabase.auth.getSession();
    history.replaceState(null, '', location.pathname + location.search + '#/journey');
    if (linkError) toast('This email link has expired or was already used. Ask for a new one.', true);
  }
  const path = location.hash.replace(/^#/, '') || '/journey';
  if (state.recovering) { drawChrome(''); return renderNewPassword(); }
  if (!state.user) state.user = await currentUser();
  if (!state.user) { drawChrome(path); currentView = 'login'; return renderLogin(); }
  if (state.user.role === 'pending') { drawChrome(path); return renderPending(); }
  if (state.user.role !== 'admin') state.preview = false;
  if (state.user.role === 'partner' && !hasSeenInvitation(state.user.id) && !document.querySelector('.invite')) {
    showInvitation({ userId: state.user.id, name: state.user.display_name });
  }
  drawChrome(path);
  const parts = path.split('/').filter(Boolean);

  try {
    if (parts[0] === 'chapter' && parts[1]) {
      if (currentView !== 'journey' || !app.querySelector('.timeline-page')) { await renderJourney(app); currentView = 'journey'; }
      return await openChapter(Number(parts[1]));
    }
    closeChapter();
    if (parts[0] === 'memories') {
      currentView = 'memories';
      return await (parts[1] ? renderMemory(app, Number(parts[1])) : renderMemories(app));
    }
    if (parts[0] === 'admin' && state.user.role === 'admin') {
      if (state.preview) { state.preview = false; sessionStorage.setItem('aou-preview', '0'); drawChrome(path); }
      currentView = 'admin';
      return await renderAdmin(app, parts.slice(1));
    }
    if (parts[0] === 'account') { currentView = 'account'; return renderAccount(); }
    if (parts[0] !== 'journey') { location.hash = '#/journey'; return; }
    if (currentView !== 'journey' || !app.querySelector('.timeline-page')) await renderJourney(app);
    currentView = 'journey';
  } catch (e) {
    if (e.status === 401) { state.user = null; location.hash = '#/login'; return route(); }
    closeChapter();
    currentView = '';
    app.replaceChildren(el('div', { class: 'panel empty' }, el('h2', { text: 'This page could not be opened' }), el('p', { class: 'muted', text: e.message }),
      el('a', { class: 'btn', href: '#/journey', text: 'Back to our journey' })));
  }
}

// --- her own password (the administrator changes theirs under Admin → Settings) ---
function renderAccount() {
  const cur = el('input', { type: 'password', required: true, autocomplete: 'current-password' });
  const nxt = el('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' });
  const again = el('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' });
  const err = el('p', { class: 'error' });
  const btn = el('button', { class: 'btn', type: 'submit', text: 'Save my new password' });
  app.replaceChildren(el('div', { class: 'auth' },
    icon('heart', 'auth-heart'),
    el('h1', { text: 'My password' }),
    el('p', { class: 'quote', text: 'Make it yours.' }),
    el('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (nxt.value !== again.value) { err.textContent = 'The two new passwords are not the same.'; return; }
      btn.disabled = true;
      try {
        await changeMyPassword(state.user.email, cur.value, nxt.value);
        cur.value = nxt.value = again.value = '';
        toast('Your new password is saved.');
        location.hash = '#/journey';
      } catch (ex) { err.textContent = ex.message; } finally { btn.disabled = false; }
    } },
    field('Current password', cur), field('New password (8+ characters)', nxt), field('New password again', again),
    err, btn),
  ));
}

/** Force the journey to be drawn again next time (after changes). */
export function invalidateJourney() { currentView = ''; }

// --- sign in -------------------------------------------------------------------
function authShell(title, subtitle, ...content) {
  app.replaceChildren(el('div', { class: 'auth' },
    icon('heart', 'auth-heart'),
    el('h1', { text: title }),
    el('p', { class: 'quote', text: subtitle }),
    el('div', { class: 'panel' }, ...content),
  ));
}

function renderLogin() {
  const email = el('input', { type: 'email', autocomplete: 'email', required: true });
  const password = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const err = el('p', { class: 'error' });
  const btn = el('button', { class: 'btn', type: 'submit', text: 'Come in' });
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      btn.disabled = true;
      try {
        await signIn(email.value, password.value);
        state.user = null;
        currentView = '';
        if (location.hash === '#/journey') route(); else location.hash = '#/journey';
      } catch (ex) { err.textContent = ex.message; } finally { btn.disabled = false; }
    },
  }, field('Email', email), field('Password', password), err, btn);
  authShell('The Art of Us', 'In every lifetime, I would still find my way to you.', form);
  email.focus();
}

function renderNewPassword() {
  const pw = el('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const err = el('p', { class: 'error' });
  authShell(state.inviting ? 'Welcome' : 'A new password',
    state.inviting ? 'Choose your password, and come in.' : 'Choose a new password to come back in.', el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        await setNewPassword(pw.value);
        state.recovering = false;
        state.user = null;
        toast(state.inviting ? 'Welcome. Your password is saved.' : 'Your new password is saved.');
        state.inviting = false;
        location.hash = '#/journey';
        route();
      } catch (ex) { err.textContent = ex.message; }
    },
  }, field(state.inviting ? 'Your password (8+ characters)' : 'New password (8+ characters)', pw), err,
  el('button', { class: 'btn', type: 'submit', text: state.inviting ? 'Save and come in' : 'Save password' })));
  pw.focus();
}

function renderPending() {
  authShell('Almost there', 'This account has not been given access.',
    el('p', { class: 'muted', text: 'Only the two accounts created first can open this site.' }),
    el('button', { type: 'button', class: 'btn ghost', text: 'Sign out', onclick: signOut }));
}

function renderNotConfigured() {
  authShell('The Art of Us', 'Almost ready.',
    el('p', { text: 'This site is not connected to its Supabase project yet.' }),
    el('p', { class: 'muted', text: 'Add the project address and anon key to public/js/config.js (see README, “Put it online”).' }));
}

if (supabase) {
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') { state.recovering = true; route(); }
    if (event === 'SIGNED_OUT') { state.user = null; }
  });
}
document.getElementById('exit-preview').addEventListener('click', () => setPreview(false));
window.addEventListener('hashchange', () => {
  // Supabase puts sign-in details in the address after a reset link; ignore those hashes.
  if (/access_token=|error_description=/.test(location.hash)) return;
  route();
});
route().catch((e) => toast(e.message, true));
