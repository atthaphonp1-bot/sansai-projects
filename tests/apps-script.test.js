/* ทดสอบ apps-script/Code.gs ใน node โดยจำลอง DriveApp / CacheService / LockService */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

function loadScript() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
  let seq = 0;
  const nextId = () => 'id' + String(++seq).padStart(12, '0');
  const folders = new Map();
  const files = new Map();

  function iter(arr) { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; }
  function makeFolder(name, id) {
    const f = {
      id: id || nextId(), name, folders: [], files: [],
      getId() { return this.id; }, getName() { return this.name; },
      getFolders() { return iter(this.folders.slice()); },
      getFoldersByName(n) { return iter(this.folders.filter(x => x.name === n)); },
      getFiles() { return iter(this.files.filter(x => !x.trashed)); },
      createFolder(n) { const c = makeFolder(n); this.folders.push(c); return c; },
      createFile(blob) {
        const parent = this;
        const file = {
          id: nextId(), name: blob.name, mime: blob.mime, size: blob.bytes.length, trashed: false, shared: false,
          getId() { return this.id; }, getName() { return this.name; }, getMimeType() { return this.mime; },
          getParents() { return iter([parent]); },
          setSharing(a, p) { if (ctx.__denyShare) throw new Error('ไม่ได้รับอนุญาตให้เข้าถึง: DriveApp'); this.shared = a + ':' + p; },
          getSharingAccess() { return ctx.__inheritPublic ? 'ANYONE_WITH_LINK' : (this.shared ? this.shared.split(':')[0] : 'PRIVATE'); },
          setTrashed(t) { this.trashed = t; },
          isTrashed() { return this.trashed; }
        };
        files.set(file.id, file);
        this.files.push(file);
        return file;
      }
    };
    folders.set(f.id, f);
    return f;
  }

  const root = makeFolder('root', '1JxiF9SF_M_l4nW5pUSoKj1rj6fd6_EOK');
  const c12 = makeFolder('ม.1/2', '1reJ1d6AKSYO8kzEmW6ESVDiKE5oQ4Plc');
  root.folders.push(c12);
  const cache = new Map();

  const ctx = {
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', ANYONE: 'ANYONE' }, Permission: { VIEW: 'VIEW' },
      getFolderById(id) { const f = folders.get(id); if (!f) throw new Error('no folder'); return f; },
      getFileById(id) { const f = files.get(id); if (!f) throw new Error('ไม่พบไฟล์'); return f; }
    },
    Utilities: {
      newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
      base64Decode: b64 => Buffer.from(b64, 'base64')
    },
    CacheService: { getScriptCache: () => ({
      get: k => cache.get(k) || null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k)
    }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: s => ({ body: s, setMimeType() { return this; } })
    },
    Logger: { log() {} },
    UrlFetchApp: { fetch: () => { if (ctx.__fetch) return ctx.__fetch(); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(projectsFixture) }; } }
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'Code.gs' });
  return { ctx, root, c12, files, cache };
}

const projectsFixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'projects.json'), 'utf8'));
// โครงงานสมมติสำหรับเทสต์ ม.1/3 และเทสต์เพดานโฟลเดอร์
projectsFixture.projects.push({ id: 'm13-a', cls: '1-3' });
for (let i = 0; i < 31; i++) projectsFixture.projects.push({ id: 'p' + i, cls: '1-2' });

const tinyJpeg = 'data:image/jpeg;base64,' + Buffer.alloc(300, 1).toString('base64');
const base = { cls: '1-2', projectId: 'm12-bag', title: 'กระเป๋าจากฝาขวด', kind: 'materials' };
const post = (s, body) => JSON.parse(s.ctx.doPost({ postData: { contents: JSON.stringify(body) } }).body);
const get = (s, params) => JSON.parse(s.ctx.doGet({ parameter: params }).body);

