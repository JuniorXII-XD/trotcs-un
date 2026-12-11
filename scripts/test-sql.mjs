// Runs the real migrations inside an in-process PostgreSQL (PGlite) with a minimal emulation of
// Supabase's `auth` and `storage` schemas, then attacks the policies as anon / member / admin / owner / suspended.
//
// What this proves: our SQL, RLS policies, grants, triggers and RPC logic behave as designed.
// What it does NOT prove: Supabase's real Auth service, real Storage service, PostgREST or Google OAuth.
// Re-run the manual checklist in docs/TESTING.md against a real project before going live.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('../supabase/migrations/', import.meta.url);
const db = new PGlite();
let passed = 0; const failures = [];

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema storage;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb not null default '{}');
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, metadata jsonb, created_at timestamptz default now());
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name,'/'),1)-1,0)] $$;
  grant execute on function storage.foldername(text) to anon, authenticated, service_role;
  -- Supabase grants new public functions to API roles by default; reproduce that so our REVOKEs are exercised.
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
`);
for (const f of fs.readdirSync(root).sort()) await db.exec(fs.readFileSync(new URL(f, root), 'utf8'));

const U = { owner: '00000000-0000-4000-8000-000000000001', admin: '00000000-0000-4000-8000-000000000002', admin2: '00000000-0000-4000-8000-000000000003',
            mod: '00000000-0000-4000-8000-000000000004', member: '00000000-0000-4000-8000-000000000005', member2: '00000000-0000-4000-8000-000000000006',
            sneaky: '00000000-0000-4000-8000-000000000007', unconfirmed: '00000000-0000-4000-8000-000000000008' };
const esc = s => String(s).replace(/'/g, "''");
await db.exec(`insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values
 ('${U.owner}','owner@x.test',now(),'{"display_name":"Olive Owner"}'),
 ('${U.admin}','admin@x.test',now(),'{}'),('${U.admin2}','admin2@x.test',now(),'{}'),
 ('${U.mod}','mod@x.test',now(),'{}'),('${U.member}','member@x.test',now(),'{}'),('${U.member2}','member2@x.test',now(),'{}'),
 ('${U.sneaky}','sneaky@x.test',now(),'{"role":"owner","status":"active","display_name":"Evil\\u0007 Name"}'),
 ('${U.unconfirmed}','new@x.test',null,'{}')`);

async function as(who, sql, params) {
  const uid = U[who] ?? who;
  await db.exec(`reset role; set role ${who === 'anon' ? 'anon' : 'authenticated'}; select set_config('request.jwt.claim.sub', '${who === 'anon' ? '' : uid}', false)`);
  try { return await db.query(sql, params); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false)`); }
}
const sys = (sql, params) => db.query(sql, params);
const rows = async (who, sql, params) => (await as(who, sql, params)).rows;
async function fails(promise, pattern) {
  try { await promise; } catch (e) { assert.match(String(e.message), pattern, `wrong error: ${e.message}`); return; }
  assert.fail(`expected failure matching ${pattern}`);
}
async function test(name, fn) { try { await fn(); passed++; console.log('PASS', name); } catch (e) { failures.push(name); console.log('FAIL', name, '\n  ', e.message.split('\n')[0]); } }

