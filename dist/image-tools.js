/** Client-side image validation and resizing (JPEG/PNG/WebP in → JPEG ≤1600px out).
 *  The same limits are enforced again by the Storage bucket (type, 5 MB) and by storage policies (file name pattern).
 *  Pure helpers are exported for unit tests; process() needs a browser (createImageBitmap + canvas). */
(() => {
  'use strict';
  const LIMITS = Object.freeze({ maxBytes: 10 * 1024 * 1024, maxPixels: 40e6, maxEdge: 1600, minEdge: 64, quality: 0.85, outputMaxBytes: 5 * 1024 * 1024 });
  const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

  /** Identify by magic bytes, never by file name or declared type alone (blocks SVG/HTML renamed to .jpg). */
  function sniffType(b) {
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png';
    if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
    return null;
  }
  const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const u16be = (b, o) => (b[o] << 8) | b[o + 1];
  const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  /** Read width/height from the header without decoding, so decompression bombs are refused cheaply. */
  function readDimensions(b, type = sniffType(b)) {
    try {
      if (type === 'image/png') return { width: u32be(b, 16), height: u32be(b, 20) };
      if (type === 'image/webp') {
        const f = String.fromCharCode(...b.slice(12, 16));
        if (f === 'VP8X') return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
        if (f === 'VP8 ') return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
        if (f === 'VP8L') { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
        return null;
      }
      if (type === 'image/jpeg') {
        let o = 2;
        while (o + 9 < b.length) {
          if (b[o] !== 0xff) { o++; continue; }
          const m = b[o + 1];
          if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { o += 2; continue; }
          if (m === 0xff) { o++; continue; }
          if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(m)) return { height: u16be(b, o + 5), width: u16be(b, o + 7) };
          o += 2 + u16be(b, o + 2);
        }
      }
    } catch { /* fall through */ }
    return null;
  }
  const fitSize = (w, h, max = LIMITS.maxEdge) => {
    const scale = Math.min(1, max / Math.max(w, h));
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
  };
  /** Cheap checks before reading the file. Returns a Thai message or ''. */
  function checkFile(file) {
    if (!file) return 'ไม่พบไฟล์';
    if (!ALLOWED.includes(file.type)) return 'รองรับเฉพาะไฟล์ JPEG, PNG และ WebP';
    if (file.size <= 0) return 'ไฟล์ว่างเปล่า';
    if (file.size > LIMITS.maxBytes) return `ไฟล์ใหญ่เกิน ${LIMITS.maxBytes / 1024 / 1024} MB`;
    return '';
  }
  const checkDimensions = (w, h) => {
    if (!(w >= 1 && h >= 1)) return 'อ่านขนาดภาพไม่ได้';
    if (Math.min(w, h) < LIMITS.minEdge) return `ภาพเล็กเกินไป (ด้านสั้นอย่างน้อย ${LIMITS.minEdge} พิกเซล)`;
    if (w * h > LIMITS.maxPixels) return `ภาพมีความละเอียดสูงเกินไป (เกิน ${LIMITS.maxPixels / 1e6} ล้านพิกเซล)`;
    return '';
  };
  const fail = msg => { const e = new Error(msg); e.userMessage = msg; return e; };
  const abortIf = token => { if (token?.cancelled) { const e = new Error('cancelled'); e.name = 'AbortError'; throw e; } };

  /** @param token {cancelled:boolean} set by the caller when the editor session ends, so late results are dropped. */
  async function process(file, token) {
    let msg = checkFile(file); if (msg) throw fail(msg);
    const head = new Uint8Array(await file.slice(0, 262144).arrayBuffer()); abortIf(token);
    const real = sniffType(head);
    if (!real || real !== file.type) throw fail('เนื้อหาของไฟล์ไม่ตรงกับชนิดภาพที่รองรับ (JPEG, PNG, WebP)');
    const dims = readDimensions(head, real);
    if (dims && (msg = checkDimensions(dims.width, dims.height))) throw fail(msg);
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw fail('เปิดไฟล์ภาพนี้ไม่ได้ ไฟล์อาจเสียหาย'); }
    try {
      abortIf(token);
      if ((msg = checkDimensions(bitmap.width, bitmap.height))) throw fail(msg);
      const { width, height } = fitSize(bitmap.width, bitmap.height);
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d'); if (!ctx) throw fail('เบราว์เซอร์นี้ย่อภาพไม่ได้');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height); // flatten transparency for JPEG
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bitmap, 0, 0, width, height);
      let blob = null;
      for (const q of [LIMITS.quality, 0.7, 0.55]) {
        blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', q)); abortIf(token);
        if (blob && blob.size <= LIMITS.outputMaxBytes) break;
      }
      if (!blob || blob.size > LIMITS.outputMaxBytes) throw fail('ย่อภาพแล้วไฟล์ยังใหญ่เกินกำหนด ลองใช้ภาพอื่น');
      return { blob, width, height, previewUrl: URL.createObjectURL(blob), name: file.name };
    } finally { bitmap.close?.(); }
  }
  window.TrotcsImage = { LIMITS, ALLOWED, sniffType, readDimensions, fitSize, checkFile, checkDimensions, process };
})();
