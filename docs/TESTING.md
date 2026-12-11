# Testing

## Automated (run here, all passing at handover)
| Command | Covers |
|---|---|
| `npm test` → `scripts/test-sql.mjs` | Real migrations on an in-process Postgres (PGlite) with mocked `auth`/`storage` schemas and anon/authenticated/service_role roles. 22 tests: signup metadata can't grant roles; owner bootstrap; direct-table writes denied; `members_guard`; anon sees published only; role rules (only owner appoints/removes admins, no self change, owner protected); suspension takes effect immediately; counts; draft/publish visibility; revision conflicts; body validation; single `about`; storage upload path rules; private image access flips with publication; orphan cleanup; append-only audit log; function-grant audit. |
| `npm test` → `scripts/test-units.mjs` | `safeNext` open-redirect blocking, key/URL guards, image sniffing (SVG/HTML rejected), size/megapixel limits, resize aspect, content validation parity with DB, escaping, build refuses `service_role`/`sb_secret`, no secrets in source. |
| `npm run check` | Links/assets, landmarks, motion, loading screen, cool layer, auth-form defaults. |
| Browser (Playwright, Chromium) | All 13 pages at 1280 px and 390 px: no JS errors, no horizontal overflow, no 4xx. With a **mocked** Supabase client: studio/members gates for signed-out/member/moderator/suspended; dropdown keyboard (Arrow/End/Enter/Space/Escape) incl. above a modal; cover upload rejects fake-PNG-SVG, GIF, >10 MB, 50000×50000; 3000×2000 → 1600×1067 JPEG; failed upload keeps form input and creates no row; no base64 in saves; concurrent-edit conflict box; members search/filters, mandatory reason, suspend, role change, audit entries; session expiry; login/register/forgot/Google/callback wiring; hostile `?next=`. Test files: `scripts/qa/`. |

## NOT tested against a real Supabase project (you must do this)
The mock proves UI wiring only. It does **not** prove RLS, Storage policies, real Auth emails, PKCE, Google OAuth, or CORS in production. Until the checklist below passes on your project, **do not treat this as production-ready.**

## Manual checklist on the real deployment
1. Register → confirmation email arrives → link signs you in (same browser). Wrong password → friendly error. Reset password email works; old password stops working.
2. Google sign-in lands on the site signed in; a new Google user gets role `member`.
3. A new account cannot open Studio or Members (gate shown). Using the browser console, `supabase.from('members').update({role:'owner'})` and `rpc('admin_set_member_role')` as a member must fail.
4. Bootstrap the owner (SETUP §5). Owner promotes an admin; admin cannot promote/demote admins; nobody can change their own role; owner row is locked.
5. Suspend the admin while logged in elsewhere: their next action fails immediately; reactivate restores it.
6. Studio: create draft activity with cover → not visible when logged out (page and image URL). Publish → visible. Unpublish → new image URLs denied (old signed URL lives ≤ 1 h).
7. Upload a 12 MB image, an SVG renamed .png, a 6000×7000 JPEG: first two refused, last resized.
8. Open the same item in two tabs, save in both: second shows the conflict box.
9. Cleanup dialog removes an abandoned upload. Audit page shows every role/status change with reason.
10. View source and `/config.js`: only URL + anon key; search the built site for `service_role`, `sb_secret`, Google secret.