// ---- Setup: roles are assigned by the operator only -------------------------------------------------
await test('signup: metadata cannot grant roles; new members are member/active; control chars stripped', async () => {
  const r = (await sys(`select role, status, display_name from public.members where id='${U.sneaky}'`)).rows[0];
  assert.equal(r.role, 'member'); assert.equal(r.status, 'active'); assert.equal(r.display_name, 'Evil Name');
  assert.equal((await sys(`select count(*)::int c from public.members where role <> 'member'`)).rows[0].c, 0, 'first user must not be owner');
});
await test('bootstrap_owner: refuses unconfirmed / unknown, works for confirmed, not callable by API roles', async () => {
  await fails(sys(`select public.bootstrap_owner('${U.unconfirmed}')`), /email_not_confirmed/);
  await fails(sys(`select public.bootstrap_owner('11111111-1111-4111-8111-111111111111')`), /user_not_found/);
  await fails(as('member', `select public.bootstrap_owner('${U.member}')`), /permission denied/);
  await fails(as('anon', `select public.bootstrap_owner('${U.member}')`), /permission denied/);
  await sys(`select public.bootstrap_owner('${U.owner}')`);
  assert.equal((await sys(`select role from public.members where id='${U.owner}'`)).rows[0].role, 'owner');
  assert.equal((await sys(`select count(*)::int c from public.audit_log where action='owner.bootstrap'`)).rows[0].c, 1);
});
// operator seeds an admin directly (SQL editor runs as postgres, allowed by members_guard)
await sys(`update public.members set role='admin' where id in ('${U.admin}','${U.admin2}')`);
await sys(`update public.members set role='moderator' where id='${U.mod}'`);

// ---- Direct table attacks --------------------------------------------------------------------------------
await test('members cannot update their own role/status or insert/delete members directly', async () => {
  await fails(as('member', `update public.members set role='owner' where id='${U.member}'`), /permission denied/);
  await fails(as('member', `update public.members set status='suspended' where id='${U.member2}'`), /permission denied/);
  await fails(as('member', `insert into public.members (id, role) values (gen_random_uuid(), 'owner')`), /permission denied/);
  await fails(as('member', `delete from public.members where id='${U.owner}'`), /permission denied/);
  await fails(as('admin', `update public.members set role='owner' where id='${U.admin}'`), /permission denied/);
});
await test('members_guard blocks role change even for a role that WAS granted UPDATE (service_role mistake)', async () => {
  await sys(`grant select, update on public.members to service_role`);
  await db.exec(`reset role; set role service_role`);
  await fails(db.query(`update public.members set role='owner' where id='${U.member}'`), /forbidden/);
  await db.exec(`reset role; revoke select, update on public.members from service_role`);
});
await test('anon: no access to members, audit_log, content_media; members see only themselves', async () => {
  await fails(as('anon', `select * from public.members`), /permission denied/);
  await fails(as('anon', `select * from public.audit_log`), /permission denied/);
  await fails(as('anon', `select * from public.content_media`), /permission denied/);
  assert.deepEqual((await rows('member', `select id from public.members`)).map(r => r.id), [U.member]);
  assert.equal((await rows('mod', `select id from public.members`)).length, 1, 'moderators get no directory');
  assert.equal((await rows('member', `select id from public.audit_log`)).length, 0);
});
await test('staff can read directory and audit log', async () => {
  assert.ok((await rows('admin', `select id from public.members`)).length >= 8);
  assert.ok((await rows('owner', `select id from public.audit_log`)).length >= 1);
});

