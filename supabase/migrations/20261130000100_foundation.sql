-- TROTCS UN 2.1 — backend foundation
-- Members, content, media metadata, audit log, authorization helpers, RLS and RPCs.
-- Run once, in order, on a NEW Supabase project (SQL Editor or `supabase db push`).
--
-- Security model in one paragraph
--   * Browsers talk to the database as role `anon` or `authenticated` with the public (anon/publishable) key.
--   * Those roles can only SELECT, and only through RLS. They have NO insert/update/delete privileges on any table.
--   * Every write goes through a SECURITY DEFINER function that re-reads the caller's CURRENT role/status from
--     public.members, so suspending or demoting someone takes effect immediately, even if their JWT is still valid.
--   * Role/status changes and content changes write public.audit_log in the same transaction.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.member_role    as enum ('owner', 'admin', 'moderator', 'member');
create type public.member_status  as enum ('active', 'suspended');
create type public.content_kind   as enum ('activity', 'album', 'about', 'news');
create type public.content_status as enum ('draft', 'published');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.members (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  email        text check (email is null or char_length(email) <= 320),
  role         public.member_role   not null default 'member',
  status       public.member_status not null default 'active',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index members_role_status_idx on public.members (role, status);

create table public.content (
  id           uuid primary key default gen_random_uuid(),
  kind         public.content_kind   not null,
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  status       public.content_status not null default 'draft',
  body         jsonb not null default '{}'::jsonb,
  revision     integer not null default 1 check (revision >= 1),
  created_by   uuid references public.members (id) on delete set null,
  updated_by   uuid references public.members (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  published_at timestamptz
);
create index content_kind_status_idx on public.content (kind, status, published_at desc nulls last);
-- The About page is one document.
create unique index content_single_about on public.content (kind) where kind = 'about';

create table public.media (
  id          uuid primary key default gen_random_uuid(),
  object_path text not null unique
              check (object_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'),
  alt         text not null default '' check (char_length(alt) <= 200),
  mime_type   text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes  integer not null check (size_bytes between 1 and 5242880),
  width       integer check (width between 1 and 8000),
  height      integer check (height between 1 and 8000),
  created_by  uuid references public.members (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- Which media does each content row use? Derived from content.body by trigger; never written by clients.
create table public.content_media (
  content_id uuid not null references public.content (id) on delete cascade,
  media_id   uuid not null references public.media (id) on delete restrict,
  primary key (content_id, media_id)
);
create index content_media_media_idx on public.content_media (media_id);

-- Append-only. No foreign key on actor_id so history outlives deleted accounts.
create table public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null check (char_length(action) <= 60),
  target_type text check (target_type in ('member', 'content', 'media', 'system')),
  target_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);
create index audit_log_target_idx on public.audit_log (target_type, target_id);

-- ---------------------------------------------------------------------------
-- Content body validation (the database is the authority; the browser mirrors it for UX)
-- ---------------------------------------------------------------------------
create function public.content_text_ok(p jsonb, k text, maxlen integer)
returns boolean language sql immutable set search_path = '' as $$
  select not (p ? k) or (jsonb_typeof(p -> k) = 'string' and char_length(p ->> k) <= maxlen)
$$;

create function public.content_ref_ok(v text)
returns boolean language sql immutable set search_path = '' as $$
  select v = ''
      or v ~ '^asset:(activity_1_opt|activity_2_opt|activity_3_opt|activity_4_opt|activity_5_opt|activity_community|hero_artwork_opt)$'
      or v ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

create function public.content_date_ok(v text)
returns boolean language plpgsql stable set search_path = '' as $$
begin
  if v = '' then return true; end if;
  if v !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
  return to_char(v::date, 'YYYY-MM-DD') = v;
exception when others then
  return false;
end
$$;

create function public.content_body_valid(p_kind public.content_kind, p_body jsonb)
returns boolean language plpgsql stable set search_path = '' as $$
declare
  v_keys text[];
begin
  if p_body is null or jsonb_typeof(p_body) <> 'object' then return false; end if;

  if p_kind = 'activity' then
    v_keys := array['category', 'date', 'location', 'summary', 'body', 'cover', 'album_id'];
  elsif p_kind = 'news' then
    v_keys := array['category', 'summary', 'body', 'cover'];
  elsif p_kind = 'album' then
    v_keys := array['description', 'photos'];
  else
    v_keys := array['intro', 'sections'];
  end if;
  if exists (select 1 from jsonb_object_keys(p_body) k where k <> all (v_keys)) then return false; end if;

  if p_kind = 'activity' then
    return public.content_text_ok(p_body, 'category', 40)
       and public.content_text_ok(p_body, 'location', 160)
       and public.content_text_ok(p_body, 'summary', 400)
       and public.content_text_ok(p_body, 'body', 8000)
       and public.content_text_ok(p_body, 'date', 10)
       and public.content_date_ok(coalesce(p_body ->> 'date', ''))
       and public.content_text_ok(p_body, 'cover', 80)
       and public.content_ref_ok(coalesce(p_body ->> 'cover', ''))
       and public.content_text_ok(p_body, 'album_id', 36)
       and (coalesce(p_body ->> 'album_id', '') = ''
            or (p_body ->> 'album_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
  elsif p_kind = 'news' then
    return public.content_text_ok(p_body, 'category', 40)
       and public.content_text_ok(p_body, 'summary', 400)
       and public.content_text_ok(p_body, 'body', 8000)
       and public.content_text_ok(p_body, 'cover', 80)
       and public.content_ref_ok(coalesce(p_body ->> 'cover', ''));
  elsif p_kind = 'album' then
    if not public.content_text_ok(p_body, 'description', 800) then return false; end if;
    if p_body ? 'photos' then
      if jsonb_typeof(p_body -> 'photos') <> 'array' or jsonb_array_length(p_body -> 'photos') > 60 then return false; end if;
      if exists (
        select 1 from jsonb_array_elements(p_body -> 'photos') e
        where jsonb_typeof(e) <> 'string' or (e #>> '{}') = '' or not public.content_ref_ok(e #>> '{}')
      ) then return false; end if;
    end if;
    return true;
  else -- about
    if not public.content_text_ok(p_body, 'intro', 2000) then return false; end if;
    if p_body ? 'sections' then
      if jsonb_typeof(p_body -> 'sections') <> 'array' or jsonb_array_length(p_body -> 'sections') > 30 then return false; end if;
      if exists (
        select 1 from jsonb_array_elements(p_body -> 'sections') s
        where jsonb_typeof(s) <> 'object'
           or exists (select 1 from jsonb_object_keys(s) k where k <> all (array['title', 'body']))
           or jsonb_typeof(s -> 'title') is distinct from 'string'
           or char_length(btrim(s ->> 'title')) not between 1 and 120
           or not public.content_text_ok(s, 'body', 4000)
      ) then return false; end if;
    end if;
    return true;
  end if;
end
$$;

alter table public.content
  add constraint content_body_valid check (public.content_body_valid(kind, body)),
  add constraint content_published_album_has_photos check (
    kind <> 'album' or status = 'draft' or jsonb_array_length(coalesce(body -> 'photos', '[]'::jsonb)) >= 1
  );

-- UUIDs of uploaded media referenced by a body (legacy "asset:" names are static files, not media rows).
create function public.content_media_refs(p_kind public.content_kind, p_body jsonb)
returns uuid[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct r::uuid), '{}'::uuid[])
  from (
    select p_body ->> 'cover' as r where p_kind in ('activity', 'news')
    union all
    select e #>> '{}' from jsonb_array_elements(case when p_kind = 'album' then coalesce(p_body -> 'photos', '[]'::jsonb) else '[]'::jsonb end) e
  ) refs
  where r ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

-- ---------------------------------------------------------------------------
-- Authorization helpers. They read the CURRENT row, never JWT claims, so suspension is immediate.
-- ---------------------------------------------------------------------------
create function public.is_active_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members m
    where m.id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')
  )
$$;

create function public.media_is_published(p_media uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.content_media cm
    join public.content c on c.id = cm.content_id
    where cm.media_id = p_media and c.status = 'published'
  )
$$;

create function public.object_is_published(p_object_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.media m
    join public.content_media cm on cm.media_id = m.id
    join public.content c on c.id = cm.content_id
    where m.object_path = p_object_path and c.status = 'published'
  )
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
-- New auth user -> members row. Role and status are NEVER read from signup metadata.
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  v_name := left(btrim(regexp_replace(
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ), '[[:cntrl:]]', '', 'g')), 60);
  insert into public.members (id, display_name, email, role, status)
  values (new.id, coalesce(v_name, ''), lower(new.email), 'member', 'active')
  on conflict (id) do nothing;
  return new;
end
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.handle_user_email_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.members set email = lower(new.email), updated_at = now() where id = new.id;
  return new;
end
$$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function public.handle_user_email_change();

-- Defence in depth: even if someone later grants UPDATE by mistake, API roles cannot change role/status.
create function public.members_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' and (new.role <> 'member' or new.status <> 'active') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.id is distinct from old.id or new.role is distinct from old.role or new.status is distinct from old.status) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger members_guard_trg before insert or update on public.members
  for each row execute function public.members_guard();

create function public.audit_log_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end
$$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function public.audit_log_append_only();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.audit_log_append_only();

create function public.content_sync_media()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.content_media where content_id = new.id;
  insert into public.content_media (content_id, media_id)
  select new.id, r from unnest(public.content_media_refs(new.kind, new.body)) r;
  return null;
end
$$;
create trigger content_sync_media_trg after insert or update of body, kind on public.content
  for each row execute function public.content_sync_media();

-- ---------------------------------------------------------------------------
-- Row level security + privileges
-- ---------------------------------------------------------------------------
alter table public.members       enable row level security;
alter table public.content       enable row level security;
alter table public.media         enable row level security;
alter table public.content_media enable row level security;
alter table public.audit_log     enable row level security;

revoke all on public.members, public.content, public.media, public.content_media, public.audit_log
  from public, anon, authenticated, service_role;

-- created_by / updated_by / size_bytes are intentionally not granted: staff identity is visible only in audit_log.
grant select (id, kind, title, status, body, revision, created_at, updated_at, published_at) on public.content to anon, authenticated;
grant select (id, object_path, alt, mime_type, width, height, created_at) on public.media to anon, authenticated;
grant select (id, display_name, email, role, status, created_at, updated_at) on public.members to authenticated;
grant select on public.audit_log to authenticated;

create policy members_select_self  on public.members for select to authenticated using (id = (select auth.uid()));
create policy members_select_staff on public.members for select to authenticated using (public.is_active_staff());

create policy content_select_published on public.content for select to anon, authenticated using (status = 'published');
create policy content_select_staff     on public.content for select to authenticated using (public.is_active_staff());

create policy media_select_published on public.media for select to anon, authenticated using (public.media_is_published(id));
create policy media_select_staff     on public.media for select to authenticated using (public.is_active_staff());

create policy audit_select_staff on public.audit_log for select to authenticated using (public.is_active_staff());
-- content_media: RLS enabled, no policies, no grants -> only SECURITY DEFINER code touches it.

-- ---------------------------------------------------------------------------
-- RPC: members
-- ---------------------------------------------------------------------------
create function public.admin_set_member_role(p_target uuid, p_role public.member_role, p_reason text)
returns public.members language plpgsql security definer set search_path = '' as $$
declare
  v_actor  public.members;
  v_target public.members;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_old    public.member_role;
begin
  select * into v_actor from public.members where id = auth.uid() for share;
  if not found or v_actor.status <> 'active' or v_actor.role not in ('owner', 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_target = v_actor.id then
    raise exception 'cannot_modify_self' using errcode = '42501';
  end if;
  select * into v_target from public.members where id = p_target for update;
  if not found then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if v_target.role = 'owner' then raise exception 'owner_protected' using errcode = '42501'; end if;
  if p_role = 'owner' then raise exception 'owner_not_assignable' using errcode = '42501'; end if;
  if (v_target.role = 'admin' or p_role = 'admin') and v_actor.role <> 'owner' then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  if v_target.role = p_role then raise exception 'no_change' using errcode = '22023'; end if;

  v_old := v_target.role;
  update public.members set role = p_role, updated_at = now() where id = p_target returning * into v_target;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (v_actor.id, 'member.role_changed', 'member', p_target::text,
          jsonb_build_object('from', v_old, 'to', p_role, 'reason', v_reason));
  return v_target;
end
$$;

create function public.admin_set_member_status(p_target uuid, p_status public.member_status, p_reason text)
returns public.members language plpgsql security definer set search_path = '' as $$
declare
  v_actor  public.members;
  v_target public.members;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_old    public.member_status;
begin
  select * into v_actor from public.members where id = auth.uid() for share;
  if not found or v_actor.status <> 'active' or v_actor.role not in ('owner', 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_target = v_actor.id then
    raise exception 'cannot_modify_self' using errcode = '42501';
  end if;
  select * into v_target from public.members where id = p_target for update;
  if not found then raise exception 'member_not_found' using errcode = 'P0002'; end if;
  if v_target.role = 'owner' then raise exception 'owner_protected' using errcode = '42501'; end if;
  if v_target.role = 'admin' and v_actor.role <> 'owner' then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  if v_target.status = p_status then raise exception 'no_change' using errcode = '22023'; end if;

  v_old := v_target.status;
  update public.members set status = p_status, updated_at = now() where id = p_target returning * into v_target;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (v_actor.id, case when p_status = 'suspended' then 'member.suspended' else 'member.reactivated' end,
          'member', p_target::text, jsonb_build_object('from', v_old, 'to', p_status, 'role', v_target.role, 'reason', v_reason));
  return v_target;
end
$$;

create function public.admin_member_counts()
returns table (role public.member_role, status public.member_status, total bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select m.role, m.status, count(*) from public.members m group by m.role, m.status;
end
$$;

-- ---------------------------------------------------------------------------
-- RPC: content (optimistic concurrency via revision)
-- ---------------------------------------------------------------------------
create function public.save_content(
  p_id uuid, p_kind public.content_kind, p_title text, p_status public.content_status,
  p_body jsonb, p_expected_revision integer
) returns public.content language plpgsql security definer set search_path = '' as $$
declare
  v_actor  uuid := auth.uid();
  v_row    public.content;
  v_title  text := btrim(coalesce(p_title, ''));
  v_refs   uuid[];
  v_action text;
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(v_title) not between 1 and 120 then raise exception 'invalid_content' using errcode = '22023'; end if;
  if p_body is null or not public.content_body_valid(p_kind, p_body) then
    raise exception 'invalid_content' using errcode = '22023';
  end if;
  if p_status = 'published' and p_kind = 'album' and jsonb_array_length(coalesce(p_body -> 'photos', '[]'::jsonb)) < 1 then
    raise exception 'album_needs_photo' using errcode = '22023';
  end if;
  v_refs := public.content_media_refs(p_kind, p_body);
  if (select count(*) from public.media where id = any (v_refs)) <> coalesce(array_length(v_refs, 1), 0) then
    raise exception 'unknown_media' using errcode = '22023';
  end if;

  if p_id is null then
    begin
      insert into public.content (kind, title, status, body, revision, created_by, updated_by, published_at)
      values (p_kind, v_title, p_status, p_body, 1, v_actor, v_actor, case when p_status = 'published' then now() end)
      returning * into v_row;
    exception when unique_violation then
      raise exception 'about_exists' using errcode = 'PT409';
    end;
    v_action := case when p_status = 'published' then 'content.created_published' else 'content.created' end;
  else
    declare v_old public.content;
    begin
      select * into v_old from public.content where id = p_id for update;
      if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
      if v_old.kind <> p_kind then raise exception 'invalid_content' using errcode = '22023'; end if;
      if p_expected_revision is null or v_old.revision <> p_expected_revision then
        raise exception 'revision_conflict' using errcode = 'PT409';
      end if;
      update public.content
         set title = v_title, status = p_status, body = p_body, revision = v_old.revision + 1,
             updated_by = v_actor, updated_at = now(),
             published_at = case when p_status = 'published' and v_old.published_at is null then now() else v_old.published_at end
       where id = p_id returning * into v_row;
      v_action := case
        when v_old.status = 'draft' and p_status = 'published' then 'content.published'
        when v_old.status = 'published' and p_status = 'draft' then 'content.unpublished'
        else 'content.updated' end;
    end;
  end if;

  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (v_actor, v_action, 'content', v_row.id::text,
          jsonb_build_object('kind', v_row.kind, 'title', v_row.title, 'status', v_row.status, 'revision', v_row.revision));
  return v_row;
end
$$;

create function public.delete_content(p_id uuid, p_expected_revision integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old public.content;
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_old from public.content where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_expected_revision is null or v_old.revision <> p_expected_revision then
    raise exception 'revision_conflict' using errcode = 'PT409';
  end if;
  delete from public.content where id = p_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'content.deleted', 'content', p_id::text,
          jsonb_build_object('kind', v_old.kind, 'title', v_old.title, 'status', v_old.status, 'revision', v_old.revision));
end
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: nothing is callable by default; grant exactly what each role needs.
-- ---------------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;

-- Used inside RLS policies, so the querying role must be able to execute them.
grant execute on function public.is_active_staff()                to anon, authenticated;
grant execute on function public.media_is_published(uuid)         to anon, authenticated;
grant execute on function public.object_is_published(text)       to anon, authenticated;
grant execute on function public.content_body_valid(public.content_kind, jsonb) to authenticated;
grant execute on function public.content_text_ok(jsonb, text, integer) to authenticated;
grant execute on function public.content_ref_ok(text)             to authenticated;
grant execute on function public.content_date_ok(text)            to authenticated;
grant execute on function public.content_media_refs(public.content_kind, jsonb) to authenticated;
-- RPCs
grant execute on function public.admin_set_member_role(uuid, public.member_role, text)   to authenticated;
grant execute on function public.admin_set_member_status(uuid, public.member_status, text) to authenticated;
grant execute on function public.admin_member_counts()                                    to authenticated;
grant execute on function public.save_content(uuid, public.content_kind, text, public.content_status, jsonb, integer) to authenticated;
grant execute on function public.delete_content(uuid, integer)                            to authenticated;
