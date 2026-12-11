/** Supabase connection, session state and shared helpers. Public (anon/publishable) key only.
 *  Authorization is enforced by PostgreSQL (RLS + RPCs); nothing here is a security boundary. */
(() => {
  'use strict';
  const cfg = window.TROTCS_CONFIG || {};
  const url = String(cfg.supabaseUrl || ''), key = String(cfg.supabaseAnonKey || '');
  const urlOk = /^https:\/\/[a-z0-9-]{6,63}\.supabase\.(co|in)$/i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);
  const keyOk = key.length > 20 && !/^sb_secret_/i.test(key);
  const sdk = window.supabase && window.supabase.createClient;
  const configured = urlOk && keyOk && typeof sdk === 'function';
  const NEXT_KEY = 'trotcs-auth-next';
  const listeners = new Set();
  const state = { configured, session: null, member: null, ready: false, memberError: null };
  let client = null, signingOut = false, resolveReady;
  const whenReady = new Promise(r => { resolveReady = r; });

  if (configured) {
    try {
      client = sdk(url, key, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    } catch (e) { console.warn('Supabase client could not start', e); }
  }
  state.configured = !!client;

  /** Same-site relative page names only: blocks //evil.test, https://evil.test, javascript:, backslashes. */
  function safeNext(raw, fallback = 'index.html') {
    if (typeof raw !== 'string') return fallback;
    const v = raw.trim();
    if (!/^[a-z0-9][a-z0-9_-]{0,60}\.html(\?[a-zA-Z0-9=&_%.-]{0,200})?(#[a-zA-Z0-9_-]{0,60})?$/.test(v)) return fallback;
    return v;
  }
  const rememberNext = raw => { try { sessionStorage.setItem(NEXT_KEY, safeNext(raw)); } catch { /* storage blocked */ } };
  const takeNext = () => { let v = ''; try { v = sessionStorage.getItem(NEXT_KEY) || ''; sessionStorage.removeItem(NEXT_KEY); } catch { /* ignore */ } return safeNext(v); };
  const pageUrl = name => new URL(name, location.href).href;

  const ERRORS = [
    [/invalid login credentials|invalid_credentials/i, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'],
    [/email not confirmed|email_not_confirmed/i, 'ยังไม่ได้ยืนยันอีเมล กรุณาเปิดลิงก์ในอีเมลที่เราส่งให้ก่อน'],
    [/user already registered|already been registered|user_already_exists/i, 'อีเมลนี้มีบัญชีอยู่แล้ว ลองเข้าสู่ระบบหรือกด “ลืมรหัสผ่าน”'],
    [/password should be at least|weak_password|password is too short/i, 'รหัสผ่านสั้นหรือคาดเดาง่ายเกินไป ใช้อย่างน้อย 8 ตัวอักษร'],
    [/same password|same_password/i, 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม'],
    [/rate limit|over_email_send_rate_limit|too many requests|over_request_rate_limit/i, 'ส่งคำขอบ่อยเกินไป กรุณารอสักครู่แล้วลองอีกครั้ง'],
    [/signups? not allowed|signup_disabled/i, 'ขณะนี้ปิดรับสมัครสมาชิกใหม่'],
    [/unable to validate email|invalid format|validation_failed/i, 'รูปแบบอีเมลไม่ถูกต้อง'],
    [/jwt expired|refresh_token_not_found|invalid refresh token|session_not_found|session expired/i, 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง'],
    [/failed to fetch|networkerror|network request failed|load failed|fetch failed/i, 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง'],
    [/revision_conflict/, 'มีผู้ดูแลคนอื่นบันทึกรายการนี้ไปก่อนแล้ว ข้อมูลที่คุณกรอกยังอยู่ ตรวจสอบเวอร์ชันล่าสุดก่อนบันทึกอีกครั้ง'],
    [/about_exists/, 'มีหน้าเกี่ยวกับเราอยู่แล้ว กรุณาโหลดหน้าใหม่แล้วแก้ไขของเดิม'],
    [/reason_required/, 'กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร'],
    [/cannot_modify_self/, 'ไม่สามารถเปลี่ยนสิทธิ์หรือระงับบัญชีของตัวเองได้'],
    [/owner_protected/, 'บัญชีเจ้าของระบบแก้ไขผ่านหน้านี้ไม่ได้'],
    [/owner_required/, 'เฉพาะเจ้าของระบบ (owner) เท่านั้นที่แต่งตั้งหรือปลดผู้ดูแล (admin) ได้'],
    [/owner_not_assignable/, 'ไม่สามารถกำหนดบทบาทเจ้าของระบบผ่านหน้านี้ได้'],
    [/no_change/, 'ไม่มีการเปลี่ยนแปลง'],
    [/member_not_found|not_found/, 'ไม่พบรายการนี้ อาจถูกลบไปแล้ว'],
    [/invalid_content/, 'ข้อมูลไม่ถูกต้องหรือยาวเกินกำหนด กรุณาตรวจสอบแล้วลองอีกครั้ง'],
    [/album_needs_photo/, 'อัลบั้มที่เผยแพร่ต้องมีภาพอย่างน้อย 1 ภาพ'],
    [/unknown_media/, 'ไม่พบภาพที่เลือก อาจถูกลบไปแล้ว กรุณาเลือกภาพใหม่'],
    [/upload_missing/, 'ไฟล์ภาพยังอัปโหลดไม่สำเร็จ กรุณาลองอีกครั้ง'],
    [/forbidden|permission denied|row-level security|42501|not authorized|unauthorized/i, 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ หรือสิทธิ์ถูกเปลี่ยนไปแล้ว'],
    [/exceeded the maximum allowed size|payload too large|too large/i, 'ไฟล์ใหญ่เกินกำหนดของระบบจัดเก็บไฟล์'],
    [/mime type|invalid_mime_type/i, 'ชนิดไฟล์ไม่ได้รับอนุญาต ใช้ได้เฉพาะ JPEG, PNG และ WebP'],
  ];
  function errorMessage(err) {
    const text = [err?.message, err?.code, err?.error_description, err?.details, err?.hint].filter(Boolean).join(' | ');
    for (const [re, th] of ERRORS) if (re.test(text)) return th;
    if (text) console.warn('[trotcs] unmapped error:', text);
    return 'เกิดข้อผิดพลาดที่ไม่คาดคิด กรุณาลองอีกครั้ง หากยังไม่หายให้แจ้งผู้ดูแล';
  }

  const emit = reason => listeners.forEach(fn => { try { fn(state, reason); } catch (e) { console.error(e); } });
  const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };

  async function loadMember() {
    state.member = null; state.memberError = null;
    const uid = state.session?.user?.id;
    if (!client || !uid) return;
    const { data, error } = await client.from('members').select('id,display_name,email,role,status,created_at').eq('id', uid).maybeSingle();
    if (error) { state.memberError = error; return; }
    state.member = data || null;
  }
  const isStaff = () => state.member?.status === 'active' && ['owner', 'admin'].includes(state.member.role);

  async function applySession(session, reason) {
    state.session = session || null;
    await loadMember();
    state.ready = true; resolveReady(state); emit(reason);
  }

  if (client) {
    client.auth.onAuthStateChange((event, session) => {
      // Never await other Supabase calls inside this callback (SDK deadlock); defer instead.
      setTimeout(async () => {
        if (event === 'INITIAL_SESSION') return;
        const had = !!state.session;
        if (event === 'SIGNED_OUT') {
          const expired = had && !signingOut; signingOut = false;
          await applySession(null, expired ? 'expired' : 'signed-out');
        } else if (event === 'PASSWORD_RECOVERY') { await applySession(session, 'recovery'); }
        else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') { state.session = session; emit(event); }
        else if (event === 'SIGNED_IN') { if (state.session?.user?.id !== session?.user?.id) await applySession(session, 'signed-in'); else state.session = session; }
      }, 0);
    });
    client.auth.getSession().then(({ data }) => applySession(data.session, 'initial')).catch(e => { console.warn(e); applySession(null, 'initial'); });
  } else { state.ready = true; resolveReady(state); }

  async function guarded(fn) { if (!client) throw new Error('not_configured'); return fn(client); }
  const api = {
    configured: state.configured, state, whenReady, onChange, isStaff, safeNext, rememberNext, takeNext, pageUrl, errorMessage,
    get client() { return client; },
    async signIn(email, password) {
      const { error } = await guarded(c => c.auth.signInWithPassword({ email, password })); if (error) throw error;
    },
    async signUp(email, password, displayName) {
      const { data, error } = await guarded(c => c.auth.signUp({ email, password, options: { data: { display_name: displayName }, emailRedirectTo: pageUrl('auth-callback.html') } }));
      if (error) throw error; return { needsConfirmation: !data.session };
    },
    async signInGoogle() {
      const { error } = await guarded(c => c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: pageUrl('auth-callback.html') } })); if (error) throw error;
    },
    async signOut() {
      signingOut = true;
      const { error } = await guarded(c => c.auth.signOut());
      if (error) { signingOut = false; throw error; }
    },
    async requestReset(email) {
      const { error } = await guarded(c => c.auth.resetPasswordForEmail(email, { redirectTo: pageUrl('reset-password.html') })); if (error) throw error;
    },
    async updatePassword(password) { const { error } = await guarded(c => c.auth.updateUser({ password })); if (error) throw error; },
  };
  window.TrotcsBackend = api;
})();