// ---- Role management -------------------------------------------------------------------------------------
const setRole = (who, target, role, reason = 'Because of a test') => as(who, `select * from public.admin_set_member_role($1,$2,$3)`, [U[target], role, reason]);
const setStatus = (who, target, status, reason = 'Because of a test') => as(who, `select * from public.admin_set_member_status($1,$2,$3)`, [U[target], status, reason]);
await test('role changes: reason mandatory, audited in the same transaction', async () => {
  await fails(setRole('admin', 'member', 'moderator', ''), /reason_required/);
  await fails(setRole('admin', 'member', 'moderator', 'abc'), /reason_required/);
  const before = (await sys(`select count(*)::int c from public.audit_log`)).rows[0].c;
  await setRole('admin', 'member', 'moderator', 'Helps run the Friday events');
  const a = (await sys(`select actor_id, action, target_id, details from public.audit_log order by id desc limit 1`)).rows[0];
  assert.equal(a.action, 'member.role_changed'); assert.equal(a.actor_id, U.admin); assert.equal(a.target_id, U.member);
  assert.deepEqual(a.details, { from: 'member', to: 'moderator', reason: 'Helps run the Friday events' });
  assert.equal((await sys(`select count(*)::int c from public.audit_log`)).rows[0].c, before + 1);
  await setRole('admin', 'member', 'member', 'Event finished, back to member');
});
await test('role rules: only owners appoint/remove admins; owners untouchable; no self-change; no owner assignment', async () => {
  await fails(setRole('admin', 'member', 'admin'), /owner_required/);
  await fails(setRole('admin', 'admin2', 'member'), /owner_required/);
  await fails(setRole('admin', 'owner', 'member'), /owner_protected/);
  await fails(setRole('admin', 'admin', 'member'), /cannot_modify_self/);
  await fails(setRole('owner', 'owner', 'member'), /cannot_modify_self/);
  await fails(setRole('owner', 'member', 'owner'), /owner_not_assignable/);
  await fails(setRole('mod', 'member', 'moderator'), /forbidden/);
  await fails(setRole('member', 'member2', 'moderator'), /forbidden/);
  await fails(as('anon', `select * from public.admin_set_member_role($1,'admin','long enough reason')`, [U.member]), /permission denied/);
  await fails(setRole('owner', 'member', 'moderator', 'x'.repeat(501)), /reason_required/);
  await setRole('owner', 'member2', 'admin', 'Trusted second admin for events');
  assert.equal((await sys(`select role from public.members where id='${U.member2}'`)).rows[0].role, 'admin');
  await setRole('owner', 'member2', 'member', 'Stepping down from admin');
  await fails(setRole('owner', 'member2', 'member'), /no_change/);
});
await test('suspension rules: admin cannot suspend admin/owner/self; suspended staff lose privileges immediately', async () => {
  await fails(setStatus('admin', 'admin2', 'suspended'), /owner_required/);
  await fails(setStatus('admin', 'owner', 'suspended'), /owner_protected/);
  await fails(setStatus('admin', 'admin', 'suspended'), /cannot_modify_self/);
  await fails(setStatus('admin', 'member', 'suspended', ' '), /reason_required/);
  // Admin2 works, then is suspended by the owner; the SAME (still valid) session loses access at once.
  const c = await as('admin2', `select * from public.save_content(null,'news','Before suspension','draft','{}'::jsonb,null)`);
  assert.equal(c.rows[0].revision, 1);
  await setStatus('owner', 'admin2', 'suspended', 'Account used from an unknown device');
  await fails(as('admin2', `select * from public.save_content(null,'news','After suspension','draft','{}'::jsonb,null)`), /forbidden/);
  assert.equal((await rows('admin2', `select id from public.members`)).length, 1, 'suspended admin lost the directory');
  assert.equal((await rows('admin2', `select id from public.content`)).length, 0, 'suspended admin lost draft access');
  assert.equal((await rows('admin2', `select status from public.members where id='${U.admin2}'`))[0].status, 'suspended', 'can still see own status');
  await fails(setRole('admin2', 'member', 'moderator'), /forbidden/);
  await setStatus('owner', 'admin2', 'active', 'Verified with the member in person');
  assert.equal((await rows('admin2', `select id from public.members`)).length >= 8, true);
  const log = (await sys(`select action from public.audit_log where target_id='${U.admin2}' order by id`)).rows.map(r => r.action);
  assert.deepEqual(log, ['member.suspended', 'member.reactivated']);
  await setStatus('admin', 'member2', 'suspended', 'Repeated spam reports'); await setStatus('admin', 'member2', 'active', 'Spam reports were mistaken');
});
await test('admin_member_counts: staff only', async () => {
  const r = await rows('admin', `select * from public.admin_member_counts()`);
  assert.ok(r.some(x => x.role === 'owner' && Number(x.total) === 1));
  await fails(as('member', `select * from public.admin_member_counts()`), /permission denied|forbidden/);
});

