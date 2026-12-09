// The invitation she receives the first time she signs in: an envelope floats in,
// she taps it, the flap opens and the letter unfolds. The wording is written by the
// administrator in Admin → Settings ("Her invitation").
import { el, icon, reducedMotion } from './ui.js';
import { parchment } from './journey.js';
import { getSetting } from './data.js';

export const INVITE_KEY = 'invitation_letter';
const FALLBACK = 'Welcome to The Art of Us.\n\nThis is our story, one heart at a time.';
const seenKey = (userId) => `aou-invited-${userId}`;

export const hasSeenInvitation = (userId) => localStorage.getItem(seenKey(userId)) === '1';

/** Show the invitation. `remember` marks it as seen for this account on this device. */
export async function showInvitation({ userId = null, name = '', text = null } = {}) {
  const letter = (text ?? await getSetting(INVITE_KEY).catch(() => null))?.trim() || FALLBACK;
  const close = () => {
    if (userId) localStorage.setItem(seenKey(userId), '1');
    box.classList.add('leaving');
    setTimeout(() => box.remove(), reducedMotion() ? 0 : 500);
    document.removeEventListener('keydown', esc);
  };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const begin = el('button', { type: 'button', class: 'btn invite-begin', text: 'Begin our story', onclick: close });

  const hearts = el('div', { class: 'invite-hearts', 'aria-hidden': 'true' },
    Array.from({ length: 14 }, (_, i) => {
      const h = icon('heart');
      h.style.setProperty('--x', `${(i * 37) % 100}%`);
      h.style.setProperty('--d', `${(i % 7) * 0.9}s`);
      h.style.setProperty('--s', `${0.6 + (i % 4) * 0.25}`);
      return h;
    }));

  const heading = el('div', { class: 'invite-heading' },
    el('p', { class: 'invite-small', text: name ? `For ${name}` : 'For you' }),
    el('h1', { text: 'You are invited' }));

  const stage = el('div', { class: 'invite-stage' });
  const box = el('div', { class: 'invite', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Your invitation' },
    hearts, el('div', { class: 'invite-inner' }, heading, stage));

  const openLetter = () => {
    const p = parchment(letter, { unfold: !reducedMotion() });
    stage.replaceChildren(p, begin);
    begin.focus({ preventScroll: true });
  };

  if (reducedMotion()) {
    openLetter();
  } else {
    const env = el('button', { type: 'button', class: 'envelope invite-envelope', 'aria-label': 'Open your invitation' },
      el('div', { class: 'body' }), el('div', { class: 'peek' }), el('div', { class: 'pocket' }), el('div', { class: 'flap' }), icon('heart', 'seal'));
    const hint = el('p', { class: 'envelope-hint', text: 'Tap to open' });
    env.addEventListener('click', () => {
      if (env.classList.contains('open')) return;
      env.classList.add('open');
      hint.textContent = '';
      setTimeout(openLetter, 1500);
    });
    stage.append(env, hint);
  }

  document.addEventListener('keydown', esc);
  document.body.append(box);
}
