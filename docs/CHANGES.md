# v2.1.1 — Tidy-up and bug fixes

**จัดระเบียบ:** `dist/` แยก `css/` และ `js/` (เดิมวางรวม 40+ ไฟล์ในโฟลเดอร์เดียว); ภาพต้นฉบับที่เว็บไม่ได้โหลดย้ายไป `source-assets/`; `README-V2.md` (เนื้อหาเก่า) ย้ายไป `docs/archive/`; ลบ `dist/js/home-v2.js` (ไม่มีหน้าไหนโหลด); เพิ่ม `.env.example` ที่เอกสารอ้างถึงแต่ไม่มีในไฟล์.

**บั๊กที่แก้:**
- `scripts/build.mjs` ไม่ทำอะไรเลย (ไม่สร้าง `public/`, ไม่แจ้ง error) เมื่อ path โปรเจกต์มีเว้นวรรค/อักขระไทย หรือบน Windows — เทียบ URL ผิดวิธี.
- build ล้มด้วย "Secret-looking text" เมื่อใช้ anon key แบบ JWT (legacy) เพราะตัวสแกนมองว่า JWT ทุกตัวเป็น secret — ตอนนี้ตรวจ role ใน payload (ปฏิเสธเฉพาะที่ไม่ใช่ `anon`) และมี unit test.
- `README` บอกให้ใช้ `.env.local` แต่ build ไม่อ่านไฟล์นี้ — ตอนนี้อ่านให้ (ตัวแปรจริงของ Vercel ยังมาก่อน).
- `npm run dev` ไม่มี `/qa/viewport.html` ตามที่ HANDOVER บอก (build ตัดออก) — เพิ่ม `--with-qa` ใน `dev`; `.gitignore` ไม่ ignore `dist/qa/` แล้ว.
- หน้าสมาชิก: ประวัติ (audit) แสดงชื่อผู้ทำเป็น "บัญชีที่ลบแล้ว" เมื่อโหลดเสร็จก่อนรายชื่อสมาชิก — วาดใหม่หลังรายชื่อมาถึง.
- `scripts/check-site.py` พังบน Windows (อ่านไฟล์ไทยด้วย codepage เริ่มต้น) — ระบุ UTF-8.
- `scripts/test-units.mjs` ใช้ `.pathname` ทำให้พังเมื่อ path มีเว้นวรรค/ไทย.
- `scripts/serve.mjs` เช็ก path ด้วย `startsWith(root)` ซึ่งตรงกับโฟลเดอร์พี่น้องชื่อขึ้นต้นเหมือนกัน (เช่น `public-old`).

---

# Phase 2 (v2.1) — Supabase integration

เพิ่ม: Supabase Auth (อีเมล/รหัสผ่าน + Google, PKCE, ยืนยันอีเมล, รีเซ็ตรหัสผ่าน), ฐานข้อมูลพร้อม RLS และ RPC, Storage แบบ private สำหรับภาพ, Content Studio ต่อฐานข้อมูลจริง (กิจกรรม/ข่าว/อัลบั้ม/เกี่ยวกับ), อัปโหลดภาพปก (ตรวจชนิด/ขนาด/ความละเอียด ย่อภาพ ≤1600px เป็น JPEG), หน้าจัดการสมาชิกพร้อมเหตุผลและ audit log, dropdown แบบกำหนดเอง, build script + vercel.json + .env.example, เอกสาร SETUP/TESTING.
ลบ: โหมดเดโมที่เก็บข้อมูลใน sessionStorage (`auth.js`, `content-data.js`).
แก้ระหว่างทดสอบ: ฟอร์มล็อกอินอ่านค่าหลังปิดช่องกรอก (ทำให้ล็อกอินไม่ได้), ปุ่มยืนยันในหน้าสมาชิกค้างสถานะ disabled หลังบันทึกครั้งแรก.

---

# Inspection and changes — Phase 1.1

ตรวจจาก `TROTCSUN-2.0-Phase1.zip` วันที่ 23 พฤศจิกายน 2569 (Asia/Bangkok)

## สิ่งที่พบ

โปรเจกต์เดิมเป็น static multipage HTML/CSS/JavaScript มี 7 หน้า ไม่มี package manager หรือ backend หน้าแรกมีแนวทาง tactical editorial อยู่แล้ว ส่วนหน้าภายในใช้ชุดรูปแบบเก่า มีภาพโลโก้และภาพกิจกรรมใน assets

