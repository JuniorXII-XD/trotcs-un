-- OPERATOR ONLY — run in the Supabase SQL Editor (it runs as `postgres`). Not callable from the website or API.
--
-- 1. Create the account normally (register on the site and confirm the email, or sign in with Google).
-- 2. Authentication → Users → copy that user's UUID.
-- 3. Replace the placeholder below and run this file once. Nobody is made owner automatically.
--
-- The function refuses unknown or unconfirmed accounts and records the action in audit_log.
select public.bootstrap_owner('00000000-0000-0000-0000-000000000000'::uuid);
