/* ฟังก์ชันล้วน ไม่แตะ DOM — ใช้ได้ทั้งในเบราว์เซอร์และในเทสต์ (node) */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Utils = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** ขนาดไฟล์สูงสุดต่อรูป (ไบต์) — ฝั่งเซิร์ฟเวอร์รับได้ถึง 1 MiB เราตั้งเป้าต่ำกว่านิดเพื่อเผื่อ */
  var MAX_BYTES = 1000000;
  var SERVER_MAX_BYTES = 1048576;

  /** ประเภทรูปของแต่ละโครงงาน และจำนวนสูงสุด */
  var KINDS = {
    cover: { label: 'รูปหน้าปก', folder: 'รูปหน้าปก', max: 1 },
    materials: { label: 'รูปอุปกรณ์', folder: 'รูปอุปกรณ์', max: 10 },
    steps: { label: 'รูปวิธีการดำเนินงาน', folder: 'รูปวิธีการดำเนินงาน', max: 10 }
  };

  // --- เขียนโดย llm-orchestrator (Groq) ตรวจด้วย tests/utils.test.js ---
  function fitDimensions(width, height, maxSide) {
    if (!Number.isFinite(width) || width <= 0) throw new Error('Width must be a positive finite number');
    if (!Number.isFinite(height) || height <= 0) throw new Error('Height must be a positive finite number');
    if (!Number.isFinite(maxSide) || maxSide <= 0) throw new Error('maxSide must be a positive finite number');
    var longer = Math.max(width, height);
    if (longer <= maxSide) {
      return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
    }
    var scale = maxSide / longer;
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale))
    };
  }

  // --- เขียนโดย llm-orchestrator (Mistral) ---
  function checkImageQuota(existingCount, selectedCount, maxCount) {
    if (!Number.isInteger(existingCount) || !Number.isInteger(selectedCount) || !Number.isInteger(maxCount) ||
        existingCount < 0 || selectedCount < 0 || maxCount < 1) {
      throw new Error('All inputs must be integers >= 0, and maxCount must be >= 1');
    }
    var remaining = Math.max(0, maxCount - existingCount);
    var accepted = Math.min(selectedCount, remaining);
    var rejected = selectedCount - accepted;
    return { ok: rejected === 0 && selectedCount > 0, accepted: accepted, rejected: rejected, remaining: remaining };
  }

  // --- เขียนโดย llm-orchestrator (Mistral) เพิ่มการปัดทศนิยมกัน 0.85000000001 ---
  function nextJpegQuality(currentQuality, byteSize, limitBytes) {
    if (byteSize <= limitBytes) return null;
    var ratio = Math.sqrt(limitBytes / byteSize) * 0.95;
    var q = Math.round(currentQuality * ratio * 100) / 100;
    if (q > currentQuality - 0.05) q = Math.round((currentQuality - 0.05) * 100) / 100;
    if (q < 0.3) return currentQuality <= 0.3 ? -1 : 0.3;
    return q;
  }

  // --- เขียนโดย llm-orchestrator (Groq) — ฟังก์ชันเดียวกันนี้ก๊อปไปใช้ใน apps-script/Code.gs ---
  function parseDataUrl(dataUrl) {
    if (typeof dataUrl !== 'string') throw new Error('Data URL must be a string');
    var PREFIX = 'data:';
    var MARKER = ';base64,';
    var ALLOWED = { 'image/jpeg': true, 'image/png': true, 'image/webp': true };
    if (dataUrl.indexOf(PREFIX) !== 0) throw new Error('Missing "data:" prefix');
    var markerPos = dataUrl.indexOf(MARKER);
    if (markerPos === -1) throw new Error('Missing ";base64," marker');
    var mimeType = dataUrl.slice(PREFIX.length, markerPos);
    if (!ALLOWED[mimeType]) throw new Error('Unsupported mime type: ' + mimeType);
    var base64 = dataUrl.slice(markerPos + MARKER.length).replace(/\s+/g, '');
    if (base64.length === 0) throw new Error('Empty base64 payload');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('Invalid base64 payload');
    var padding = /==$/.test(base64) ? 2 : /=$/.test(base64) ? 1 : 0;
    return { mimeType: mimeType, base64: base64, bytes: Math.floor(base64.length * 3 / 4) - padding };
  }

  /** URL รูปจาก Google Drive (ไฟล์ต้องแชร์แบบ "ทุกคนที่มีลิงก์") */
  function driveImageUrl(fileId, width) {
    if (!/^[A-Za-z0-9_-]{10,}$/.test(String(fileId))) throw new Error('Bad Drive file id');
    return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w' + (width || 1600);
  }

  function formatBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** แปลง location.hash เป็นเส้นทาง: '#/' → home, '#/p/<id>' → project */
  function parseRoute(hash) {
    var m = /^#\/p\/([a-z0-9-]+)\/?$/.exec(hash || '');
    if (m) return { view: 'project', id: m[1] };
    var c = /^#\/c\/([0-9]-[0-9]+)\/?$/.exec(hash || '');
    if (c) return { view: 'home', cls: c[1] };
    return { view: 'home', cls: null };
  }

  /** ตัวอักษรแรกของชื่อ (ตัดคำนำหน้าและสระหน้า) ใช้ทำวงกลมชื่อย่อ */
  function initialOf(name) {
    var s = String(name || '').replace(/^(เด็กหญิง|เด็กชาย|นางสาว|นาย|นาง|ด\.ญ\.|ด\.ช\.)\s*/, '').trim();
    var chars = Array.from(s);
    var i = 0;
    while (i < chars.length && /[เแโใไ]/.test(chars[i])) i++;
    return chars[i] || '?';
  }

  return {
    initialOf: initialOf,
    MAX_BYTES: MAX_BYTES, SERVER_MAX_BYTES: SERVER_MAX_BYTES, KINDS: KINDS,
    fitDimensions: fitDimensions, checkImageQuota: checkImageQuota,
    nextJpegQuality: nextJpegQuality, parseDataUrl: parseDataUrl,
    driveImageUrl: driveImageUrl, formatBytes: formatBytes,
    escapeHtml: escapeHtml, parseRoute: parseRoute
  };
});