test('validateRequest', () => {
  const { ctx } = loadScript();
  assert.equal(ctx.validateRequest({ ...base, action: 'upload', dataUrl: tinyJpeg }), null);
  assert.equal(ctx.validateRequest({ action: 'list', cls: '1-3' }), null);
  assert.ok(ctx.validateRequest({ action: 'list', cls: '../x' }));
  assert.ok(ctx.validateRequest({ ...base, action: 'rm', dataUrl: tinyJpeg }));
  assert.ok(ctx.validateRequest({ ...base, action: 'upload', projectId: '../../x', dataUrl: tinyJpeg }));
  assert.ok(ctx.validateRequest({ ...base, action: 'upload', kind: 'other', dataUrl: tinyJpeg }));
  assert.ok(ctx.validateRequest({ ...base, action: 'upload', dataUrl: 'data:text/html;base64,PGI+' }));
  assert.ok(ctx.validateRequest({ ...base, action: 'delete' }), 'delete ต้องมี fileId');
  assert.ok(ctx.validateRequest({ ...base, action: 'upload', title: '', dataUrl: tinyJpeg }));
  assert.ok(ctx.validateRequest(null));
});

test('ปฏิเสธรูปที่ใหญ่เกิน 1 MB แต่รับรูปที่พอดี 1 MiB', () => {
  const { ctx } = loadScript();
  const exact = 'data:image/jpeg;base64,' + Buffer.alloc(1048576).toString('base64');
  const over = 'data:image/jpeg;base64,' + Buffer.alloc(1048577).toString('base64');
  assert.equal(ctx.validateRequest({ ...base, action: 'upload', dataUrl: exact }), null);
  assert.match(ctx.validateRequest({ ...base, action: 'upload', dataUrl: over }), /1 MB/);
});

test('makeFileName เรียงตามเวลาได้', () => {
  const { ctx } = loadScript();
  assert.equal(ctx.makeFileName('steps', 'image/jpeg', new Date(2026, 11, 3, 9, 5, 7, 42)), 'steps-20261203-090507-042.jpg');
  assert.equal(ctx.makeFileName('cover', 'image/png', new Date(2026, 0, 1)), 'cover-20260101-000000-000.png');
});

test('อัปโหลดสร้างโฟลเดอร์โครงงานและแชร์แบบมีลิงก์', () => {
  const s = loadScript();
  const r = post(s, { ...base, action: 'upload', dataUrl: tinyJpeg });
  assert.equal(r.ok, true, r.error);
  const project = s.c12.folders.find(f => f.name.startsWith('m12-bag - '));
  assert.ok(project);
  assert.deepEqual(project.folders.map(f => f.name), ['รูปอุปกรณ์']);
  const file = s.files.get(r.file.id);
  assert.equal(file.size, 300);
  assert.equal(file.shared, 'ANYONE_WITH_LINK:VIEW');
});

test('รูปอุปกรณ์รับได้ไม่เกิน 10 รูป', () => {
  const s = loadScript();
  for (let i = 0; i < 10; i++) assert.equal(post(s, { ...base, action: 'upload', dataUrl: tinyJpeg }).ok, true);
  const r = post(s, { ...base, action: 'upload', dataUrl: tinyJpeg });
  assert.equal(r.ok, false);
  assert.match(r.error, /10/);
  const list = get(s, { action: 'list', cls: '1-2' });
  assert.equal(list.images['m12-bag'].materials.length, 10);
});

test('รูปหน้าปกมีได้รูปเดียว อัปใหม่ = แทนที่', () => {
  const s = loadScript();
  const a = post(s, { ...base, kind: 'cover', action: 'upload', dataUrl: tinyJpeg });
  const b = post(s, { ...base, kind: 'cover', action: 'upload', dataUrl: tinyJpeg });
  assert.ok(a.ok && b.ok);
  assert.equal(s.files.get(a.file.id).trashed, true);
  const list = get(s, { action: 'list', cls: '1-2' });
  assert.deepEqual(list.images['m12-bag'].cover.map(f => f.id), [b.file.id]);
});

test('replace คงตำแหน่งเดิม และลบไฟล์เก่า', () => {
  const s = loadScript();
  const ids = [0, 1, 2].map(() => post(s, { ...base, action: 'upload', dataUrl: tinyJpeg }).file);
  // บังคับชื่อให้เรียงชัดเจน
  ids.forEach((f, i) => { s.files.get(f.id).name = `materials-2026120${i + 1}-000000-000.jpg`; });
  s.cache.clear();
  const r = post(s, { ...base, action: 'replace', fileId: ids[1].id, dataUrl: 'data:image/png;base64,' + Buffer.alloc(9).toString('base64') });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.file.name, 'materials-20261202-000000-000.png');
  assert.equal(s.files.get(ids[1].id).trashed, true);
  const order = get(s, { action: 'list', cls: '1-2' }).images['m12-bag'].materials.map(f => f.id);
  assert.deepEqual(order, [ids[0].id, r.file.id, ids[2].id]);
});

