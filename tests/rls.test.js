// Runs supabase/schema.sql inside a real Postgres (PGlite) with small stand-ins for
// Supabase's auth and storage schemas, then checks every privacy rule as each person.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const SUPABASE_STANDIN = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated, anon;
grant select, insert, update, delete on storage.objects to authenticated;
grant usage on schema public to authenticated, anon;
`;

const ADMIN = '00000000-0000-0000-0000-00000000000a';
const HER = '00000000-0000-0000-0000-00000000000b';
const OTHER = '00000000-0000-0000-0000-00000000000c';
let db;

async function as(who, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${who ?? ''}', false);`);
  if (who === 'anon') await db.exec("select set_config('request.jwt.claim.sub', '', false); set role anon;");
  else if (who) await db.exec('set role authenticated;');
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role;'); }
}
const rejects = (p, re) => assert.rejects(p, re);

before(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STANDIN);
  const schema = fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  await db.exec(schema);
  await db.exec(schema); // running it twice must be safe
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values
    ($1, 'him@example.test', '{"display_name":"Him"}'), ($2, 'her@example.test', '{}'), ($3, 'other@example.test', '{}')`, [ADMIN, HER, OTHER]);
  // content, written by the admin
  await as(ADMIN, `insert into milestones (id, position, title, start_date, end_date, status, published) values
    (1, 1, 'Our First Month', '2026-08-21', '2026-09-21', 'completed', true),
    (2, 2, 'Hidden draft', '2026-09-21', '2026-10-21', 'completed', false),
    (3, 3, 'Future Chapters', '2027-01-01', null, 'upcoming', true)`);
  await as(ADMIN, `insert into milestone_letters values (1, 'Open letter'), (2, 'Draft letter'), (3, 'Sealed letter')`);
  await as(ADMIN, `insert into moments (milestone_id, kind, text) values (1, 'moment', 'Seen'), (3, 'moment', 'Not yet')`);
  await as(ADMIN, `insert into media (id, sha256, path, mime, kind, original_name, size) values
    (1, 'a', 'a', 'image/png', 'image', 'open.png', 1), (2, 'b', 'b', 'image/png', 'image', 'sealed.png', 1),
    (3, 'c', 'c', 'image/png', 'image', 'loose.png', 1), (4, 'd', 'd', 'image/png', 'image', 'memory.png', 1)`);
  await as(ADMIN, `insert into storage.objects (bucket_id, name) values ('media','a'),('media','b'),('media','c'),('media','d')`);
  await as(ADMIN, `insert into milestone_media (milestone_id, media_id) values (1, 1), (3, 2)`);
  await as(ADMIN, `insert into memories (id, title, status, scheduled_at) values
    (1, 'Planned surprise', 'planned', null), (2, 'Dinner', 'completed', '2026-09-01T18:00:00Z'), (3, 'Picnic', 'confirmed', '2027-01-10T10:00:00Z')`);
  await as(ADMIN, `insert into memory_media values (2, 4)`);
  await as(ADMIN, `insert into milestone_memories values (1, 1), (1, 2)`);
  // the rows above used fixed ids; move the counters past them
  for (const t of ['milestones', 'media', 'memories']) await db.query(`select setval(pg_get_serial_sequence('public.${t}', 'id'), 100)`);
});

test('first account is the admin, second is her, later ones get no access', async () => {
  const rows = await as(ADMIN, 'select id, role, display_name from profiles order by email');
  assert.deepEqual(rows.map((r) => [r.id, r.role]), [[HER, 'partner'], [ADMIN, 'admin'], [OTHER, 'pending']]);
  assert.equal(rows.find((r) => r.id === ADMIN).display_name, 'Him');
});

test('your official date is stored', async () => {
  assert.deepEqual(await as(HER, "select value from settings where key = 'relationship_start'"), [{ value: '2026-08-21' }]);
});

test('signed-out visitors can read nothing', async () => {
  await rejects(as('anon', 'select * from milestones'), /permission denied/);
  await rejects(as('anon', 'select * from memories'), /permission denied/);
});

test('a third account sees nothing at all', async () => {
  assert.equal((await as(OTHER, 'select * from milestones')).length, 0);
  assert.equal((await as(OTHER, 'select * from memories')).length, 0);
  assert.equal((await as(OTHER, 'select * from settings')).length, 0);
  assert.equal((await as(OTHER, "select * from storage.objects")).length, 0);
});

test('she sees published chapters only', async () => {
  assert.deepEqual((await as(HER, 'select id from milestones order by id')).map((r) => Number(r.id)), [1, 3]);
  assert.deepEqual((await as(ADMIN, 'select id from milestones order by id')).map((r) => Number(r.id)), [1, 2, 3]);
});

test('upcoming chapters stay sealed: no letter, moments or photos', async () => {
  assert.deepEqual((await as(HER, 'select milestone_id from milestone_letters order by 1')).map((r) => Number(r.milestone_id)), [1]);
  assert.deepEqual((await as(HER, 'select text from moments')).map((r) => r.text), ['Seen']);
  assert.deepEqual((await as(HER, 'select media_id from milestone_media')).map((r) => Number(r.media_id)), [1]);
});

test('photos: she can open only those in her open chapters and visible dates', async () => {
  assert.deepEqual((await as(HER, 'select id from media order by id')).map((r) => Number(r.id)), [1, 4]);
  assert.deepEqual((await as(HER, 'select name from storage.objects order by name')).map((r) => r.name), ['a', 'd']);
  assert.equal((await as(ADMIN, 'select name from storage.objects')).length, 4);
});

test('she cannot upload, change or delete anything of yours', async () => {
  await rejects(as(HER, "insert into storage.objects (bucket_id, name) values ('media', 'x')"), /row-level security/);
  await rejects(as(HER, "insert into milestones (position, title, start_date, status) values (9, 'x', '2026-01-01', 'completed')"), /row-level security/);
  await rejects(as(HER, "insert into memories (title, status) values ('x', 'planned')"), /row-level security/);
  await rejects(as(HER, "insert into settings values ('relationship_start', '2020-01-01') on conflict (key) do update set value = excluded.value"), /row-level security/);
  assert.equal((await as(HER, "update milestones set title = 'changed' returning id")).length, 0);
  assert.equal((await as(HER, "update memories set title = 'changed' returning id")).length, 0);
  assert.equal((await as(HER, "update profiles set role = 'admin' returning id")).length, 0);
  assert.equal((await as(HER, 'delete from milestones returning id')).length, 0);
  assert.equal((await as(HER, 'delete from storage.objects returning id')).length, 0);
  assert.equal((await as(ADMIN, "select title from milestones where id = 1"))[0].title, 'Our First Month');
});

test('memories: planned dates stay hidden; she can write her reply and nothing else', async () => {
  assert.deepEqual((await as(HER, 'select id from memories order by id')).map((r) => Number(r.id)), [2, 3]);
  assert.deepEqual((await as(HER, 'select memory_id from milestone_memories')).map((r) => Number(r.memory_id)), [2]);
  await as(HER, "select set_her_reply(2, 'Yes, always.')");
  assert.equal((await as(ADMIN, 'select her_reply from memories where id = 2'))[0].her_reply, 'Yes, always.');
  await rejects(as(HER, "select set_her_reply(1, 'peek')"), /Not found/);
  await rejects(as(ADMIN, "select set_her_reply(2, 'not mine')"), /Only she/);
});

test('a confirmed date must have a date and time', async () => {
  await rejects(as(ADMIN, "insert into memories (title, status) values ('x', 'confirmed')"), /check constraint/);
});

test('reflections: she writes her own on visible chapters and removes only hers', async () => {
  const [mine] = await as(HER, "insert into reflections (milestone_id, text) values (1, 'I was so nervous') returning id, user_id");
  assert.equal(mine.user_id, HER);
  const [his] = await as(ADMIN, "insert into reflections (milestone_id, text) values (1, 'So was I') returning id");
  await rejects(as(HER, `insert into reflections (milestone_id, user_id, text) values (1, '${ADMIN}', 'pretending')`), /row-level security/);
  await rejects(as(HER, "insert into reflections (milestone_id, text) values (2, 'hidden chapter')"), /row-level security/);
  assert.equal((await as(HER, `delete from reflections where id = ${his.id} returning id`)).length, 0);
  assert.equal((await as(HER, `delete from reflections where id = ${mine.id} returning id`)).length, 1);
});

test('reordering: admin only, and every chapter exactly once', async () => {
  await rejects(as(HER, 'select reorder_milestones(array[3,2,1]::bigint[])'), /Only the administrator/);
  await rejects(as(ADMIN, 'select reorder_milestones(array[3,2]::bigint[])'), /exactly once/);
  await rejects(as(ADMIN, 'select reorder_milestones(array[3,3,1]::bigint[])'), /exactly once/);
  await as(ADMIN, 'select reorder_milestones(array[3,1,2]::bigint[])');
  assert.deepEqual((await as(ADMIN, 'select id from milestones order by position')).map((r) => Number(r.id)), [3, 1, 2]);
});

test('monthly chapters cannot be duplicated', async () => {
  await as(ADMIN, "insert into milestones (position, title, start_date, status, month_index) values (10, 'Our Fifth Month', '2026-12-21', 'upcoming', 5)");
  const again = await as(ADMIN, "insert into milestones (position, title, start_date, status, month_index) values (11, 'dup', '2026-12-21', 'upcoming', 5) on conflict (month_index) do nothing returning id");
  assert.equal(again.length, 0);
});

test('deleting a chapter removes its letter and links but keeps shared photos', async () => {
  await as(ADMIN, 'delete from milestones where id = 1');
  assert.equal((await as(ADMIN, 'select * from milestone_letters where milestone_id = 1')).length, 0);
  assert.equal((await as(ADMIN, 'select * from media where id = 1')).length, 1);
  // photo 1 is no longer in any open chapter, so she loses access; photo 4 stays via the completed date
  assert.deepEqual((await as(HER, 'select id from media order by id')).map((r) => Number(r.id)), [4]);
});
