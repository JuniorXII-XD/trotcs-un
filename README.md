# TROTCS UN 2.1 — Supabase-connected site

Static HTML/CSS/JS site (no framework) with a Supabase backend: email/password + Google sign-in, member management, a content studio (activities / news / albums / about) and private image storage. Deployed on Vercel.

## What is where
- `dist/` – site source (pages, CSS, JS). `templates/` – shared header/footer (run `python3 scripts/sync-layout.py` after editing).
- `scripts/build.mjs` – copies `dist/` → `public/`, vendors the pinned Supabase SDK, writes `public/config.js` from env vars.
- `supabase/migrations/` – run in order (`…100_foundation`, `…200_storage`, `…300_operator`). `supabase/operator/bootstrap-owner.sql` – one-off owner setup.
- `docs/SETUP.md` – step-by-step Supabase + Vercel + Google setup. `docs/TESTING.md` – what was tested, what was NOT, and the manual checklist. `docs/HANDOVER.md` – admin guide and limitations.

## Local use
```bash
npm ci
cp .env.example .env.local   # optional; edit with your PUBLIC values
npm run build && npm run dev # http://localhost:4173
npm test                     # SQL migrations (PGlite) + unit tests
npm run check                # static site checks
```
Without `SUPABASE_URL`/`SUPABASE_ANON_KEY` the build still succeeds: public pages show a labelled read-only sample, and sign-in / studio / members show "setup required". Nothing pretends to work.
