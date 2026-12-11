-- TROTCS UN 2.1 — private image storage
-- Bucket `media` is PRIVATE. Files are served through short-lived signed URLs, and the storage
-- policies below decide who may mint them:
--   * active owners/admins: any file (so drafts can be previewed)
--   * everyone else (including anonymous visitors): only files used by PUBLISHED content
-- Upload limits are enforced here by the storage service as well as in the browser.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Object names are `<uploader uuid>/<random uuid>.<jpg|png|webp>`. SVG/HTML names never match.
create policy media_objects_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'media' and (public.is_active_staff() or public.object_is_published(name)));

create policy media_objects_staff_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and public.is_active_staff()
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
  );

create policy media_objects_staff_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_active_staff());
-- No UPDATE policy: files are immutable; replace by uploading a new file.

-- ---------------------------------------------------------------------------
-- Media metadata RPCs
-- ---------------------------------------------------------------------------
-- Called after a successful upload. Size and type come from the storage service, not from the browser.
create function public.register_media(p_object_path text, p_alt text, p_width integer, p_height integer)
returns public.media language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_obj   storage.objects;
  v_row   public.media;
  v_mime  text;
  v_size  integer;
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_object_path is null or split_part(p_object_path, '/', 1) <> v_actor::text then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_obj from storage.objects where bucket_id = 'media' and name = p_object_path;
  if not found then raise exception 'upload_missing' using errcode = '22023'; end if;
  v_mime := v_obj.metadata ->> 'mimetype';
  v_size := (v_obj.metadata ->> 'size')::integer;
  insert into public.media (object_path, alt, mime_type, size_bytes, width, height, created_by)
  values (p_object_path, left(btrim(coalesce(p_alt, '')), 200), v_mime, v_size, p_width, p_height, v_actor)
  returning * into v_row;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (v_actor, 'media.registered', 'media', v_row.id::text, jsonb_build_object('size', v_size, 'type', v_mime));
  return v_row;
end
$$;

create function public.set_media_alt(p_id uuid, p_alt text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.media set alt = left(btrim(coalesce(p_alt, '')), 200) where id = p_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end
$$;

-- Cleanup, step 1: what can be deleted? Older than a day so in-flight uploads are never touched.
create function public.list_unused_media()
returns table (kind text, id uuid, object_path text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
    select 'row'::text, m.id, m.object_path from public.media m
     where m.created_at < now() - interval '1 day'
       and not exists (select 1 from public.content_media cm where cm.media_id = m.id)
    union all
    select 'file'::text, null::uuid, o.name from storage.objects o
     where o.bucket_id = 'media' and o.created_at < now() - interval '1 day'
       and not exists (select 1 from public.media m where m.object_path = o.name);
end
$$;

-- Cleanup, step 3 (after the browser deleted the files through the Storage API): forget the rows.
create function public.forget_media(p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.media m
   where m.id = any (p_ids)
     and not exists (select 1 from public.content_media cm where cm.media_id = m.id);
  get diagnostics v_count = row_count;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'media.cleanup', 'media', null, jsonb_build_object('rows_removed', v_count));
  return v_count;
end
$$;

do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('register_media', 'set_media_alt', 'list_unused_media', 'forget_media')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
grant execute on function public.register_media(text, text, integer, integer) to authenticated;
grant execute on function public.set_media_alt(uuid, text)                     to authenticated;
grant execute on function public.list_unused_media()                          to authenticated;
grant execute on function public.forget_media(uuid[])                          to authenticated;