พบลิงก์ `#` ที่ไม่ทำงาน, JavaScript อ้างถึงองค์ประกอบที่ไม่มีบนบางหน้า, การค้นหาที่ไม่ทำงานครบ, ฟอร์มสมาชิกที่เป็นต้นแบบ, โลโก้สีขาวบนพื้นขาว, ธีมหน้าภายในไม่สอดคล้องกัน และเนื้อหาผลงาน/รางวัล/จำนวนสมาชิกที่ไม่มีหลักฐานยืนยันในไฟล์

## การแก้ไข

- เก็บทั้ง 7 หน้าและภาพต้นฉบับ ใช้ palette navy `#111B67`, teal `#075B54`, gold `#F4B719`, ivory `#F6F4EE`, ink `#101820`
- จัด header/footer ร่วมและธีมทุกหน้า โดยคงโครงสร้างและองค์ประกอบจากงานเดิม
- ปรับ hero, typography, cards, breakpoint, focus ring, contrast และขนาดพื้นที่กด
- เมนูมือถือรองรับ Escape, คลิกภายนอก, ปิดหลังเลือกลิงก์ และ `aria-expanded`
- ค้นหาชื่อหน้าได้จริง มีสถานะไม่พบผล และ Ctrl/Cmd+K
- ใช้ native dialog ขยายภาพ รองรับ Enter/Escape และคืน focus ให้รูปเดิม
- เนื้อหายังแสดงเมื่อ JavaScript หรือ IntersectionObserver ไม่พร้อม
- เคารพ `prefers-reduced-motion` และเพิ่มปุ่มลดการเคลื่อนไหวท้ายหน้า
- ปิด Login/Register ตั้งแต่ HTML ระบุ Demo ชัดเจน ไม่เก็บ credentials
- แทนเนื้อหาที่ไม่มีหลักฐานด้วยสถานะรออัปเดต ลบลิงก์ติดต่อ/โซเชียล placeholder ไม่เพิ่มข้อมูลสมาชิก
- ภาพ WebP ขนาดเต็ม 7 ภาพรวมลดจาก 1,837,742 เป็น 843,558 ไบต์ (ประมาณ 54%) พร้อมรุ่น 720px และเก็บภาพต้นฉบับไว้
- เพิ่มขนาดภาพ, lazy loading, responsive images, preload hero, metadata, favicon และ noindex
- เพิ่ม template และเครื่องมือตรวจสำหรับทีมรุ่นถัดไป

แนวภาพใช้ typography หนา สีแบรนด์ และองค์ประกอบเหลี่ยมตามโจทย์ ไม่ได้นำภาพ โลโก้ หรือ asset ของ Riot มาใช้

## ยังไม่ได้ทำ

ยังไม่มี authentication, database, CMS, upload API, role authorization, member records, notification หรือระบบส่งต่อบัญชีที่ทำงานจริง ไม่ควรปลด disabled ของฟอร์มโดยยังไม่มี backend ที่ตรวจสอบแล้ว

## Phase 1.2 — Frontend visual pass (23 พฤศจิกายน 2569)

ตามคำขอล่าสุด งานรอบนี้เน้นหน้าบ้าน ไม่สร้าง ZIP และไม่เพิ่ม backend

- ปรับ hero ให้ภาพเด่นขึ้น จัดขนาดหัวเรื่องใหม่ และย่อแถบ preview บนมือถือ
- เพิ่มภาพประกอบส่วนแนะนำชุมชน และส่วนความทรงจำพร้อมแถบภาพที่เลื่อนแนวนอนได้บนมือถือ
- เปลี่ยนการ์ดทางลัดเป็นภาพด้านบน/เนื้อหาด้านล่าง เพื่ออ่านง่ายขึ้น
- หน้ากิจกรรม ข่าวสาร และเกี่ยวกับเราใช้พื้น ivory สลับหน้ามืดของแกลเลอรีและส่วนส่งต่อ
- ปรับรูปแบบการ์ดกิจกรรมหลัก ข่าวสาร และลำดับข้อความโดยคงทั้ง 7 หน้าและ assets เดิม
- เพิ่มปุ่มภาพก่อนหน้า/ถัดไปใน lightbox พร้อมแป้นลูกศรและตัวบอกตำแหน่งภาพ
- แก้ภาพพื้นหลังมือถือที่ซ้ำ และรักษาปุ่ม lightbox ให้อยู่ในกรอบโดยไม่ต้องเลื่อนหา
- ปรับ contrast ของป้ายใต้ภาพและ focus ring ให้เหมาะกับสีพื้น