test('ลบได้เฉพาะรูปที่อยู่ในโครงงานและหมวดนั้น', () => {
  const s = loadScript();
  const mine = post(s, { ...base, action: 'upload', dataUrl: tinyJpeg }).file;
  const other = post(s, { ...base, projectId: 'm12-ink', title: 'หมึก', action: 'upload', dataUrl: tinyJpeg }).file;
  const steps = post(s, { ...base, kind: 'steps', action: 'upload', dataUrl: tinyJpeg }).file;

  const r1 = post(s, { ...base, action: 'delete', fileId: other.id });
  assert.equal(r1.ok, false);
  assert.equal(s.files.get(other.id).trashed, false);

  const r2 = post(s, { ...base, action: 'delete', fileId: steps.id }); // kind=materials แต่ไฟล์อยู่ใน steps
  assert.equal(r2.ok, false);

  const r3 = post(s, { ...base, action: 'delete', fileId: mine.id });
  assert.equal(r3.ok, true);
  assert.equal(s.files.get(mine.id).trashed, true);
  assert.equal(get(s, { action: 'list', cls: '1-2' }).images['m12-bag'].materials.length, 0);
});

test('ลบในโครงงานที่ยังไม่มีโฟลเดอร์ ไม่สร้างโฟลเดอร์เปล่า', () => {
  const s = loadScript();
  const r = post(s, { ...base, action: 'delete', fileId: 'abcdefghijkl' });
  assert.equal(r.ok, false);
  assert.equal(s.c12.folders.length, 0);
});

test('list ใช้ cache และล้าง cache หลังเขียน', () => {
  const s = loadScript();
  assert.deepEqual(get(s, { action: 'list', cls: '1-2' }).images, {});
  assert.equal(get(s, { action: 'list', cls: '1-2' }).cached, true);
  post(s, { ...base, action: 'upload', dataUrl: tinyJpeg });
  const after = get(s, { action: 'list', cls: '1-2' });
  assert.equal(after.cached, undefined);
  assert.equal(after.images['m12-bag'].materials.length, 1);
  assert.deepEqual(after.images['m12-bag'].steps, []);
});

test('โฟลเดอร์แชร์สาธารณะอยู่แล้ว: ไม่ตั้งแชร์ซ้ำ และไม่เตือน', () => {
  const s = loadScript();
  s.ctx.__inheritPublic = true;
  s.ctx.__denyShare = true;
  const r = post(s, { ...base, action: 'upload', dataUrl: tinyJpeg });
  assert.equal(r.ok, true);
  assert.equal(r.file.warning, undefined);
});

test('แชร์ไม่ได้และไม่สาธารณะ: เตือนผู้ใช้', () => {
  const s = loadScript();
  s.ctx.__denyShare = true;
  const r = post(s, { ...base, action: 'upload', dataUrl: tinyJpeg });
  assert.equal(r.ok, true);
  assert.match(r.file.warning, /แชร์/);
});

test('โหลดรายชื่อโครงงานไม่ได้: ปฏิเสธด้วยข้อความไทย ไม่ cache แล้วกลับมาใช้ได้ทันที', () => {
  const bad = [
    () => ({ getResponseCode: () => 503, getContentText: () => 'down' }),
    () => { throw new Error('dns'); },
    () => ({ getResponseCode: () => 200, getContentText: () => '<html>' }),
    () => ({ getResponseCode: () => 200, getContentText: () => '{}' }),
    () => ({ getResponseCode: () => 200, getContentText: () => '{"projects":[]}' })
  ];
  for (const f of bad) {
    const s = loadScript();
    s.ctx.__fetch = f;
    const r = post(s, { ...base, action: 'upload', dataUrl: tinyJpeg });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'โหลดรายชื่อโครงงานไม่ได้ ลองใหม่อีกครั้งภายหลัง');
    assert.equal(s.cache.has('projects'), false);
    assert.equal(s.c12.folders.length, 0);
    s.ctx.__fetch = null;
    assert.equal(post(s, { ...base, action: 'upload', dataUrl: tinyJpeg }).ok, true);
  }
});

