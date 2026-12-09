// Small helpers shared by every page. Text always goes in via textContent, never as HTML.

export function el(tag, attrs = {}, ...children) {
  const node = document.createElementNS(
    ['svg', 'use', 'path'].includes(tag) ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml', tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.setAttribute('class', v);
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'value' && 'value' in node) node.value = v;
    else if (k === 'checked') node.checked = !!v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const icon = (name, cls = '') => el('svg', { class: cls, 'aria-hidden': 'true' }, el('use', { href: `#i-${name}` }));

export function heartBadge(n, cls = 'heart-badge') {
  return el('div', { class: cls, 'aria-label': `Chapter ${n}` }, icon('heart'), el('span', { text: String(n) }));
}

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(method, url, body) {
  const opts = { method, headers: { 'X-Requested-With': 'art-of-us' }, credentials: 'same-origin' };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'Something went wrong.');
  return data;
}

let toastTimer;
export function toast(message, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function niceDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
export function dateRange(a, b) {
  if (!a) return '';
  if (!b || a === b) return niceDate(a);
  return `${niceDate(a)} – ${niceDate(b)}`;
}
export function niceDateTime(isoInstant) {
  const d = new Date(isoInstant);
  return d.toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
/** ISO instant -> value for <input type="datetime-local"> in this browser's time zone. */
export function toLocalInput(isoInstant) {
  if (!isoInstant) return '';
  const d = new Date(isoInstant);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fromLocalInput(v) {
  return v ? new Date(v).toISOString() : null;
}
export function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const STATUS_LABEL = { completed: 'Completed', current: 'Now', upcoming: 'Yet to come', planned: 'Planned', confirmed: 'Confirmed' };

export function field(label, input) {
  return el('label', { class: 'field' }, el('span', { text: label }), input);
}

/** Show a confirm dialog using the browser's built-in one (works everywhere). */
export const ask = (msg) => window.confirm(msg);