// ---- Content ---------------------------------------------------------------------------------------------
const save = (who, id, kind, title, status, body, rev) => as(who, `select * from public.save_content($1,$2,$3,$4,$5::jsonb,$6)`, [id, kind, title, status, JSON.stringify(body), rev]);
let actId;
await test('content: draft invisible to anon/member, visible to staff; publish exposes it', async () => {
  const r = (await save('admin', null, 'activity', 'Camp day', 'draft', { category: 'ชุมนุม', date: '2026-12-24', location: 'Hall', summary: 's', body: 'b', cover: 'asset:activity_1_opt', album_id: '' }, null)).rows[0];
  actId = r.id; assert.equal(r.revision, 1); assert.equal(r.published_at, null);
  assert.equal((await rows('anon', `select id from public.content where id=$1`, [actId])).length, 0);
  assert.equal((await rows('member', `select id from public.content where id=$1`, [actId])).length, 0);
  assert.equal((await rows('admin', `select id from public.content where id=$1`, [actId])).length, 1);
  const p = (await save('admin', actId, 'activity', 'Camp day', 'published', r.body, 1)).rows[0];
  assert.equal(p.revision, 2); assert.ok(p.published_at);
  assert.equal((await rows('anon', `select id from public.content where id=$1`, [actId])).length, 1);
  await save('admin', actId, 'activity', 'Camp day', 'draft', r.body, 2);
  assert.equal((await rows('anon', `select id from public.content where id=$1`, [actId])).length, 0, 'unpublish hides again');
});
await test('content: anon cannot read author columns or write anything', async () => {
  await fails(as('anon', `select created_by from public.content`), /permission denied/);
  await fails(as('anon', `select * from public.content`), /permission denied/);
  await fails(as('anon', `insert into public.content (kind,title,body) values ('news','x','{}')`), /permission denied/);
  await fails(as('admin', `insert into public.content (kind,title,body) values ('news','x','{}')`), /permission denied/);
  await fails(as('admin', `update public.content set status='published' where id=$1`, [actId]), /permission denied/);
  await fails(as('admin', `delete from public.content where id=$1`, [actId]), /permission denied/);
  await fails(save('member', null, 'news', 'Hi', 'published', {}, null), /forbidden/);
  await fails(save('mod', null, 'news', 'Hi', 'published', {}, null), /forbidden/);
  await fails(as('anon', `select * from public.save_content(null,'news','x','published','{}'::jsonb,null)`), /permission denied/);
});
await test('content: optimistic concurrency (stale revision rejected, nothing overwritten)', async () => {
  const cur = (await rows('admin', `select revision from public.content where id=$1`, [actId]))[0].revision; // 3
  const body = { category: 'ชุมนุม', date: '', location: '', summary: 'by admin', body: '', cover: '', album_id: '' };
  await save('owner', actId, 'activity', 'Owner edit', 'draft', body, cur);
  await fails(save('admin', actId, 'activity', 'Stale edit', 'draft', body, cur), /revision_conflict/);
  await fails(save('admin', actId, 'activity', 'No revision', 'draft', body, null), /revision_conflict/);
  assert.equal((await rows('admin', `select title from public.content where id=$1`, [actId]))[0].title, 'Owner edit');
  await fails(as('admin', `select public.delete_content($1,$2)`, [actId, cur]), /revision_conflict/);
});
await test('content: server-side body validation', async () => {
  const bad = [
    ['activity', { evil: '<script>' }], ['activity', { summary: 'x'.repeat(401) }], ['activity', { date: '2026-02-30' }], ['activity', { date: 'tomorrow' }],
    ['activity', { cover: '../../etc/passwd' }], ['activity', { cover: 'https://evil.test/x.png' }], ['activity', { summary: 5 }],
    ['news', { cover: 'asset:nope' }], ['album', { photos: 'not-array' }], ['album', { photos: [1] }], ['album', { photos: Array(61).fill('asset:activity_1_opt') }],
    ['about', { sections: [{ title: '', body: '' }] }], ['about', { sections: [{ title: 't', body: 'b', extra: 1 }] }], ['about', { intro: 'x'.repeat(2001) }],
  ];
  for (const [k, b] of bad) await fails(save('admin', null, k, 'T', 'draft', b, null), /invalid_content/, JSON.stringify(b));
  await fails(save('admin', null, 'album', 'Empty', 'published', { description: '', photos: [] }, null), /album_needs_photo/);
  await fails(save('admin', null, 'news', 'T'.repeat(121), 'draft', {}, null), /invalid_content/);
  await fails(save('admin', null, 'news', '   ', 'draft', {}, null), /invalid_content/);
  await fails(save('admin', null, 'news', 'T', 'draft', { cover: '11111111-1111-4111-8111-111111111111' }, null), /unknown_media/);
  await fails(save('admin', actId, 'news', 'Wrong kind', 'draft', {}, 4), /invalid_content/);
  await save('admin', null, 'album', 'Draft empty album ok', 'draft', { description: '', photos: [] }, null);
});
await test('about page is a singleton', async () => {
  await save('admin', null, 'about', 'About', 'published', { intro: 'hi', sections: [{ title: 'a', body: 'b' }] }, null);
  await fails(save('admin', null, 'about', 'About 2', 'published', { intro: 'hi', sections: [] }, null), /about_exists/);
});
await test('delete_content: revision-checked, staff only, audited', async () => {
  const n = (await save('admin', null, 'news', 'Temp', 'draft', {}, null)).rows[0];
  await fails(as('member', `select public.delete_content($1,$2)`, [n.id, 1]), /forbidden/);
  await as('admin', `select public.delete_content($1,$2)`, [n.id, 1]);
  assert.equal((await sys(`select count(*)::int c from public.content where id=$1`, [n.id])).rows[0].c, 0);
  assert.equal((await sys(`select action from public.audit_log where target_id=$1 order by id desc limit 1`, [n.id])).rows[0].action, 'content.deleted');
});