test('replace/ลบรูปที่ถูกลบไปแล้วไม่ได้ จึงเลี่ยงโควตา 10 รูปไม่ได้', () => {
  const s = loadScript();
  const f = post(s, { ...base, action: 'upload', dataUrl: tinyJpeg }).file;
  assert.equal(post(s, { ...base, action: 'delete', fileId: f.id }).ok, true);
  for (let i = 0; i < 12; i++) {
    const r = post(s, { ...base, action: 'replace', fileId: f.id, dataUrl: tinyJpeg });
    assert.equal(r.ok, false);
  }
  assert.equal(post(s, { ...base, action: 'delete', fileId: f.id }).ok, false);
  assert.equal(get(s, { action: 'list', cls: '1-2' }).images['m12-bag'].materials.length, 0);
  assert.equal(post(s, { ...base, action: 'replace', fileId: 'doesnotexist00', dataUrl: tinyJpeg }).ok, false);
});

test('รูปหน้าปกเลี่ยง 1 รูปด้วย replace รูปเก่าไม่ได้', () => {
  const s = loadScript();
  const a = post(s, { ...base, kind: 'cover', action: 'upload', dataUrl: tinyJpeg }).file;
  post(s, { ...base, kind: 'cover', action: 'upload', dataUrl: tinyJpeg });
  assert.equal(post(s, { ...base, kind: 'cover', action: 'replace', fileId: a.id, dataUrl: tinyJpeg }).ok, false);
  assert.equal(get(s, { action: 'list', cls: '1-2' }).images['m12-bag'].cover.length, 1);
});

test('ห้องอื่นนอกจาก 1/2 และ 1/3 ใช้ไม่ได้', () => {
  const s = loadScript();
  assert.equal(post(s, { ...base, cls: '1-99', action: 'upload', dataUrl: tinyJpeg }).ok, false);
  assert.equal(s.root.folders.length, 1);
});

test('จำกัดจำนวนโฟลเดอร์โครงงานต่อห้อง', () => {
  const s = loadScript();
  for (let i = 0; i < 30; i++) assert.equal(post(s, { ...base, projectId: 'p' + i, action: 'upload', dataUrl: tinyJpeg }).ok, true);
  const r = post(s, { ...base, projectId: 'p30', action: 'upload', dataUrl: tinyJpeg });
  assert.equal(r.ok, false);
  assert.equal(s.c12.folders.length, 30);
});

test('projectId ที่ไม่อยู่ใน projects.json หรือผิดห้อง ถูกปฏิเสธ ไม่สร้างโฟลเดอร์', () => {
  const s = loadScript();
  assert.equal(post(s, { ...base, projectId: 'zzz-spam', action: 'upload', dataUrl: tinyJpeg }).ok, false);
  assert.equal(post(s, { ...base, cls: '1-3', action: 'upload', dataUrl: tinyJpeg }).ok, false, 'm12-bag อยู่ห้อง 1/2');
  assert.equal(s.c12.folders.length, 0);
  assert.equal(s.root.folders.length, 1);
});

test('ห้อง ม.1/3 สร้างโฟลเดอร์ใต้โฟลเดอร์หลักเมื่ออัปโหลดครั้งแรก', () => {
  const s = loadScript();
  assert.deepEqual(get(s, { action: 'list', cls: '1-3' }).images, {});
  assert.equal(s.root.folders.length, 1, 'list ต้องไม่สร้างโฟลเดอร์');
  const r = post(s, { ...base, cls: '1-3', projectId: 'm13-a', action: 'upload', dataUrl: tinyJpeg });
  assert.equal(r.ok, true, r.error);
  assert.ok(s.root.folders.some(f => f.name === 'ม.1/3'));
});

test('body ที่ไม่ใช่ JSON ได้ error ไม่ใช่ crash', () => {
  const s = loadScript();
  const r = JSON.parse(s.ctx.doPost({ postData: { contents: 'not json' } }).body);
  assert.equal(r.ok, false);
});
