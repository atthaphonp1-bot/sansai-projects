/**
 * ตัวกลางรับรูปจากหน้าเว็บโครงงาน แล้วเก็บลง Google Drive
 *
 * โฟลเดอร์ที่ได้:
 *   <ROOT>/ม.1/2/<projectId> - <ชื่อโครงงาน>/รูปหน้าปก | รูปอุปกรณ์ | รูปวิธีการดำเนินงาน
 *
 * GET  ?action=list&cls=1-2            → รายการรูปของทุกโครงงานในห้อง
 * POST {action:'upload',  cls, projectId, title, kind, dataUrl}
 * POST {action:'replace', cls, projectId, title, kind, fileId, dataUrl}
 * POST {action:'delete',  cls, projectId, title, kind, fileId}
 * (ส่ง body เป็น text/plain เพื่อไม่ให้เบราว์เซอร์ยิง CORS preflight)
 */

var ROOT_FOLDER_ID = '1JxiF9SF_M_l4nW5pUSoKj1rj6fd6_EOK';
var CLASS_FOLDER_IDS = { '1-2': '1reJ1d6AKSYO8kzEmW6ESVDiKE5oQ4Plc' };
var MAX_BYTES = 1048576; // 1 MiB ต่อรูป
var KINDS = {
  cover: { folder: 'รูปหน้าปก', max: 1 },
  materials: { folder: 'รูปอุปกรณ์', max: 10 },
  steps: { folder: 'รูปวิธีการดำเนินงาน', max: 10 }
};
var CACHE_SECONDS = 300;
var ALLOWED_CLASSES = ['1-2', '1-3'];
var PROJECTS_URL = 'https://atthaphonp1-bot.github.io/sansai-projects/data/projects.json';
var MAX_PROJECTS_PER_CLASS = 30; // กันคนยิงสร้างโฟลเดอร์ขยะไม่จำกัด

/* ---------------- ฟังก์ชันล้วน (ทดสอบได้ใน node) ---------------- */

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

/** ตรวจคำขอ คืน error เป็นข้อความภาษาไทย หรือ null ถ้าผ่าน */
function validateRequest(req) {
  if (!req || typeof req !== 'object') return 'คำขอไม่ถูกต้อง';
  if (ALLOWED_CLASSES.indexOf(String(req.cls)) === -1) return 'ห้องเรียนไม่ถูกต้อง';
  if (req.action === 'list') return null;
  if (['upload', 'replace', 'delete'].indexOf(req.action) === -1) return 'ไม่รู้จักคำสั่งนี้';
  if (!/^[a-z0-9-]{1,40}$/.test(String(req.projectId))) return 'รหัสโครงงานไม่ถูกต้อง';
  if (typeof req.title !== 'string' || !req.title.trim() || req.title.length > 200) return 'ชื่อโครงงานไม่ถูกต้อง';
  if (!KINDS.hasOwnProperty(req.kind)) return 'ประเภทรูปไม่ถูกต้อง';
  if (req.action !== 'upload' && !/^[A-Za-z0-9_-]{10,}$/.test(String(req.fileId))) return 'ไม่พบรูปที่ต้องการ';
  if (req.action !== 'delete') {
    var parsed;
    try { parsed = parseDataUrl(req.dataUrl); } catch (e) { return 'ไฟล์ต้องเป็นรูป JPG, PNG หรือ WEBP'; }
    if (parsed.bytes > MAX_BYTES) return 'รูปใหญ่เกิน 1 MB';
  }
  return null;
}

function projectFolderName(projectId, title) {
  return projectId + ' - ' + String(title).replace(/[\r\n]+/g, ' ').trim();
}

function classFolderName(cls) {
  return 'ม.' + String(cls).replace('-', '/');
}

/** ชื่อไฟล์เรียงตามเวลาได้ เช่น materials-20261213-153000-123.jpg */
function makeFileName(kind, mimeType, date) {
  var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mimeType] || 'jpg';
  var d = date || new Date();
  function p(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }
  var stamp = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' +
    p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '-' + p(d.getMilliseconds(), 3);
  return kind + '-' + stamp + '.' + ext;
}

/* ---------------- ส่วนที่แตะ Drive ---------------- */

function findOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function findChildByPrefix_(parent, prefix) {
  var it = parent.getFolders();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getName().indexOf(prefix) === 0) return f;
  }
  return null;
}

function getClassFolder_(cls, create) {
  if (CLASS_FOLDER_IDS[cls]) return DriveApp.getFolderById(CLASS_FOLDER_IDS[cls]);
  var root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  var it = root.getFoldersByName(classFolderName(cls));
  if (it.hasNext()) return it.next();
  return create ? root.createFolder(classFolderName(cls)) : null;
}

function getKindFolder_(req, create) {
  var classFolder = getClassFolder_(req.cls, create);
  if (!classFolder) return null;
  var project = findChildByPrefix_(classFolder, req.projectId + ' - ');
  if (!project) {
    if (!create) return null;
    var count = 0, all = classFolder.getFolders();
    while (all.hasNext()) { all.next(); count++; }
    if (count >= MAX_PROJECTS_PER_CLASS) throw new Error('มีโฟลเดอร์โครงงานเต็มแล้ว');
    project = classFolder.createFolder(projectFolderName(req.projectId, req.title));
  }
  var name = KINDS[req.kind].folder;
  var it = project.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return create ? project.createFolder(name) : null;
}

function listImages_(folder) {
  var out = [];
  if (!folder) return out;
  var it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (String(f.getMimeType()).indexOf('image/') === 0) out.push({ id: f.getId(), name: f.getName() });
  }
  out.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
  return out;
}

function listClass_(cls) {
  var result = {};
  var classFolder = getClassFolder_(cls, false);
  if (!classFolder) return result;
  var it = classFolder.getFolders();
  while (it.hasNext()) {
    var project = it.next();
    var m = /^([a-z0-9-]{1,40}) - /.exec(project.getName());
    if (!m) continue;
    var entry = {};
    Object.keys(KINDS).forEach(function (kind) {
      var k = project.getFoldersByName(KINDS[kind].folder);
      entry[kind] = listImages_(k.hasNext() ? k.next() : null);
    });
    result[m[1]] = entry;
  }
  return result;
}

function fileInFolder_(file, folder) {
  var parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === folder.getId()) return true;
  return false;
}

function isPublic_(file) {
  try {
    var acc = file.getSharingAccess();
    return acc === DriveApp.Access.ANYONE_WITH_LINK || acc === DriveApp.Access.ANYONE;
  } catch (e) { return false; }
}

function saveImage_(folder, req, name) {
  var parsed = parseDataUrl(req.dataUrl);
  var blob = Utilities.newBlob(Utilities.base64Decode(parsed.base64), parsed.mimeType,
    name || makeFileName(req.kind, parsed.mimeType));
  var file = folder.createFile(blob);
  try {
    // โฟลเดอร์ของครูแชร์ "ทุกคนที่มีลิงก์" อยู่แล้ว ไฟล์ได้สิทธิ์นั้นตามมา — ตั้งซ้ำจะโดนนโยบายโดเมนปฏิเสธ
    if (isPublic_(file)) return { id: file.getId(), name: file.getName() };
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    if (isPublic_(file)) return { id: file.getId(), name: file.getName() };
    // ถ้าแชร์ไม่ได้ รูปยังอยู่ใน Drive แต่หน้าเว็บจะโหลดรูปไม่ได้
    return { id: file.getId(), name: file.getName(), warning: 'แชร์รูปแบบสาธารณะไม่ได้: ' + e.message };
  }
  return { id: file.getId(), name: file.getName() };
}

/** error ที่ข้อความแสดงให้ผู้ใช้ได้ตรง ๆ (ไม่ขึ้นต้นด้วย 'เซิร์ฟเวอร์ขัดข้อง') */
function UserError_(message) { this.message = message; this.userFacing = true; }

