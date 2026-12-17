const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raw = fs.readFileSync(path.join(__dirname, '..', 'data', 'projects.json'), 'utf8');
const data = JSON.parse(raw);

test('มีห้อง ม.1/2 และ ม.1/3', () => {
  assert.deepEqual(data.classes.map(c => c.id), ['1-2', '1-3']);
});

test('ม.1/2 มี 9 โครงงานตามไฟล์ใน Drive', () => {
  assert.equal(data.projects.filter(p => p.cls === '1-2').length, 9);
});

test('ม.1/3 มี 9 โครงงานตามไฟล์ใน Drive', () => {
  assert.equal(data.projects.filter(p => p.cls === '1-3').length, 9);
});

test('ทุกโครงงานมีข้อมูลครบและรูปแบบตรงกับที่เซิร์ฟเวอร์รับ', () => {
  const ids = new Set();
  const classIds = new Set(data.classes.map(c => c.id));
  for (const p of data.projects) {
    assert.match(p.id, /^[a-z0-9-]{1,40}$/, p.id);
    assert.ok(!ids.has(p.id), 'id ซ้ำ ' + p.id);
    ids.add(p.id);
    assert.ok(classIds.has(p.cls), p.id);
    assert.ok(p.title && p.title.length <= 200, p.id);
    for (const k of ['short', 'summary']) assert.ok(typeof p[k] === 'string' && p[k].trim(), `${p.id}.${k}`);
    assert.match(p.color, /^#[0-9a-f]{6}$/i);
    assert.ok(p.members.length >= 1);
    for (const m of p.members) {
      assert.ok(Number.isInteger(m.no) && m.no > 0, p.id);
      assert.match(m.name, /^เด็ก(หญิง|ชาย)\S/, p.id);
      assert.ok(!/ -$/.test(m.name));
    }
    assert.ok(p.materials.length >= 3, p.id);
    assert.ok(p.steps.length >= 5, p.id);
    for (const k of ['independent', 'dependent', 'controlled']) {
      assert.ok(p.variables[k] && !p.variables[k].includes('|'), `${p.id}.${k}`);
    }
    assert.ok(p.table.length >= 3, p.id);
  }
});

test('เลขที่นักเรียนไม่ซ้ำกันภายในห้อง', () => {
  const seen = new Map();
  for (const p of data.projects) for (const m of p.members) {
    const key = p.cls + '#' + m.no;
    assert.ok(!seen.has(key), `เลขที่ ${m.no} ซ้ำใน ${seen.get(key)} และ ${p.id}`);
    seen.set(key, p.id);
  }
});

test('ไม่เปิดเผยเลขประจำตัวนักเรียน 5 หลักบนเว็บสาธารณะ', () => {
  assert.ok(!/\b20[0-9]{3}\b/.test(raw), 'พบตัวเลขที่ดูเหมือนเลขประจำตัว');
  assert.ok(!/"(id|studentId)"\s*:\s*"?\d{5}/.test(raw));
});

test('มีลายเซ็นครูที่ปรึกษา', () => {
  assert.equal(data.advisor.label, 'ครูที่ปรึกษา');
  assert.equal(data.advisor.name, 'ครูเก๋ วิจิตรา จิตสุภา');
});

test('เวอร์ชันใน app.js ตรงกับแถวบนสุดของประวัติใน README', () => {
  const fs = require('node:fs'), path = require('node:path');
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'app.js'), 'utf8');
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  const v = app.match(/APP_VERSION = \{ number: '([\d.]+)', date: '([^']+)' \}/);
  assert.ok(v, 'ไม่พบ APP_VERSION');
  const row = readme.split('## ประวัติเวอร์ชัน')[1].match(/^\| ([\d.]+) \| ([^|]+) \|/m);
  assert.ok(row, 'ไม่พบแถวประวัติเวอร์ชันใน README');
  assert.deepEqual([row[1], row[2].trim()], [v[1], v[2]]);
});

test('รูปจาก Drive ไม่ส่ง referrer (Drive ปฏิเสธรูปเมื่อมี referrer จากบางเว็บ)', () => {
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'app.js'), 'utf8');
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.match(app, /function imgTag[\s\S]{0,400}referrerpolicy="no-referrer"/);
});
