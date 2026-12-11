-- TROTCS UN 2.1 — operator-only procedures (not exposed to the API roles)

create function public.bootstrap_owner(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_confirmed timestamptz;
  v_email     text;
begin
  select email_confirmed_at, email into v_confirmed, v_email from auth.users where id = p_user;
  if not found then raise exception 'user_not_found: %', p_user; end if;
  if v_confirmed is null then raise exception 'email_not_confirmed: confirm the account before making it owner'; end if;
  insert into public.members (id, display_name, email) values (p_user, split_part(coalesce(v_email, ''), '@', 1), lower(v_email))
  on conflict (id) do nothing;
  update public.members set role = 'owner', status = 'active', updated_at = now() where id = p_user;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (null, 'owner.bootstrap', 'member', p_user::text, jsonb_build_object('email', v_email));
end
$$;
revoke all on function public.bootstrap_owner(uuid) from public, anon, authenticated, service_role;
