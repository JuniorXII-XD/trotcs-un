# ส่งต่อ TROTCS UN ให้ทีมรุ่นต่อไป

## ก่อนแก้เว็บไซต์

1. เก็บ source และจดเวอร์ชันที่ใช้งานอยู่
2. เปิดเว็บในเครื่องตาม README และตรวจทั้ง 7 หน้า
3. ใช้เนื้อหาที่ชุมนุมรับรอง พร้อมตรวจสิทธิ์ใช้ภาพก่อนเผยแพร่ ข้อมูลใน preview ไม่ใช่ประกาศกิจกรรมจริง
4. แก้ส่วนที่เกี่ยวข้องและตรวจ `python3 scripts/check-site.py`
5. ทดสอบ keyboard, เมนูมือถือ, ภาพขยาย, ลดการเคลื่อนไหว และทั้ง 4 viewport ใน `qa/viewport.html` (เปิดด้วย `npm run dev` เท่านั้น — build สำหรับ production ไม่รวมหน้านี้)
6. เผยแพร่เวอร์ชันทดสอบ ตรวจลิงก์ HTTPS จริง แล้วบันทึกผู้แก้ไข เหตุผล และวิธีย้อนกลับ

## แผน Phase 2

1. ยืนยันเนื้อหาและนโยบายข้อมูล: ผู้อนุมัติข่าว, สิทธิ์ใช้ภาพ, ข้อมูลสมาชิกที่จำเป็น, ระยะเวลาเก็บ และช่องทางขอลบ
2. ออกแบบฐานข้อมูล users/profiles, roles, news, events, albums และ audit events แยกข้อมูลสาธารณะจากข้อมูลภายใน
3. เพิ่ม authentication จริง ตรวจ session และสิทธิ์ที่ฝั่ง server ทุกคำขอ ไม่อาศัยการซ่อนปุ่มฝั่ง browser
4. เพิ่ม CMS และบทบาท สมาชิก/ผู้เขียน/ผู้ตรวจ/ผู้ดูแล มี draft และอนุมัติก่อนเผยแพร่ พร้อมประวัติแก้ไข
5. บัญชีเจ้าของในนามหน่วยงาน, ผู้ดูแลที่ได้รับอนุญาตมากกว่าหนึ่งคน, MFA, backup, ทดสอบ restore และขั้นตอนเปลี่ยนผู้ดูแลเมื่อจบการศึกษา

## การส่งต่อประจำปี

- ตรวจว่าผู้รับผิดชอบใหม่เข้าสู่บัญชีที่ได้รับสิทธิ์ได้จริง
- ส่งต่อผ่านระบบเชิญ/บทบาท ไม่ส่งรหัสผ่านใน source หรือแชทกลุ่ม
- ถอนสิทธิ์เดิมที่ไม่จำเป็นหลังส่งต่อสำเร็จ
- ตรวจค่าใช้จ่าย โดเมน การต่ออายุ และอีเมลกู้คืนที่หน่วยงานควบคุมได้
- บันทึกตำแหน่ง backup และทดลองกู้คืน
- เก็บรายงานทดสอบและคู่มือฉบับปัจจุบันกับ source

## ขอบเขต QA

การทดสอบ viewport บน desktop browser ไม่เท่ากับทดสอบอุปกรณ์จริง ควรทดลอง Android Chrome, iOS Safari และโปรแกรมอ่านหน้าจอ รวมถึงเครือข่ายช้าก่อนเปิดระบบจริง

### Loading entrance

`dist/js/loading.js` and `dist/css/loading.css` are loaded only by `dist/index.html`. The native dialog is deliberately closed in HTML, so JavaScript failure does not hide the website. Keep its selector excluded from the generic dialog handlers in `dist/js/script.js`. The footer replay button stays hidden on other pages. Session key `trotcs-intro-seen` stores only the introduction-seen flag, not account data.

Run `node scripts/check-loading.mjs` after changing the loading lifecycle. Preserve the hard timeout and immediate Skip/Escape paths. Validate CSS using `dist/qa/viewport.html`; this is a browser viewport harness, not a real mobile-device test.

The loading transition now uses `loading-active` plus `loading-revealing` on the root. During the first phase Hero animations are reset; adding `loading-revealing` starts them while the logo shrinks. Keep the 900 ms JavaScript exit timer synchronized with the CSS collapse duration. Replay deliberately scrolls to the top so the Hero transition can be seen.


---
# Phase 2 handover (Supabase-connected)

## Roles
owner (appoints/removes admins; protected) · admin (content + manages members and moderators) · moderator (a stored role only: **no powers yet**; community post/report moderation does **not** exist) · member. Status: active / suspended. Authorization is read from the database on every request, never from login tokens, so suspension and demotion apply immediately.

## Known limitations
- Signed image URLs remain valid up to 1 h after unpublish (see SETUP).
- No draft preview on public pages; drafts are visible only in Studio.
- Member directory loads the first 1,000 members; emails of members are visible to active staff.
- Orphan image cleanup is manual.
- Moderator role has no capabilities; no community posting/reporting exists.
- Confirmation links must be opened in the same browser.
- Public pages show a labelled read-only sample only when the backend is not configured; once configured they show real published content (empty states if none).
- Real RLS/Storage/Auth/Google behaviour is untested here (see TESTING.md).
