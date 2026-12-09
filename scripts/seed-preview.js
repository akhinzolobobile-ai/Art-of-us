// Builds a throwaway TEST database in .preview-data/ so the site can be tried
// without touching the real one in data/. Everything here is labelled TEST.
// Test logins are written to .preview-data/test-accounts.json (git-ignored).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { openDatabase, setSetting } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { monthlyChapters, addMonths, formatDate } from '../src/dates.js';

const dir = path.resolve('.preview-data');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
const db = openDatabase(path.join(dir, 'art-of-us.db'));

const accounts = {
  admin: { username: 'test-admin', password: `test-${crypto.randomBytes(5).toString('hex')}` },
  partner: { username: 'test-partner', password: `test-${crypto.randomBytes(5).toString('hex')}` },
};
const addUser = (u, name, role) => db.prepare('INSERT INTO users (username, display_name, role, pass_hash) VALUES (?, ?, ?, ?)')
  .run(u.username, name, role, hashPassword(u.password));
addUser(accounts.admin, 'Test Admin', 'admin');
addUser(accounts.partner, 'Test Partner', 'partner');
fs.writeFileSync(path.join(dir, 'test-accounts.json'), JSON.stringify(accounts, null, 2));

const now = new Date();
const today = formatDate({ y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() });
const start = addMonths(today, -4);
setSetting(db, 'relationship_start', start);

const ins = db.prepare(`INSERT INTO milestones (position, title, start_date, end_date, status, published, summary, letter, month_index)
  VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`);
let pos = 1;
ins.run(pos++, 'TEST · The Talking Stage', addMonths(start, -1), start, 'completed', 'Test summary line', 'TEST LETTER\n\nThis is placeholder text used only to check the letter design.\n\nWith love,\nTest', null);
for (const c of monthlyChapters(start, 5, today)) ins.run(pos++, `TEST · ${c.title}`, c.startDate, c.endDate, c.status, '', c.status === 'upcoming' ? 'Sealed test letter' : '', c.monthIndex);

const soon = new Date(Date.now() + (2 * 86400 + 5 * 3600 + 17 * 60) * 1000).toISOString();
db.prepare(`INSERT INTO memories (title, scheduled_at, status, invitation_letter, activities) VALUES (?, ?, 'confirmed', ?, ?)`)
  .run('TEST · Confirmed activity', soon, 'TEST invitation text', 'TEST activity');
const memId = db.prepare(`INSERT INTO memories (title, scheduled_at, status, invitation_letter, her_reply, after_letter) VALUES (?, ?, 'completed', ?, ?, ?)`)
  .run('TEST · Completed date', new Date(Date.now() - 20 * 86400000).toISOString(), 'TEST invitation', 'TEST reply', 'TEST after-date letter').lastInsertRowid;
db.prepare('INSERT INTO milestone_memories (milestone_id, memory_id) VALUES (1, ?)').run(memId);
db.prepare("INSERT INTO moments (milestone_id, kind, text) VALUES (1, 'moment', 'TEST moment'), (1, 'message', 'TEST special message')").run();
db.close();
console.log(`Test preview data written to ${dir}`);
