// Calendar maths on plain dates ("YYYY-MM-DD"), with no time zones involved.
// Monthly dates are always counted from the ORIGINAL start date, so a
// 31 January start gives 28/29 Feb, 31 Mar, 30 Apr ... and never drifts.

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y, m) {
  // m is 1-12
  return [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

export function parseDate(s) {
  const match = DATE_RE.exec(String(s ?? ''));
  if (!match) throw new Error(`Invalid date: ${s}`);
  const y = +match[1], m = +match[2], d = +match[3];
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) throw new Error(`Invalid date: ${s}`);
  return { y, m, d };
}

export function isValidDate(s) {
  try { parseDate(s); return true; } catch { return false; }
}

export function formatDate({ y, m, d }) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function compareDates(a, b) {
  return a < b ? -1 : a > b ? 1 : 0; // ISO strings sort correctly
}

/** Add n months to the start date, clamping the day to the month's length. */
export function addMonths(start, n) {
  const { y, m, d } = parseDate(start);
  const total = (y * 12 + (m - 1)) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return formatDate({ y: ny, m: nm, d: Math.min(d, daysInMonth(ny, nm)) });
}

function toDayNumber(s) {
  const { y, m, d } = parseDate(s);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function addDays(s, n) {
  const dt = new Date((toDayNumber(s) + n) * 86400000);
  return formatDate({ y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() });
}

export function daysBetween(a, b) {
  return toDayNumber(b) - toDayNumber(a);
}

/** Whole months completed between start and date (counted on the clamped monthly dates). */
export function monthsCompleted(start, date) {
  if (compareDates(date, start) < 0) return 0;
  const s = parseDate(start), t = parseDate(date);
  let n = (t.y - s.y) * 12 + (t.m - s.m);
  while (n > 0 && compareDates(addMonths(start, n), date) > 0) n--;
  while (compareDates(addMonths(start, n + 1), date) <= 0) n++;
  return n;
}

/** Time together as years, months and days, plus total days. */
export function durationBetween(start, date) {
  if (compareDates(date, start) < 0) return { years: 0, months: 0, days: 0, totalDays: 0, notStarted: true };
  const n = monthsCompleted(start, date);
  return {
    years: Math.floor(n / 12),
    months: n % 12,
    days: daysBetween(addMonths(start, n), date),
    totalDays: daysBetween(start, date),
    notStarted: false,
  };
}

const ORDINALS = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth',
  'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth',
  'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth'];
const TENS = { 20: 'Twenty', 30: 'Thirty', 40: 'Forty', 50: 'Fifty', 60: 'Sixty', 70: 'Seventy', 80: 'Eighty', 90: 'Ninety' };
const TENS_ORD = { 20: 'Twentieth', 30: 'Thirtieth', 40: 'Fortieth', 50: 'Fiftieth', 60: 'Sixtieth', 70: 'Seventieth', 80: 'Eightieth', 90: 'Ninetieth' };

export function ordinalWord(n) {
  if (n >= 1 && n <= 20) return ORDINALS[n];
  if (n > 20 && n < 100) {
    const t = Math.floor(n / 10) * 10, u = n % 10;
    return u === 0 ? TENS_ORD[t] : `${TENS[t]}-${ORDINALS[u]}`;
  }
  return `${n}th`;
}

export function monthlyTitle(n) {
  return `Our ${ordinalWord(n)} Month`;
}

/** Status suggested by the calendar for a chapter running from startDate to endDate. */
export function suggestedStatus(startDate, endDate, today) {
  if (endDate && compareDates(endDate, today) < 0) return 'completed';
  if (compareDates(startDate, today) <= 0) return 'current';
  return 'upcoming';
}

/**
 * Monthly chapters from the relationship start. Chapter n runs from the
 * (n-1)th monthly date to the nth monthly date (the "monthiversary").
 */
export function monthlyChapters(start, throughMonth, today) {
  const out = [];
  for (let n = 1; n <= throughMonth; n++) {
    const startDate = addMonths(start, n - 1);
    const endDate = addMonths(start, n);
    out.push({ monthIndex: n, title: monthlyTitle(n), startDate, endDate, status: suggestedStatus(startDate, endDate, today) });
  }
  return out;
}