// ---- Storage / media ---------------------------------------------------------------------------------------
const uuid = () => crypto.randomUUID();
const upload = (who, name, bucket = 'media') => as(who, `insert into storage.objects (bucket_id, name, owner, metadata) values ($1,$2,$3,'{"mimetype":"image/jpeg","size":1234}'::jsonb)`, [bucket, name, U[who] ?? null]);
let mediaId, objPath;
await test('storage: only active staff upload, only into their own folder, only jpg/png/webp names', async () => {
  objPath = `${U.admin}/${uuid()}.jpg`;
  await upload('admin', objPath);
  await fails(upload('member', `${U.member}/${uuid()}.jpg`), /row-level security/);
  await fails(upload('mod', `${U.mod}/${uuid()}.jpg`), /row-level security/);
  await fails(upload('anon', `${U.admin}/${uuid()}.jpg`), /row-level security|permission/);
  await fails(upload('admin', `${U.owner}/${uuid()}.jpg`), /row-level security/);
  await fails(upload('admin', `${U.admin}/${uuid()}.svg`), /row-level security/);
  await fails(upload('admin', `${U.admin}/${uuid()}.html`), /row-level security/);
  await fails(upload('admin', `${U.admin}/evil.jpg`), /row-level security/);
  await fails(upload('admin', `${U.admin}/${uuid()}.jpg`, 'other'), /row-level security|foreign key/);
  await setStatus('owner', 'admin', 'suspended', 'Testing suspended upload block');
  await fails(upload('admin', `${U.admin}/${uuid()}.png`), /row-level security/);
  await setStatus('owner', 'admin', 'active', 'Testing done, reactivating admin');
});
await test('register_media: needs a real uploaded object in the caller\'s folder; size/type from storage', async () => {
  await fails(as('admin', `select * from public.register_media($1,'x',10,10)`, [`${U.admin}/${uuid()}.jpg`]), /upload_missing/);
  await fails(as('admin', `select * from public.register_media($1,'x',10,10)`, [`${U.owner}/${uuid()}.jpg`]), /forbidden/);
  await fails(as('member', `select * from public.register_media($1,'x',10,10)`, [objPath]), /permission denied|forbidden/);
  const r = (await as('admin', `select * from public.register_media($1,'  A photo  ',1600,900)`, [objPath])).rows[0];
  mediaId = r.id; assert.equal(r.alt, 'A photo'); assert.equal(r.size_bytes, 1234); assert.equal(r.mime_type, 'image/jpeg');
  await fails(as('admin', `select * from public.register_media($1,'x',10,10)`, [objPath]), /unique|duplicate/);
});
await test('private images: drafts hidden from public, visible to staff; publishing/unpublishing flips access', async () => {
  const sees = who => rows(who, `select name from storage.objects where bucket_id='media' and name=$1`, [objPath]).then(r => r.length === 1);
  assert.equal(await sees('anon'), false); assert.equal(await sees('member'), false); assert.equal(await sees('admin'), true); assert.equal(await sees('mod'), false);
  assert.equal((await rows('anon', `select id from public.media`)).length, 0);
  const n = (await save('admin', null, 'news', 'With photo', 'draft', { category: '', summary: '', body: '', cover: mediaId }, null)).rows[0];
  assert.equal(await sees('anon'), false, 'draft content must not expose its image');
  const p = (await save('admin', n.id, 'news', 'With photo', 'published', n.body, 1)).rows[0];
  assert.equal(await sees('anon'), true, 'published content exposes its image');
  assert.equal((await rows('anon', `select object_path from public.media`)).length, 1);
  await fails(as('anon', `select size_bytes from public.media`), /permission denied/);
  await save('admin', n.id, 'news', 'With photo', 'draft', p.body, 2);
  assert.equal(await sees('anon'), false, 'unpublish revokes new signed-URL minting');
  await save('admin', n.id, 'news', 'With photo', 'published', p.body, 3);
});
await test('referenced media cannot be forgotten or deleted by cleanup; unused media can', async () => {
  assert.equal((await as('admin', `select public.forget_media(array[$1::uuid])`, [mediaId])).rows[0].forget_media, 0);
  const op = `${U.admin}/${uuid()}.png`; await upload('admin', op);
  const m2 = (await as('admin', `select * from public.register_media($1,'',10,10)`, [op])).rows[0];
  assert.equal((await rows('admin', `select * from public.list_unused_media()`)).length, 0, 'fresh uploads are never listed');
  await sys(`update public.media set created_at = now() - interval '3 days' where id=$1`, [m2.id]);
  const stray = `${U.admin}/${uuid()}.webp`; await upload('admin', stray);
  await sys(`update storage.objects set created_at = now() - interval '3 days' where name=$1`, [stray]);
  const list = await rows('admin', `select * from public.list_unused_media()`);
  assert.deepEqual(list.map(r => r.kind).sort(), ['file', 'row']);
  await as('admin', `delete from storage.objects where name = any($1::text[])`, [[op, stray]]);
  assert.equal((await as('admin', `select public.forget_media(array[$1::uuid])`, [m2.id])).rows[0].forget_media, 1);
  await fails(as('member', `select * from public.list_unused_media()`), /permission denied|forbidden/);
  await as('member', `delete from storage.objects where name=$1`, [objPath]); // no policy -> deletes nothing
  assert.equal((await sys(`select count(*)::int c from storage.objects where name=$1`, [objPath])).rows[0].c, 1, 'members cannot delete files');
  await fails(sys(`delete from public.media where id=$1`, [mediaId]), /violates foreign key/);
});

// ---- Audit -----------------------------------------------------------------------------------------------
await test('audit_log is append-only and not writable by API roles', async () => {
  await fails(as('owner', `insert into public.audit_log (action) values ('forged')`), /permission denied/);
  await fails(as('owner', `update public.audit_log set action='x'`), /permission denied/);
  await fails(as('owner', `delete from public.audit_log`), /permission denied/);
  await fails(sys(`update public.audit_log set action='x'`), /append-only/);
  await fails(sys(`delete from public.audit_log`), /append-only/);
  await fails(sys(`truncate public.audit_log`), /append-only/);
});
await test('every API-callable function is explicitly granted (nothing left open to anon by default)', async () => {
  const r = (await sys(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and has_function_privilege('anon', p.oid, 'execute') order by 1`)).rows.map(x => x.proname);
  assert.deepEqual(r, ['is_active_staff', 'media_is_published', 'object_is_published']);
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log('Failed:', failures.join(' | ')); process.exit(1); }
