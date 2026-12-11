# Setup: Supabase → Vercel (do these yourself; no secret ever goes in chat or Git)

## 1. Supabase project
1. supabase.com → New project. Save the DB password in your password manager only.
2. **SQL Editor** → run each file from `supabase/migrations/` in filename order: `20261130000100_foundation.sql`, `20261130000200_storage.sql`, `20261130000300_operator.sql`. Each must finish without error.
3. **Project Settings → API**: copy **Project URL** and the **anon / publishable** key. These two are public. NEVER copy `service_role` or `sb_secret_…` anywhere in this project (the build refuses them).

## 2. Auth settings (Authentication → …)
- **Providers → Email**: enabled, "Confirm email" ON. Minimum password length 8 or more.
- **URL Configuration**:
  - Site URL: `https://YOUR-DOMAIN`
  - Redirect URLs (exact): `https://YOUR-DOMAIN/auth-callback.html`, `https://YOUR-DOMAIN/reset-password.html`
  - For Vercel previews add `https://*-YOUR-TEAM.vercel.app/auth-callback.html` and `…/reset-password.html`; for local work `http://localhost:4173/auth-callback.html` and `…/reset-password.html`.
  - Open-redirect protection: the site only passes relative `*.html` names, kept in sessionStorage, so no `?next=` URLs need allow-listing.
- Email confirmation links must be opened in the **same browser** where the person registered (PKCE).
- Default Supabase email sending is rate-limited and for testing only; configure custom SMTP for real use.

## 3. Google sign-in
1. Google Cloud Console → APIs & Services → OAuth consent screen (External), add your domain.
2. Credentials → Create OAuth client ID → Web application.
   - Authorized JavaScript origins: `https://YOUR-DOMAIN` (and `http://localhost:4173` for local).
   - Authorized redirect URI: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`
3. Supabase → Authentication → Providers → Google: paste Client ID + Client secret **there** (the secret lives only in Supabase). Nothing from Google goes in Vercel or Git.

## 4. Vercel
1. Push this folder to your own Git repo (`.gitignore` already excludes `node_modules`, `public`, `.env*`).
2. Vercel → Add New Project → import the repo. Framework preset: Other. `vercel.json` already sets install `npm ci`, build `npm run build`, output `public`.
3. Settings → Environment Variables (Production + Preview): `SUPABASE_URL`, `SUPABASE_ANON_KEY` (public values). They are read **at build time** and written to `config.js`; the browser never reads Vercel env vars directly. Changing them requires a redeploy.
4. Deploy, then open `/config.js` on the live site: it should contain only the URL and anon key.

## 5. Create the first owner (never automatic)
1. Register normally on the live site and confirm the email. (Or sign in with Google.)
2. Supabase → Authentication → Users → copy that user's **UUID** (verify the email is the right person).
3. SQL Editor: `select public.bootstrap_owner('PASTE-UUID-HERE'::uuid);` (template in `supabase/operator/bootstrap-owner.sql`). It requires an existing, confirmed user and writes an `owner.bootstrap` audit row.
4. Sign in again. The account menu now shows "จัดการเนื้อหา" and "จัดการสมาชิก". The owner can then promote admins in the Members page. There is no shared default password and no first-user-becomes-owner rule.

## 6. Storage
The `media` bucket is created private by migration 200 (5 MB limit, JPEG/PNG/WebP only). Images are shown through 1-hour signed URLs, and only when the image is used by published content (or the viewer is active staff).

## Upkeep
- **Orphan images**: Studio → "ล้างภาพที่ไม่ได้ใช้" lists unreferenced images older than 1 day and deletes them (manual by design; run occasionally).
- **Revocation limit**: unpublishing or deleting stops *new* signed URLs immediately, but a URL already issued stays valid until it expires (≤ 1 h). Treat anything published as public for at least that long.
- **Rollback**: migrations are forward-only; take a Supabase backup before changing them.
