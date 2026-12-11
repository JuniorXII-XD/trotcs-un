// Test double for @supabase/supabase-js. Proves UI wiring only — NOT RLS, Storage, or Auth behaviour.
(() => {
  const S = window.__mock = window.__mock || {};
  const cfg = JSON.parse(localStorage.getItem('mockCfg') || '{}');
  const me = JSON.parse(localStorage.getItem('mockUser') || 'null');
  const T = () => ({ id: me.id, email: me.email });
  S.calls = []; S.uploads = [];
  S.members = cfg.members || []; S.content = cfg.content || []; S.media = cfg.media || []; S.audit = cfg.audit || [];
  S.failUpload = false; S.failSave = null;
  const err = (message, code) => ({ error: { message, code }, data: null });
  const rank = r => ({ owner: 3, admin: 2, moderator: 1, member: 0 }[r]);
  const mine = () => me && S.members.find(m => m.id === me.id);
  const isStaff = () => mine() && mine().status === 'active' && ['owner', 'admin'].includes(mine().role);
  function builder(table) {
    const q = { f: [], order: null, lim: null, range: null, single: false };
    const run = () => {
      let rows = table === 'members' ? S.members : table === 'content' ? S.content : table === 'media' ? S.media : table === 'audit_log' ? S.audit : [];
      if (table === 'members' && !isStaff()) rows = rows.filter(r => r.id === me?.id);
      if ((table === 'audit_log') && !isStaff()) rows = [];
      if (table === 'content' && !isStaff()) rows = rows.filter(r => r.status === 'published');
      q.f.forEach(([k, op, v]) => { rows = rows.filter(r => op === 'eq' ? r[k] === v : v.includes(r[k])); });
      if (q.order) rows = [...rows].sort((a, b) => (a[q.order[0]] > b[q.order[0]] ? 1 : -1) * (q.order[1] ? 1 : -1));
      if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
      if (q.lim) rows = rows.slice(0, q.lim);
      return q.single ? { data: rows[0] || null, error: null } : { data: structuredClone(rows), error: null };
    };
    const api = { select: () => api, eq: (k, v) => (q.f.push([k, 'eq', v]), api), in: (k, v) => (q.f.push([k, 'in', v]), api),
      order: (k, o = {}) => (q.order = [k, o.ascending !== false], api), limit: n => (q.lim = n, api), range: (a, b) => (q.range = [a, b], api),
      maybeSingle: () => (q.single = true, api), then: (res, rej) => new Promise(r => setTimeout(() => r(run()), 15)).then(res, rej) };
    return api;
  }
  const audit = (action, tt, id, details) => S.audit.unshift({ id: (S.audit[0]?.id || 0) + 1, actor_id: me.id, action, target_type: tt, target_id: id, details, created_at: new Date().toISOString() });
  const rpc = async (name, a) => {
    S.calls.push([name, structuredClone(a || {})]); await new Promise(r => setTimeout(r, 20));
    if (!me) return err('not authorized', '42501');
    if (name === 'admin_member_counts') { if (!isStaff()) return err('forbidden', '42501'); const g = {}; S.members.forEach(m => { const k = m.role + '|' + m.status; g[k] = (g[k] || 0) + 1; }); return { data: Object.entries(g).map(([k, total]) => ({ role: k.split('|')[0], status: k.split('|')[1], total })), error: null }; }
    if (name === 'admin_set_member_role' || name === 'admin_set_member_status') {
      if (!isStaff()) return err('forbidden', '42501');
      const t = S.members.find(m => m.id === a.p_target); if (!t) return err('member_not_found');
      if (String(a.p_reason || '').trim().length < 5) return err('reason_required');
      if (t.id === me.id) return err('cannot_modify_self'); if (t.role === 'owner') return err('owner_protected');
      if (name === 'admin_set_member_role') {
        if (a.p_role === 'owner') return err('owner_not_assignable');
        if ((a.p_role === 'admin' || t.role === 'admin') && mine().role !== 'owner') return err('owner_required');
        if (a.p_role === t.role) return err('no_change'); const old = t.role; t.role = a.p_role; audit('member.role_changed', 'member', t.id, { from: old, to: t.role, reason: a.p_reason });
      } else { if (t.role === 'admin' && mine().role !== 'owner') return err('owner_required'); if (a.p_status === t.status) return err('no_change'); t.status = a.p_status; audit('member.status_changed', 'member', t.id, { to: t.status, reason: a.p_reason }); }
      return { data: null, error: null };
    }
    if (name === 'save_content') {
      if (!isStaff()) return err('forbidden', '42501'); if (S.failSave) return err(S.failSave, S.failSave === 'revision_conflict' ? 'PT409' : undefined);
      const JSONs = JSON.stringify(a.p_body); if (JSONs.includes('data:image')) return err('invalid_content');
      let row = a.p_id && S.content.find(c => c.id === a.p_id);
      if (row) { if (row.revision !== a.p_expected_revision) return err('revision_conflict', 'PT409'); Object.assign(row, { title: a.p_title, status: a.p_status, body: a.p_body, revision: row.revision + 1, updated_at: new Date().toISOString() }); }
      else { row = { id: crypto.randomUUID(), kind: a.p_kind, title: a.p_title, status: a.p_status, body: a.p_body, revision: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), published_at: a.p_status === 'published' ? new Date().toISOString() : null }; S.content.push(row); }
      return { data: structuredClone(row), error: null };
    }
    if (name === 'delete_content') { const i = S.content.findIndex(c => c.id === a.p_id); if (i < 0) return err('not_found'); if (S.content[i].revision !== a.p_expected_revision) return err('revision_conflict', 'PT409'); S.content.splice(i, 1); return { data: null, error: null }; }
    if (name === 'register_media') { const r = { id: crypto.randomUUID(), object_path: a.p_object_path, alt: a.p_alt, mime_type: 'image/jpeg', width: a.p_width, height: a.p_height, created_at: new Date().toISOString() }; S.media.push(r); return { data: structuredClone(r), error: null }; }
    if (name === 'list_unused_media') return { data: [], error: null };
    if (name === 'forget_media') { S.media = S.media.filter(m => !a.p_ids.includes(m.id)); return { data: a.p_ids.length, error: null }; }
    return err('unknown rpc ' + name);
  };
  const px = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"><rect width="3" height="2" fill="#075b54"/></svg>');
  const listeners = [];
  const auth = {
    getSession: async () => ({ data: { session: me ? { user: T(), access_token: 't', expires_at: 9e9 } : null }, error: null }),
    onAuthStateChange: fn => { listeners.push(fn); S.fire = (ev, s) => listeners.forEach(f => f(ev, s)); return { data: { subscription: { unsubscribe() {} } } }; },
    signInWithPassword: async c => { S.calls.push(['signIn', c.email]); return c.password === 'correct-horse-9' ? { data: {}, error: null } : { data: null, error: { message: 'Invalid login credentials' } }; },
    signUp: async c => { S.calls.push(['signUp', c.email, c.options]); return { data: { user: { identities: [{}] }, session: null }, error: null }; },
    signOut: async () => { localStorage.removeItem('mockUser'); setTimeout(() => S.fire?.('SIGNED_OUT', null), 0); return { error: null }; },
    signInWithOAuth: async o => { S.calls.push(['oauth', o]); return { data: {}, error: null }; },
    resetPasswordForEmail: async (e, o) => { S.calls.push(['reset', e, o]); return { data: {}, error: null }; },
    updateUser: async () => ({ data: {}, error: null }),
  };
  const storage = { from: () => ({
    upload: async (path, blob, opt) => { S.calls.push(['upload', path]); await new Promise(r => setTimeout(r, 30)); if (S.failUpload) return err('upload exploded'); S.uploads.push({ path, type: blob.type, size: blob.size, opt }); return { data: { path }, error: null }; },
    createSignedUrls: async paths => ({ data: paths.map(p => ({ path: p, signedUrl: px })), error: null }),
    remove: async p => { S.calls.push(['remove', p]); return { data: [], error: null }; } }) };
  window.supabase = { createClient: () => ({ auth, from: builder, rpc, storage }) };
})();