ตรวจใน Chrome จริงผ่าน viewport harness: 7 หน้า × 1920×1080, 1366×768, 390×844 และ 360×800 ไม่พบ horizontal overflow ในองค์ประกอบหลัก ตรวจ navigation, Escape/focus restoration, gallery next/previous/wraparound, ปุ่มลดการเคลื่อนไหว และ console ผ่าน ไม่พบ application error ในการทดสอบนี้

เครื่องมือตรวจ source: 8 HTML รวม QA harness, 300 local references, ไม่มีลิงก์/asset ที่หายและไม่มี JavaScript syntax error การทดสอบ viewport เป็น CSS viewport บน Chrome desktop ไม่ใช่อุปกรณ์ Android/iOS จริง และไม่ใช่การรับรอง accessibility แบบครบถ้วน

## Phase 1.3 — Membership pages (23 พฤศจิกายน 2569)

- ออกแบบ Log in และ Sign up เป็นภาพคู่ฟอร์ม ใช้ภาพและโลโก้เดิม พร้อมสี navy/teal, gold และ ivory
- เพิ่มแท็บสลับหน้า ช่องชื่อ/นามสกุล อีเมล รหัสผ่าน และยืนยันรหัสผ่านตามประเภทหน้า
- บนมือถือย่อภาพเป็นแถบด้านบน และเรียงช่องชื่อเป็นแนวตั้งเมื่อจอเล็ก
- แยกงานภาพไว้ใน `dist/member.css` โดยรักษา header/footer และ URL เดิม
- ฟอร์มและปุ่มส่งยัง disabled ตั้งแต่ HTML พร้อมป้าย PREVIEW ไม่รับข้อมูล ไม่สร้างบัญชี และไม่มี backend
- ตรวจ Chrome ผ่าน viewport harness ทั้งสองหน้า × 1920×1080, 1366×768, 390×844 และ 360×800: ไม่มี horizontal overflow หรือภาพเสีย ตรวจแท็บสลับหน้า เมนูมือถือ และปุ่มลดการเคลื่อนไหวผ่าน ไม่พบ application console error (มีข้อความจาก browser extension ที่ไม่เกี่ยวกับเว็บไซต์)

ไม่มีไฟล์ ZIP สำหรับดาวน์โหลดในงานรอบนี้ การทดสอบขนาดจอยังเป็น desktop Chrome ไม่ใช่เครื่องโทรศัพท์จริง

## Phase 1.4 — Header login popup

- ย้าย Log in มาไว้ในเครื่องมือมุมขวาบน ให้เห็นโดยตรงทั้งคอมพิวเตอร์และมือถือ
- เปิด native dialog ทับหน้าเดิม พร้อมพื้นหลังเบลอ ปุ่มปิด Escape และคลิกนอกกรอบ; คืน focus ให้ปุ่มเปิดและล็อกการเลื่อนพื้นหลังขณะเปิด
- ใช้ header/footer template ร่วมทุกหน้า เก็บหน้า login/register เดิมเป็น fallback และหน้าสมัครสมาชิก
- ฟอร์มยัง disabled และแสดงสถานะ PREVIEW ไม่ส่งหรือเก็บ credentials
- ตรวจ popup ใน Chrome ที่ 1920×1080, 1366×768, 390×844, 360×800: กรอบพอดีจอ ไม่มี horizontal overflow ปุ่มเปิดยังอยู่บนแถบ header; ตรวจปุ่มปิด Escape คลิก backdrop เปิดจากเมนูมือถือ และลิงก์สมัครสมาชิก

## Phase 1.5 — Motion from Midnight Trick

- Hero เผยหัวเรื่องทีละบรรทัด ภาพค่อย ๆ เข้าที่ และข้อความ/ปุ่มตามมา โดยไม่บล็อกการใช้งานหรือเพิ่มหน้า loading
- แยก reveal ของภาพ หัวข้อ และข้อความ พร้อมจังหวะเหลื่อมบนคอม; ลดระยะและยกเลิก delay บนมือถือ
- ภาพปกการ์ดหน้าแรกเอียงเล็กน้อยตามเมาส์ มีแสง Ivory–Gold; ข้อความอยู่นิ่ง ไม่ติดตามนิ้วบนมือถือ ไม่มี animation loop ขณะว่าง
- Login เปิด 280 ms และปิด 180 ms รองรับการขัดจังหวะ กดปิดซ้ำ และเปิดใหม่; ใช้โหมดลดการเคลื่อนไหวทั้งจากระบบและปุ่มในเว็บ
- คงข้อมูล รูปภาพ ลิงก์ และฟอร์ม demo ที่ปิดรับข้อมูล

