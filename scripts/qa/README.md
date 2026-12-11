Browser QA (needs `npm i -g playwright` or a local playwright install, and `npm run build && npm run dev` running on :4173).
Run from the project root: `node scripts/qa/studio.mjs`, `node scripts/qa/auth.mjs`, `node scripts/qa/pass1.mjs`.
`mock-supabase.js` is a test double: it proves UI wiring only, not RLS/Storage/Auth.
