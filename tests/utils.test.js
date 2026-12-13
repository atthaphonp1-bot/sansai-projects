const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../assets/utils.js');

test('fitDimensions ย่อด้านยาวให้เท่า maxSide และคงสัดส่วน', () => {
  assert.deepEqual(U.fitDimensions(4000, 3000, 2000), { width: 2000, height: 1500 });
  assert.deepEqual(U.fitDimensions(3000, 4000, 2000), { width: 1500, height: 2000 });
  assert.deepEqual(U.fitDimensions(4032, 3024, 1600), { width: 1600, height: 1200 });
});

test('fitDimensions ไม่ขยายรูปเล็ก', () => {
  assert.deepEqual(U.fitDimensions(800, 600, 2000), { width: 800, height: 600 });
  assert.deepEqual(U.fitDimensions(2000, 10, 2000), { width: 2000, height: 10 });
});

test('fitDimensions รูปยาวมากไม่ได้ความสูง 0', () => {
  assert.deepEqual(U.fitDimensions(100000, 10, 1000), { width: 1000, height: 1 });
});

test('fitDimensions ปฏิเสธค่าผิด', () => {
  assert.throws(() => U.fitDimensions(0, 100, 10));
  assert.throws(() => U.fitDimensions(100, NaN, 10));
  assert.throws(() => U.fitDimensions(100, 100, -1));
});

test('checkImageQuota จำกัด 10 รูป', () => {
  assert.deepEqual(U.checkImageQuota(0, 3, 10), { ok: true, accepted: 3, rejected: 0, remaining: 10 });
  assert.deepEqual(U.checkImageQuota(8, 5, 10), { ok: false, accepted: 2, rejected: 3, remaining: 2 });
  assert.deepEqual(U.checkImageQuota(10, 1, 10), { ok: false, accepted: 0, rejected: 1, remaining: 0 });
  assert.deepEqual(U.checkImageQuota(12, 1, 10), { ok: false, accepted: 0, rejected: 1, remaining: 0 });
  assert.equal(U.checkImageQuota(0, 0, 10).ok, false);
  assert.throws(() => U.checkImageQuota(-1, 1, 10));
  assert.throws(() => U.checkImageQuota(0, 1.5, 10));
  assert.throws(() => U.checkImageQuota(0, 1, 0));
});

test('nextJpegQuality', () => {
  assert.equal(U.nextJpegQuality(0.85, 900000, 1000000), null);
  assert.equal(U.nextJpegQuality(0.85, 1000000, 1000000), null);
  const q = U.nextJpegQuality(0.85, 4000000, 1000000);
  assert.equal(q, 0.4); // 0.85 * 0.5 * 0.95 = 0.40375 → 0.40
  // เกินนิดเดียวต้องลดอย่างน้อย 0.05 และเป็นทศนิยม 2 ตำแหน่งพอดี
  assert.equal(U.nextJpegQuality(0.85, 1000001, 1000000), 0.8);
  assert.equal(U.nextJpegQuality(0.5, 100000000, 1000000), 0.3);
  assert.equal(U.nextJpegQuality(0.3, 2000000, 1000000), -1);
});

test('ลูปย่อรูปจบเสมอ (จำลองขนาดไฟล์แปรตาม quality และพื้นที่)', () => {
  // จำลอง: bytes = area * quality * 1.2
  for (const [w, h] of [[4032, 3024], [8000, 6000], [12000, 9000], [640, 480]]) {
    let maxSide = 2000, q = 0.85, ok = false;
    for (let i = 0; i < 16; i++) {
      const d = U.fitDimensions(w, h, maxSide);
      const bytes = Math.round(d.width * d.height * q * 1.2);
      const next = U.nextJpegQuality(q, bytes, U.MAX_BYTES);
      if (next === null) { ok = true; assert.ok(bytes <= U.MAX_BYTES); break; }
      if (next === -1) { maxSide = Math.max(200, Math.round(Math.max(d.width, d.height) * 0.75)); q = 0.8; } else q = next;
    }
    assert.ok(ok, `ย่อ ${w}x${h} ไม่ลง`);
  }
});

test('parseDataUrl นับไบต์ถูกต้อง', () => {
  const raw = Buffer.from('hello world!!'); // 13 bytes
  const r = U.parseDataUrl('data:image/png;base64,' + raw.toString('base64'));
  assert.equal(r.mimeType, 'image/png');
  assert.equal(r.bytes, 13);
  for (let n = 1; n <= 10; n++) {
    const b = Buffer.alloc(n, 7).toString('base64');
    assert.equal(U.parseDataUrl('data:image/jpeg;base64,' + b).bytes, n);
  }
});

test('parseDataUrl ปฏิเสธไฟล์ที่ไม่ใช่รูปและข้อมูลเสีย', () => {
  assert.throws(() => U.parseDataUrl('data:text/html;base64,PGI+'));
  assert.throws(() => U.parseDataUrl('data:image/svg+xml;base64,PGI+'));
  assert.throws(() => U.parseDataUrl('data:image/jpeg,abc'));
  assert.throws(() => U.parseDataUrl('data:image/jpeg;base64,'));
  assert.throws(() => U.parseDataUrl('data:image/jpeg;base64,ab$c'));
  assert.throws(() => U.parseDataUrl('data:image/jpeg;base64,a=bc'));
  assert.throws(() => U.parseDataUrl(null));
});

test('driveImageUrl', () => {
  assert.equal(U.driveImageUrl('1AbC_dEf-1234', 800), 'https://drive.google.com/thumbnail?id=1AbC_dEf-1234&sz=w800');
  assert.throws(() => U.driveImageUrl('"><script>', 800));
});

test('parseRoute', () => {
  assert.deepEqual(U.parseRoute('#/p/m12-bag'), { view: 'project', id: 'm12-bag' });
  assert.deepEqual(U.parseRoute('#/c/1-3'), { view: 'home', cls: '1-3' });
  assert.deepEqual(U.parseRoute(''), { view: 'home', cls: null });
  assert.deepEqual(U.parseRoute('#/p/<x>'), { view: 'home', cls: null });
});

test('escapeHtml', () => {
  assert.equal(U.escapeHtml('<a href="x">\'&'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  assert.equal(U.escapeHtml(null), '');
});

test('initialOf ตัดคำนำหน้าและสระหน้า', () => {
  assert.equal(U.initialOf('เด็กหญิงกมลชนก ปันใจ'), 'ก');
  assert.equal(U.initialOf('เด็กหญิงเบญญาภา สุคันทะมาลา'), 'บ');
  assert.equal(U.initialOf('เด็กชายนพปฎล เครือคำ'), 'น');
  assert.equal(U.initialOf('เด็กหญิงแสงมน'), 'ส');
  assert.equal(U.initialOf(''), '?');
});