Validation: `python3 scripts/check-site.py` ตรวจ 8 HTML / 320 local references ผ่าน; `node scripts/check-motion.mjs` ตรวจ lifecycle ของ popup, cancellation, reduced motion, mouse/touch และการบล็อก submit ผ่าน ตัวทดสอบใช้ DOM adapter ไม่ใช่ browser rendering test

รอบนี้ browser runtime เปิดไม่ได้ (`Browser tool runtime unavailable`) จึงยังไม่ได้ยืนยันงานภาพ/เฟรมเรต/ขนาดจอในเบราว์เซอร์สำหรับ Phase 1.5 ผล browser QA ในหัวข้อก่อนหน้าเป็นของรุ่นก่อน

## Phase 1.6 — Loading entrance (2026-11-24)

- Added homepage-only Navy/Gold native dialog with original logo, scan line, animated headline and indeterminate loading bar. No fabricated progress percentage.
- First visit in a tab: minimum 1.5 seconds; replay: 3 seconds; slow or failed assets cannot block beyond 3.88 seconds including exit. Hero entrance waits behind the overlay.
- Skip button and Escape dismiss immediately. Replay restores keyboard focus. Reduced-motion preference and direct anchor links bypass the introduction; no JavaScript leaves the page accessible.
- Added a homepage footer replay control. Kept the loading lifecycle separate from other shared dialogs; no backend or authentication changes.
- Browser QA: real Chromium, iframe CSS viewports 1920×1080, 1366×768, 390×844 and 360×800: loading dialog width/height match viewport without internal overflow. Inspected mobile visuals; tested replay, skip, Escape, automatic close, manual reduced-motion bypass, and existing Login popup. No site-origin console errors observed (browser extension errors excluded).
- Static checks: 8 HTML documents, 323 local references, no errors. Existing motion checks pass. New deterministic loading checks cover stalled/failed resources, blocked storage, focus return, repeat visits, anchor bypass, system reduced-motion changes and page-exit cleanup. These are logic checks, not physical-device or OS-preference browser tests.

## Phase 1.7 — Spinning logo into Hero (2026-11-24)

- Replaced the editorial loading title and scan bar with the original logo rotating inside a subtle gold orbit.
- Logo contracts to a small point over 900 ms while the background fades and the Hero image/headline entrances start simultaneously. Hero animations reset behind the loader, including when replaying from the footer; replay returns to the top of the page.
- Normal intro holds for 2 seconds when resources are ready. Hard timeout remains 3.5 seconds plus 0.9 seconds exit. Skip/Escape, reduced-motion bypass and focus restoration remain available.
- Browser checks passed at CSS viewports 390×844, 360×800, 1366×768 and 1920×1080. Observed logo spin, collapse and hero-unfold active together during the exit phase; no viewport overflow. Skip, Escape, replay, automatic close and manual reduced motion verified. No site-origin console errors.
- Updated lifecycle tests verify that the Hero-reveal phase begins before the dialog closes and that failed resources still release the page. Existing static and motion checks pass.

## Phase 1.8 — Touch highlight (2026-11-24)

- Set the inherited WebKit tap highlight to transparent across the shared theme and suppress outlines only when focus is not `:focus-visible`.
- Preserve existing gold/teal keyboard focus indicators, text input focus, and button hover/active styles.
- Chromium verification: clicked button has no outline; Tab-selected link has a visible gold outline; computed tap highlight is transparent. Static link/asset checks pass. Android hardware was not directly tested.

## 29 พฤศจิกายน 2026 — ปรับภาษาไทยและอังกฤษ

ปรับข้อความทั้ง 9 หน้า รวมถึงป๊อปอัปเข้าสู่ระบบ ตัวกรอง ฟอร์มผู้ดูแล และข้อความแจ้งสถานะ ให้กระชับและเป็นธรรมชาติ ใช้คำเรียกแบบร่าง/หน้าตัวอย่างให้สอดคล้องกัน รักษาป้ายเวอร์ชันทดลองและข้อจำกัดของระบบสมาชิกไว้ ข้อมูลตั้งต้นใน JavaScript และ HTML ใช้ข้อความเดียวกัน ไม่เปลี่ยนข้อมูลที่ผู้ใช้ทดลองแก้ไว้ในแท็บเดิม