/** รายชื่อโครงงานจริงจากหน้าเว็บ (cache 10 นาที) — เพิ่มโครงงานใน projects.json แล้วใช้ได้เลย */
function allowedProjects_(cache) {
  var hit = cache.get('projects');
  if (hit) return JSON.parse(hit);
  var map = {}, count = 0;
  try {
    var res = UrlFetchApp.fetch(PROJECTS_URL + '?t=' + Date.now(), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('HTTP ' + res.getResponseCode());
    JSON.parse(res.getContentText()).projects.forEach(function (p) { map[p.id] = p.cls; count++; });
  } catch (e) {
    count = 0;
  }
  // ไม่ cache ความล้มเหลวหรือรายการว่าง ไม่งั้นระบบจะปิดรับรูปไปนาน 10 นาที
  if (!count) throw new UserError_('โหลดรายชื่อโครงงานไม่ได้ ลองใหม่อีกครั้งภายหลัง');
  cache.put('projects', JSON.stringify(map), 600);
  return map;
}

function handle_(req) {
  var err = validateRequest(req);
  if (err) return { ok: false, error: err };
  var cache = CacheService.getScriptCache();
  if (req.action !== 'list' && allowedProjects_(cache)[req.projectId] !== req.cls) {
    return { ok: false, error: 'ไม่พบโครงงานนี้ในรายชื่อ' };
  }
  var cacheKey = 'list:' + req.cls;

  if (req.action === 'list') {
    var hit = cache.get(cacheKey);
    if (hit) return { ok: true, images: JSON.parse(hit), cached: true };
    var images = listClass_(req.cls);
    cache.put(cacheKey, JSON.stringify(images), CACHE_SECONDS);
    return { ok: true, images: images };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var folder = getKindFolder_(req, req.action === 'upload');
    if (!folder) return { ok: false, error: 'ไม่พบโฟลเดอร์ของโครงงานนี้' };
    var existing = listImages_(folder);
    var saved;

    if (req.action === 'upload') {
      if (req.kind !== 'cover' && existing.length >= KINDS[req.kind].max) {
        return { ok: false, error: 'มีรูปครบ ' + KINDS[req.kind].max + ' รูปแล้ว ลบรูปเดิมก่อน' };
      }
      saved = saveImage_(folder, req);
      // หน้าปกมีรูปเดียว: บันทึกรูปใหม่ให้สำเร็จก่อน แล้วค่อยทิ้งรูปเก่า
      if (req.kind === 'cover') existing.forEach(function (f) { DriveApp.getFileById(f.id).setTrashed(true); });
    } else {
      var old;
      try { old = DriveApp.getFileById(req.fileId); } catch (e) { return { ok: false, error: 'ไม่พบรูปนี้ อาจถูกลบไปแล้ว' }; }
      if (old.isTrashed()) return { ok: false, error: 'รูปนี้ถูกลบไปแล้ว' };
      if (!fileInFolder_(old, folder)) return { ok: false, error: 'รูปนี้ไม่ได้อยู่ในโครงงานนี้' };
      if (req.action === 'replace') {
        var parsed = parseDataUrl(req.dataUrl);
        var keepOrder = old.getName().replace(/\.[a-z]+$/i, '') + '.' +
          ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[parsed.mimeType]);
        saved = saveImage_(folder, req, keepOrder);
      }
      old.setTrashed(true);
    }
    cache.remove(cacheKey);
    return { ok: true, file: saved || null };
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    return json_(handle_({ action: p.action || 'list', cls: p.cls }));
  } catch (err) {
    return json_({ ok: false, error: err && err.userFacing ? err.message : 'เซิร์ฟเวอร์ขัดข้อง: ' + err.message });
  }
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'คำขอไม่ใช่ JSON' });
  }
  try {
    return json_(handle_(req));
  } catch (err) {
    return json_({ ok: false, error: err && err.userFacing ? err.message : 'เซิร์ฟเวอร์ขัดข้อง: ' + err.message });
  }
}

/** รันครั้งเดียวจาก editor เพื่อขอสิทธิ์ Drive และทดสอบว่าเข้าถึงโฟลเดอร์ได้ */
function setup() {
  var f = getClassFolder_('1-2', false);
  Logger.log('ห้อง 1/2: ' + f.getName() + ' — ' + JSON.stringify(listClass_('1-2')));
}

if (typeof module === 'object' && module.exports) {
  module.exports = { parseDataUrl: parseDataUrl, validateRequest: validateRequest, projectFolderName: projectFolderName,
    classFolderName: classFolderName, makeFileName: makeFileName, handle_: handle_, KINDS: KINDS, MAX_BYTES: MAX_BYTES };
}
