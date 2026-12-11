/** Member management + audit history for active owners/admins.
 *  Buttons are hidden/disabled as a courtesy only: the database functions re-check actor, target, role, status and reason. */
(() => {
  'use strict';
  const B = window.TrotcsBackend, C = window.TrotcsContent, DD = window.TrotcsDropdown; if (!B || !C) return;
  const e = C.escape, $ = id => document.getElementById(id);
  const ROLE_TH = { owner: 'เจ้าของระบบ', admin: 'ผู้ดูแล', moderator: 'ผู้ช่วยดูแล', member: 'สมาชิก' };
  const STATUS_TH = { active: 'ใช้งานอยู่', suspended: 'ถูกระงับ' };
  const ACTION_TH = { 'member.role_changed': 'เปลี่ยนบทบาท', 'member.suspended': 'ระงับบัญชี', 'member.reactivated': 'คืนสถานะบัญชี', 'owner.bootstrap': 'ตั้งเจ้าของระบบ (ผู้ดูแลระบบ)',
    'content.created': 'สร้างเนื้อหา (แบบร่าง)', 'content.created_published': 'สร้างและเผยแพร่เนื้อหา', 'content.updated': 'แก้ไขเนื้อหา', 'content.published': 'เผยแพร่เนื้อหา', 'content.unpublished': 'ยกเลิกเผยแพร่เนื้อหา', 'content.deleted': 'ลบเนื้อหา',
    'media.registered': 'อัปโหลดภาพ', 'media.cleanup': 'ล้างไฟล์ที่ไม่ได้ใช้' };
  const KIND_TH = { activity: 'กิจกรรม', news: 'ข่าวสาร', album: 'อัลบั้ม', about: 'เกี่ยวกับเรา' };
  const PAGE = 50;
  const gate = $('studioGate'), app = $('studioApp'), listBox = $('memberList'), dialog = $('memberDialog'), form = $('memberForm');
  let members = [], byId = new Map(), counts = [], started = false, loadError = '', pending = null, audit = [], auditEnd = false, auditBusy = false, auditSeq = 0, listSeq = 0;
  const me = () => B.state.member, myRole = () => me()?.role;

  function showGate(title, text, actions = []) {
    app.hidden = true; gate.hidden = false; $('gateTitle').textContent = title; $('gateText').textContent = text;
    const box = $('gateActions'); box.replaceChildren(...actions.map(([label, href, primary]) => { const a = document.createElement(href ? 'a' : 'button'); a.className = 'cms-btn' + (primary ? ' primary' : ''); a.textContent = label; if (href) a.href = href; else a.type = 'button'; return a; })); return box;
  }
  function evaluate() {
    const s = B.state;
    if (!B.configured) return showGate('ยังไม่ได้ตั้งค่าระบบหลังบ้าน', 'เว็บไซต์ยังไม่ได้เชื่อมต่อ Supabase จึงยังไม่มีข้อมูลสมาชิกให้จัดการ ดูวิธีตั้งค่าใน docs/SETUP.md');
    if (!s.ready) return showGate('กำลังตรวจสอบสิทธิ์…', 'กรุณารอสักครู่');
    if (!s.session) return showGate('กรุณาเข้าสู่ระบบ', 'หน้านี้สำหรับเจ้าของระบบและผู้ดูแลของชุมนุม', [['เข้าสู่ระบบ', window.TrotcsAuthUI.loginUrl('members.html'), true]]);
    if (s.memberError) { const b = showGate('โหลดข้อมูลบัญชีไม่สำเร็จ', B.errorMessage(s.memberError), [['ลองอีกครั้ง', null, true]]); b.firstChild.addEventListener('click', () => location.reload()); return; }
    if (!s.member) return showGate('ไม่พบข้อมูลสมาชิก', 'บัญชีนี้ยังไม่มีข้อมูลสมาชิกในระบบ กรุณาติดต่อผู้ดูแล');
    if (s.member.status === 'suspended') return showGate('บัญชีถูกระงับ', 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลของชุมนุม', [['กลับหน้าแรก', 'index.html']]);
    if (!B.isStaff()) return showGate('บัญชีนี้ไม่มีสิทธิ์จัดการสมาชิก', `บทบาทของคุณคือ “${ROLE_TH[s.member.role] || s.member.role}” เฉพาะเจ้าของระบบและผู้ดูแลเท่านั้นที่เข้าหน้านี้ได้ (ผู้ช่วยดูแลยังไม่มีสิทธิ์จัดการสมาชิก)`, [['กลับหน้าแรก', 'index.html']]);
    gate.hidden = true; app.hidden = false; $('studioRole').textContent = (ROLE_TH[s.member.role] || '').toUpperCase();
    if (!started) { started = true; loadMembers(); loadAudit(true); }
  }

  /* ---------------- directory ---------------- */
  async function loadMembers() {
    const my = ++listSeq; listBox.innerHTML = '<div class="content-empty" role="status" aria-busy="true"><p>กำลังโหลดรายชื่อ…</p></div>';
    try {
      const [{ data: rows, error }, { data: cnt, error: e2 }] = await Promise.all([
        B.client.from('members').select('id,display_name,email,role,status,created_at').order('created_at', { ascending: false }).range(0, 999),
        B.client.rpc('admin_member_counts')]);
      if (error) throw error; if (e2) throw e2; if (my !== listSeq) return;
      members = rows; byId = new Map(rows.map(m => [m.id, m])); counts = cnt; loadError = '';
      if (audit.length) renderAudit(); // names come from the member list; the audit request often finishes first
    } catch (err) { if (my !== listSeq) return; loadError = B.errorMessage(err); }
    render();
  }
  const total = (pred = () => true) => counts.filter(pred).reduce((n, c) => n + Number(c.total), 0);
  function renderCounts() {
    const tile = (label, n, note) => `<div><span>${label}</span><strong>${n}</strong><small>${note}</small></div>`;
    $('memberCounts').innerHTML = loadError ? '' : tile('สมาชิกทั้งหมด', total(), 'ทุกบทบาท') + tile('ใช้งานอยู่', total(c => c.status === 'active'), 'เข้าใช้งานได้') + tile('ถูกระงับ', total(c => c.status === 'suspended'), 'ไม่มีสิทธิ์ใช้งาน') + tile('ทีมดูแล', total(c => ['owner', 'admin', 'moderator'].includes(c.role)), `owner ${total(c => c.role === 'owner')} · admin ${total(c => c.role === 'admin')} · moderator ${total(c => c.role === 'moderator')}`);
  }
  /** What may this actor TRY to do? (UI hint only; the RPCs decide.) */
  function permissions(m) {
    const actor = myRole(), self = m.id === me().id;
    if (self) return { role: false, status: false, why: 'ไม่สามารถแก้ไขบัญชีของตัวเอง' };
    if (m.role === 'owner') return { role: false, status: false, why: 'บัญชีเจ้าของระบบแก้ไขผ่านหน้านี้ไม่ได้' };
    if (m.role === 'admin' && actor !== 'owner') return { role: false, status: false, why: 'เฉพาะเจ้าของระบบจัดการผู้ดูแลได้' };
    return { role: true, status: true, why: '' };
  }
  function render() {
    renderCounts();
    if (loadError) { listBox.innerHTML = `<div class="content-empty"><h3>โหลดรายชื่อไม่สำเร็จ</h3><p>${e(loadError)}</p><button class="cms-btn" type="button" id="retryMembers">ลองอีกครั้ง</button></div>`; $('memberCount').textContent = ''; $('retryMembers').addEventListener('click', loadMembers); return; }
    const q = $('memberSearch').value.trim().toLocaleLowerCase('th'), role = $('roleFilter').value, st = $('statusFilter').value;
    const items = members.filter(m => (!role || m.role === role) && (!st || m.status === st) && `${m.display_name} ${m.email || ''}`.toLocaleLowerCase('th').includes(q));
    $('memberCount').textContent = `${items.length} จาก ${members.length} คน${members.length >= 1000 ? ' (แสดงสูงสุด 1,000 คนแรก)' : ''}`;
    listBox.innerHTML = items.length ? items.map(card).join('') : '<div class="content-empty"><h3>ไม่พบสมาชิกที่ตรงกัน</h3><p>ลองเปลี่ยนคำค้นหาหรือตัวกรอง</p></div>';
  }
  function card(m) {
    const p = permissions(m), self = m.id === me().id, nm = m.display_name || m.email || 'ไม่ระบุชื่อ';
    const act = (kind, label, ok) => `<button class="cms-btn ${kind === 'status' && m.status === 'active' ? 'danger-outline' : ''}" type="button" data-${kind}="${e(m.id)}" ${ok ? '' : 'disabled'} ${ok ? '' : `title="${e(p.why)}"`} aria-label="${e(label)} ${e(nm)}">${label}</button>`;
    return `<article class="studio-row member-row"><span class="member-avatar" aria-hidden="true">${e([...nm][0]?.toUpperCase() || '?')}</span><div class="studio-row-copy"><span class="studio-type">${e(ROLE_TH[m.role])}${self ? ' · คุณ' : ''}</span><h3>${e(nm)}</h3><p>${e(m.email || '')} · สมัครเมื่อ ${e(C.dayLabel(m.created_at))}</p></div><span class="status-pill ${m.status === 'suspended' ? 'draft' : 'published'}">${STATUS_TH[m.status]}</span><div class="row-actions">${act('role', 'เปลี่ยนบทบาท', p.role)}${act('status', m.status === 'active' ? 'ระงับ' : 'คืนสถานะ', p.status)}</div>${p.why ? `<p class="why-locked">${e(p.why)}</p>` : ''}</article>`;
  }

  /* ---------------- change dialog (confirmation + mandatory reason) ---------------- */
  function openDialog(kind, id) {
    const m = byId.get(id); if (!m) return; const p = permissions(m); if (!p[kind]) return;
    pending = { kind, id, busy: false, returnFocus: document.activeElement }; const nm = m.display_name || m.email;
    $('memberConfirm').disabled = false; $('memberCancel').disabled = false; form.setAttribute('aria-busy', 'false');
    $('memberError').textContent = ''; $('memberReason').value = ''; $('memberReason').removeAttribute('aria-invalid');
    if (kind === 'role') {
      const actorOwner = myRole() === 'owner', opts = [['admin', 'ผู้ดูแล (admin)'], ['moderator', 'ผู้ช่วยดูแล (moderator)'], ['member', 'สมาชิก (member)']];
      $('memberDialogEyebrow').textContent = 'CHANGE ROLE'; $('memberDialogTitle').textContent = 'เปลี่ยนบทบาท';
      $('memberDialogSummary').textContent = `${nm} · ตอนนี้เป็น “${ROLE_TH[m.role]}”`;
      $('memberDialogFields').innerHTML = `<label class="editor-field">บทบาทใหม่<select name="role" data-dropdown>${opts.map(([v, t]) => `<option value="${v}" ${v === m.role ? 'disabled' : ''} ${v === 'admin' && !actorOwner ? 'disabled' : ''} ${v === (m.role === 'member' ? 'moderator' : 'member') ? 'selected' : ''}>${t}${v === 'admin' && !actorOwner ? ' — เฉพาะเจ้าของระบบ' : ''}${v === m.role ? ' — บทบาทปัจจุบัน' : ''}</option>`).join('')}</select></label>`;
      $('memberConfirm').textContent = 'ยืนยันเปลี่ยนบทบาท'; $('memberConfirm').className = 'cms-btn primary';
    } else {
      const suspend = m.status === 'active';
      $('memberDialogEyebrow').textContent = suspend ? 'SUSPEND ACCOUNT' : 'REACTIVATE ACCOUNT'; $('memberDialogTitle').textContent = suspend ? 'ระงับบัญชี' : 'คืนสถานะบัญชี';
      $('memberDialogSummary').textContent = suspend ? `${nm} จะเข้าใช้งานส่วนที่ต้องมีสิทธิ์ไม่ได้ทันที แม้ยังล็อกอินค้างอยู่` : `${nm} จะกลับมาใช้งานตามบทบาท “${ROLE_TH[m.role]}” ได้อีกครั้ง`;
      $('memberDialogFields').innerHTML = ''; $('memberConfirm').textContent = suspend ? 'ยืนยันระงับบัญชี' : 'ยืนยันคืนสถานะ'; $('memberConfirm').className = `cms-btn ${suspend ? 'danger' : 'primary'}`;
    }
    DD?.enhanceAll($('memberDialogFields')); dialog.showModal(); (form.elements.namedItem('role') || $('memberReason')).focus?.();
  }
  const closeDialog = () => { const f = pending?.returnFocus; pending = null; dialog.close(); f?.isConnected && f.focus({ preventScroll: true }); };
  $('memberCancel').addEventListener('click', closeDialog); $('memberDialogClose').addEventListener('click', closeDialog);
  dialog.addEventListener('cancel', ev => { ev.preventDefault(); if (!pending?.busy) closeDialog(); });
  form.addEventListener('submit', async ev => {
    ev.preventDefault(); const my = pending; if (!my || my.busy) return;
    const reason = $('memberReason').value.trim(), err = $('memberError');
    if (reason.length < 5) { err.textContent = 'กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร'; $('memberReason').setAttribute('aria-invalid', 'true'); $('memberReason').focus(); return; }
    my.busy = true; $('memberConfirm').disabled = true; $('memberCancel').disabled = true; form.setAttribute('aria-busy', 'true'); err.textContent = '';
    try {
      const m = byId.get(my.id);
      if (my.kind === 'role') { const role = form.elements.namedItem('role').value; const { error } = await B.client.rpc('admin_set_member_role', { p_target: my.id, p_role: role, p_reason: reason }); if (error) throw error; }
      else { const { error } = await B.client.rpc('admin_set_member_status', { p_target: my.id, p_status: m.status === 'active' ? 'suspended' : 'active', p_reason: reason }); if (error) throw error; }
      closeDialog(); $('memberCount').textContent = 'บันทึกแล้ว กำลังโหลดรายชื่อใหม่…'; await Promise.all([loadMembers(), loadAudit(true)]);
    } catch (ex) { err.textContent = B.errorMessage(ex); if (/owner|forbidden|member_not_found|no_change|cannot_modify/.test(ex.message || '')) loadMembers(); }
    finally { if (pending === my) { my.busy = false; $('memberConfirm').disabled = false; $('memberCancel').disabled = false; form.setAttribute('aria-busy', 'false'); } }
  });
  listBox.addEventListener('click', ev => { const r = ev.target.closest('[data-role]'), s = ev.target.closest('[data-status]'); if (r && !r.disabled) openDialog('role', r.dataset.role); if (s && !s.disabled) openDialog('status', s.dataset.status); });
  ['memberSearch'].forEach(id => $(id).addEventListener('input', render)); ['roleFilter', 'statusFilter'].forEach(id => $(id).addEventListener('change', render));

  /* ---------------- audit history ---------------- */
  const who = id => { if (!id) return 'ผู้ดูแลระบบ (SQL)'; const m = byId.get(id); return m ? (m.display_name || m.email) : `บัญชีที่ลบแล้ว (${id.slice(0, 8)})`; };
  async function loadAudit(reset) {
    if (auditBusy && !reset) return; const my = ++auditSeq; auditBusy = true;
    if (reset) { audit = []; auditEnd = false; }
    $('auditStatus').textContent = 'กำลังโหลดประวัติ…'; $('auditMore').disabled = true;
    try {
      let q = B.client.from('audit_log').select('id,actor_id,action,target_type,target_id,details,created_at').order('id', { ascending: false }).limit(PAGE);
      const t = $('auditFilter').value; if (t) q = q.eq('target_type', t);
      if (!reset && audit.length) q = q.lt('id', audit[audit.length - 1].id);
      const { data, error } = await q; if (error) throw error; if (my !== auditSeq) return;
      audit = reset ? data : [...audit, ...data]; auditEnd = data.length < PAGE; $('auditStatus').textContent = '';
    } catch (ex) { if (my === auditSeq) $('auditStatus').textContent = 'โหลดประวัติไม่สำเร็จ: ' + B.errorMessage(ex); }
    finally { if (my === auditSeq) { auditBusy = false; $('auditMore').disabled = false; } }
    if (my === auditSeq) renderAudit();
  }
  function describe(a) {
    const d = a.details || {};
    if (a.action === 'member.role_changed') return `${who(a.target_id)}: ${ROLE_TH[d.from] || d.from} → ${ROLE_TH[d.to] || d.to}`;
    if (a.action === 'member.suspended' || a.action === 'member.reactivated') return who(a.target_id);
    if (a.action === 'owner.bootstrap') return d.email || who(a.target_id);
    if (a.target_type === 'content') return `${KIND_TH[d.kind] || ''} “${d.title || ''}”${d.revision ? ` (เวอร์ชัน ${d.revision})` : ''}`;
    if (a.action === 'media.cleanup') return `ลบข้อมูลภาพ ${d.rows_removed ?? 0} รายการ`;
    return '';
  }
  function renderAudit() {
    $('auditList').innerHTML = audit.length ? audit.map(a => `<li><time datetime="${e(a.created_at)}">${e(C.stampLabel(a.created_at))}</time><div><b>${e(ACTION_TH[a.action] || a.action)}</b><span>โดย ${e(who(a.actor_id))}</span><p>${e(describe(a))}</p>${a.details?.reason ? `<p class="audit-reason">เหตุผล: ${e(a.details.reason)}</p>` : ''}</div></li>`).join('') : '';
    if (!audit.length && !$('auditStatus').textContent) $('auditStatus').textContent = 'ยังไม่มีประวัติ';
    $('auditMore').hidden = auditEnd || !audit.length;
  }
  $('auditFilter').addEventListener('change', () => loadAudit(true)); $('auditMore').addEventListener('click', () => loadAudit(false));

  B.onChange((state, reason) => {
    if (reason === 'expired') { const bar = $('sessionNotice'); bar.hidden = false; bar.textContent = 'เซสชันหมดอายุหรือถูกยกเลิก กรุณาเข้าสู่ระบบอีกครั้ง'; if (!pending) { started = false; evaluate(); } return; }
    if (!pending) evaluate();
  });
  B.whenReady.then(evaluate); evaluate();
})();
