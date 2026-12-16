(function () {
  'use strict';

  var U = window.Utils;
  var API = ((window.APP_CONFIG || {}).apiUrl || '').trim();
  /** เวอร์ชันหน้าเว็บ — เปลี่ยนทุกครั้งที่ปล่อยของใหม่ (ประวัติอยู่ใน README) */
  var APP_VERSION = { number: '1.6.1', date: '16 ธ.ค. 2569' };
  var app = document.getElementById('app');
  var picker = document.getElementById('filePicker');
  var toastEl = document.getElementById('toast');
  var lightbox = document.getElementById('lightbox');
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var state = { data: null, images: {}, loading: {}, query: '', cls: '1-2', busy: false, writeSeq: 0 };

  var ICON = {
    back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    arrow: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>',
    camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    swap: '<svg viewBox="0 0 24 24"><path d="M4 7h13l-3-3M20 17H7l3 3"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    flask: '<svg viewBox="0 0 24 24"><path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><path d="M7.5 15h9"/></svg>',
    box: '<svg viewBox="0 0 24 24"><path d="M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>',
    table: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/></svg>',
    image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/></svg>'
  };

  var esc = U.escapeHtml;

  /* ---------------- ข้อมูล ---------------- */

  function loadData() {
    return fetch('data/projects.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('โหลดข้อมูลโครงงานไม่สำเร็จ');
      return r.json();
    });
  }

  function emptyImages() { return { cover: [], materials: [], steps: [] }; }

  function imagesFor(p) {
    var cls = state.images[p.cls] || {};
    if (!cls[p.id]) cls[p.id] = emptyImages();
    state.images[p.cls] = cls;
    var e = cls[p.id];
    Object.keys(U.KINDS).forEach(function (k) { if (!Array.isArray(e[k])) e[k] = []; });
    return e;
  }

  function loadImages(cls) {
    if (!API || state.loading[cls]) return Promise.resolve();
    state.loading[cls] = true;
    var seq = state.writeSeq;
    return fetch(API + '?action=list&cls=' + encodeURIComponent(cls))
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res.ok) throw new Error(res.error || 'โหลดรูปไม่สำเร็จ');
        // ถ้าระหว่างรอมีการอัปโหลด/ลบเกิดขึ้น ข้อมูลในหน้าจอใหม่กว่า อย่าเขียนทับ
        if (seq === state.writeSeq && !state.busy) state.images[cls] = res.images || {};
      })
      .catch(function (err) { toast('โหลดรูปไม่สำเร็จ: ' + netError(err).message, 'error'); })
      .then(function () { state.loading[cls] = false; refreshImages(); });
  }

  function netError(err) {
    return err instanceof TypeError ? new Error('เชื่อมต่อระบบเก็บรูปไม่ได้ ลองใหม่อีกครั้ง') : err;
  }

  function api(req) {
    state.writeSeq++;
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(req)
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res.ok) throw new Error(res.error || 'เซิร์ฟเวอร์ตอบกลับผิดพลาด');
      return res;
    }, function (err) { throw netError(err); });
  }

  function findProject(id) {
    return state.data.projects.filter(function (p) { return p.id === id; })[0] || null;
  }

  /* ---------------- ย่อรูป ---------------- */

  function decodeImage(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return decodeWithImg(file); });
    }
    return decodeWithImg(file);
  }

  function decodeWithImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve(img); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดไฟล์รูปนี้ไม่ได้')); };
      img.src = url;
    });
  }

  /** ย่อรูปเป็น JPEG ให้ไม่เกิน U.MAX_BYTES */
  function compressImage(file) {
    if (file.type && file.type.indexOf('image/') !== 0) return Promise.reject(new Error(file.name + ' ไม่ใช่ไฟล์รูป'));
    return decodeImage(file).then(function (src) {
      var sw = src.width || src.naturalWidth;
      var sh = src.height || src.naturalHeight;
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');
      var maxSide = 2000;
      var q = 0.85;
      for (var i = 0; i < 16; i++) {
        var d = U.fitDimensions(sw, sh, maxSide);
        canvas.width = d.width;
        canvas.height = d.height;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, d.width, d.height);
        ctx.drawImage(src, 0, 0, d.width, d.height);
        var url = canvas.toDataURL('image/jpeg', q);
        var bytes = U.parseDataUrl(url).bytes;
        var next = U.nextJpegQuality(q, bytes, U.MAX_BYTES);
        if (next === null) {
          if (src.close) src.close();
          canvas.width = canvas.height = 0;
          return { dataUrl: url, bytes: bytes };
        }
        if (next === -1) { maxSide = Math.max(200, Math.round(Math.max(d.width, d.height) * 0.75)); q = 0.8; }
        else q = next;
      }
      throw new Error('ย่อรูป ' + file.name + ' ให้เล็กกว่า 1 MB ไม่ได้');
    });
  }

  /* ---------------- UI ช่วย ---------------- */

  var toastTimer;
  function toast(msg, type, sticky) {
    clearTimeout(toastTimer);
    toastEl.className = 'toast' + (type === 'error' ? ' error' : '');
    toastEl.innerHTML = (type === 'busy' ? '<span class="spinner" aria-hidden="true"></span>' : '') + '<span>' + esc(msg) + '</span>';
    toastEl.hidden = false;
    if (!sticky) toastTimer = setTimeout(function () { toastEl.hidden = true; }, type === 'error' ? 5200 : 2800);
  }

  function pickFiles(multiple) {
    return new Promise(function (resolve) {
      picker.multiple = !!multiple;
      picker.value = '';
      picker.onchange = function () { resolve(Array.prototype.slice.call(picker.files || [])); };
      picker.click();
    });
  }

  function imgTag(fileId, width, alt, extra) {
    return '<img src="' + esc(U.driveImageUrl(fileId, width)) + '" data-fid="' + esc(fileId) + '" data-w="' + width +
      '" alt="' + esc(alt) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer"' + (extra || '') + '>';
  }

  // ถ้า thumbnail ของ Drive โหลดไม่ขึ้น ลองอีกโดเมนหนึ่งก่อนยอมแพ้
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG' || !img.dataset.fid) return;
    // รูปที่เพิ่งอัปโหลด Drive ยังทำภาพย่อไม่เสร็จในไม่กี่วินาทีแรก: สลับไปลิงก์สำรอง แล้วลองใหม่เป็นระยะ
    var n = +(img.dataset.retry || 0) + 1;
    if (n > 6) return;
    img.dataset.retry = String(n);
    var fid = img.dataset.fid, w = img.dataset.w || 800;
    var next = n % 2 ? 'https://lh3.googleusercontent.com/d/' + fid + '=w' + w + '?r=' + n : U.driveImageUrl(fid, w) + '&r=' + n;
    if (n === 1) { img.src = next; return; }
    setTimeout(function () { if (img.isConnected && img.dataset.fid === fid && !img.closest('[hidden]')) img.src = next; }, 1500 * n);
  }, true);

  function avatarHtml(name, color) {
    return '<span class="avatar" style="--c:' + esc(color) + '" aria-hidden="true">' + esc(U.initialOf(name)) + '</span>';
  }

  function coverInner(p, width) {
    var cover = imagesFor(p).cover[0];
    if (cover) return imgTag(cover.id, width, 'รูปหน้าปกโครงงาน ' + p.short);
    return '<div class="placeholder art">' +
      '<span class="blob b1"></span><span class="blob b2"></span><span class="blob b3"></span>' +
      '<span class="ph-icon" aria-hidden="true">' + esc(p.emoji || '🔬') + '</span>' +
      '<span class="ph-title">' + esc(p.short) + '</span>' +
      (API ? '<span class="ph-upload" role="button" tabindex="0" data-action="upload" data-kind="cover" data-pid="' + esc(p.id) + '">' +
        ICON.camera + 'อัปโหลดรูปหน้าปก</span>' : '') +
      '</div>';
  }

  function coverKey(p) { var c = imagesFor(p).cover[0]; return c ? c.id : 'none'; }

  function versionTag() {
    return '<p class="version-tag"><span class="vt-dot" aria-hidden="true"></span>เวอร์ชัน ' +
      esc(APP_VERSION.number) + ' · อัปเดต ' + esc(APP_VERSION.date) + '</p>';
  }

  /** ลายน้ำชื่อครูที่ปรึกษา ทับทั้งหน้าแบบจาง ๆ ใส่ครั้งเดียว */
  function addWatermark() {
    var a = state.data.advisor;
    if (!a || !a.name || document.querySelector('.watermark')) return;
    var parts = String(a.name).split(' ');
    var nick = parts.length > 1 ? parts.shift() : '';
    document.body.insertAdjacentHTML('beforeend',
      '<div class="watermark" aria-hidden="true"><div class="wm-inner">' +
        (nick ? '<span class="wm-nick">' + esc(nick) + ' ✌︎</span>' : '') +
        '<span class="wm-name">' + esc(parts.join(' ')) + '</span>' +
        (a.label ? '<span class="wm-label">✦ ' + esc(a.label) + ' ✦</span>' : '') +
      '</div></div>');
  }

  function vtName(p) { return 'cover-' + p.id; }

  /* ---------------- หน้าแรก ---------------- */

  function renderHome(cls) {
    var data = state.data;
    var classes = data.classes;
    if (!classes.some(function (c) { return c.id === cls; })) cls = classes[0].id;
    state.cls = cls;
    var tabs = classes.map(function (c) {
      var n = data.projects.filter(function (p) { return p.cls === c.id; }).length;
      return '<a href="#/c/' + c.id + '"' + (c.id === cls ? ' aria-current="page"' : '') + '>' + esc(c.name) +
        ' <span class="count">' + n + ' โครงงาน</span></a>';
    }).join('');

    app.innerHTML =
      '<header class="hero">' +
        '<span class="eyebrow"><span class="dot"></span>โรงเรียนสันทรายวิทยาคม</span>' +
        '<h1 class="text-3d">โครงงานวิทยาศาสตร์<br>ชั้นมัธยมศึกษาปีที่ 1</h1>' +
        '<p class="text-emboss">เลือกโครงงานเพื่อดูรายละเอียด วิธีทดลอง และรูปภาพจากการลงมือทำจริงของนักเรียน</p>' +
      '</header>' +
      '<div class="toolbar">' +
        '<nav class="segmented" aria-label="เลือกห้องเรียน">' + tabs + '</nav>' +
        '<label class="search">' + ICON.search +
          '<input id="q" type="search" placeholder="ค้นหาโครงงาน หรือชื่อนักเรียน" value="' + esc(state.query) + '" aria-label="ค้นหาโครงงาน">' +
        '</label>' +
      '</div>' +
      '<section id="grid" class="grid" aria-label="รายการโครงงาน"></section>' + versionTag();

    document.getElementById('q').addEventListener('input', function (e) {
      state.query = e.target.value;
      renderGrid();
    });
    renderGrid();
    loadImages(cls);
  }

  function matches(p, q) {
    if (!q) return true;
    q = q.trim().toLowerCase();
    var hay = [p.title, p.short, p.summary].concat(p.tags || [], p.members.map(function (m) { return m.name; })).join(' ').toLowerCase();
    return hay.indexOf(q) !== -1;
  }

  function renderGrid() {
    var grid = document.getElementById('grid');
    if (!grid) return;
    var list = state.data.projects.filter(function (p) { return p.cls === state.cls; });
    var shown = list.filter(function (p) { return matches(p, state.query); });
    if (!list.length) {
      grid.innerHTML = '<div class="card empty" style="grid-column:1/-1"><div class="badge">🧪</div>' +
        '<h2 class="text-3d-soft">ยังไม่มีโครงงานของห้องนี้</h2><p>ข้อมูลโครงงานจะขึ้นที่นี่เมื่อครูเพิ่มเข้ามา</p></div>';
      return;
    }
    if (!shown.length) {
      grid.innerHTML = '<div class="card empty" style="grid-column:1/-1"><div class="badge">🔍</div>' +
        '<h2 class="text-3d-soft">ไม่พบโครงงานที่ค้นหา</h2><p>ลองพิมพ์คำอื่นดู</p></div>';
      return;
    }
    grid.innerHTML = shown.map(function (p, i) {
      var avatars = p.members.slice(0, 4).map(function (m) { return avatarHtml(m.name, p.color); }).join('');
      return '<a class="card project-card" href="#/p/' + p.id + '" style="--i:' + i + ';--c:' + esc(p.color) + '">' +
        '<div class="cover" data-cover="' + esc(p.id) + '" data-key="' + esc(coverKey(p)) + '" style="view-transition-name:' + vtName(p) + '">' + coverInner(p, 800) + '</div>' +
        '<div class="body">' +
          '<h2 class="text-3d-soft">' + esc(p.short) + '</h2>' +
          '<div class="tags">' + (p.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
          '<div class="meta"><span class="avatars">' + avatars + '</span><span>' + p.members.length + ' คน</span>' +
            '<span class="arrow" aria-hidden="true">' + ICON.arrow + '</span></div>' +
        '</div></a>';
    }).join('');
  }

  /* ---------------- หน้าโครงงาน ---------------- */

  function renderProject(p) {
    var cls = state.data.classes.filter(function (c) { return c.id === p.cls; })[0];
    var index = state.data.projects.filter(function (x) { return x.cls === p.cls; }).indexOf(p) + 1;
    var hasCover = imagesFor(p).cover.length > 0;
    document.title = p.short + ' · โครงงาน ' + cls.name;

    app.innerHTML =
      '<div class="topbar">' +
        '<a class="icon-btn" href="#/c/' + p.cls + '" aria-label="กลับไปหน้ารวมโครงงาน">' + ICON.back + '</a>' +
        '<span class="crumb">' + esc(cls.name) + ' · โครงงานที่ ' + index + '</span>' +
      '</div>' +
      '<article style="--c:' + esc(p.color) + '">' +
        '<section class="card detail-hero">' +
          '<div class="cover' + (hasCover ? '' : ' no-cover') + '" id="coverBox" style="view-transition-name:' + vtName(p) + '">' +
            '<div id="coverImg" style="height:100%">' + coverInner(p, 1600) + '</div>' +
            '<div class="cover-actions"><button class="btn glass small" data-action="upload" data-kind="cover"' + (API ? '' : ' disabled') + '>' +
              ICON.camera + '<span id="coverLabel">' + (hasCover ? 'เปลี่ยนรูปหน้าปก' : 'อัปโหลดรูปหน้าปก') + '</span></button>' +
              '<button class="btn glass small danger" data-action="delete-cover" aria-label="ลบรูปหน้าปก"' + (API ? '' : ' disabled') + '>' +
              ICON.trash + '<span>ลบรูปหน้าปก</span></button></div>' +
          '</div>' +
          '<div class="info">' +
            '<div class="tags">' + (p.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
            '<h1 class="text-3d">' + esc(p.title) + '</h1>' +
            '<p class="summary text-emboss">' + esc(p.summary) + '</p>' +
            '<ul class="members" aria-label="สมาชิกกลุ่ม">' + p.members.map(function (m) {
              return '<li>' + avatarHtml(m.name, p.color) + '<span><span class="name">' + esc(m.name) + '</span><br><span class="no">เลขที่ ' + esc(m.no) + '</span></span></li>';
            }).join('') + '</ul>' +
            (API ? '' : '<div class="notice">ระบบอัปโหลดรูปยังไม่ได้เปิดใช้</div>') +
          '</div>' +
        '</section>' +
        '<div class="sections">' +
          section(1, 'ตัวแปรที่ศึกษา', ICON.flask, true,
            '<div class="vars">' +
              '<div class="var"><b>ตัวแปรต้น</b>' + esc(p.variables.independent) + '</div>' +
              '<div class="var dep"><b>ตัวแปรตาม</b>' + esc(p.variables.dependent) + '</div>' +
              '<div class="var ctl"><b>ตัวแปรควบคุม</b>' + esc(p.variables.controlled) + '</div>' +
            '</div>') +
          section(2, 'วัสดุและอุปกรณ์', ICON.box, false,
            '<ul class="list">' + p.materials.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>') +
          '<section class="card section wide" style="--i:3" id="gal-materials"></section>' +
          section(4, 'วิธีดำเนินการทดลอง', ICON.list, false,
            '<ol class="steps">' + p.steps.map(function (s) { return '<li><span>' + esc(s) + '</span></li>'; }).join('') + '</ol>', true) +
          '<section class="card section wide" style="--i:5" id="gal-steps"></section>' +
          section(6, 'ตารางบันทึกผลการทดลอง', ICON.table, false,
            '<div class="table-wrap"><table><thead><tr>' + p.table.map(function (h) { return '<th scope="col">' + esc(h) + '</th>'; }).join('') +
            '</tr></thead><tbody>' + [1, 2, 3].map(function (n) {
              return '<tr><td>ชุดทดลองที่ ' + n + '</td>' + p.table.slice(1).map(function () { return '<td>…</td>'; }).join('') + '</tr>';
            }).join('') + '</tbody></table></div><p class="hint">บันทึกข้อมูลที่วัดได้จริง ทดลองซ้ำแล้วหาค่าเฉลี่ย</p>', true) +
        '</div>' +
      '</article>' + versionTag();

    renderGallery(p, 'materials');
    renderGallery(p, 'steps');
    window.scrollTo(0, 0);
    loadImages(p.cls);
  }

  function section(i, title, icon, accent, body, wide) {
    return '<section class="card section' + (wide ? ' wide' : '') + '" style="--i:' + i + '">' +
      '<h2 class="text-3d-soft"><span class="ico' + (accent ? ' accent' : '') + '">' + icon + '</span>' + esc(title) + '</h2>' + body + '</section>';
  }

  function renderGallery(p, kind) {
    var box = document.getElementById('gal-' + kind);
    if (!box) return;
    var conf = U.KINDS[kind];
    var list = imagesFor(p)[kind];
    var full = list.length >= conf.max;
    var loading = API && state.loading[p.cls] && !list.length;
    var head = '<div class="gallery-head"><h2 class="text-3d-soft"><span class="ico">' + ICON.image + '</span>' + esc(conf.label) + '</h2>' +
      '<span class="counter">' + list.length + ' / ' + conf.max + '</span>' +
      '<button class="btn" data-action="upload" data-kind="' + kind + '"' + (!API || full ? ' disabled' : '') + '>' + ICON.upload +
      (full ? 'ครบ ' + conf.max + ' รูปแล้ว' : 'อัปโหลดรูป') + '</button></div>';
    var body;
    if (loading) body = '<div class="no-photos"><span class="spinner" aria-hidden="true"></span> กำลังโหลดรูป…</div>';
    else if (!list.length) body = '<div class="no-photos">ยังไม่มี' + esc(conf.label) + ' · อัปโหลดได้สูงสุด ' + conf.max + ' รูป</div>';
    else body = '<div class="photos">' + list.map(function (f, i) {
      return '<div class="photo" style="animation-delay:' + (i * 40) + 'ms">' +
        '<button class="view" data-action="view" data-id="' + esc(f.id) + '" aria-label="ดูรูปที่ ' + (i + 1) + '">' +
          imgTag(f.id, 600, conf.label + ' รูปที่ ' + (i + 1)) + '</button>' +
        (API ? '<div class="tools">' +
          '<button data-action="replace" data-kind="' + kind + '" data-id="' + esc(f.id) + '" aria-label="เปลี่ยนรูปที่ ' + (i + 1) + '">' + ICON.swap + '</button>' +
          '<button class="del" data-action="delete" data-kind="' + kind + '" data-id="' + esc(f.id) + '" aria-label="ลบรูปที่ ' + (i + 1) + '">' + ICON.trash + '</button>' +
        '</div>' : '') + '</div>';
    }).join('') + '</div>';
    box.innerHTML = head + body + '<p class="hint">ระบบย่อรูปให้อัตโนมัติไม่เกิน 1 MB ต่อรูป</p>';
  }

  /** อัปเดตเฉพาะส่วนที่เป็นรูป หลังโหลดรายการรูปหรืออัปโหลดเสร็จ */
  function refreshImages() {
    var route = U.parseRoute(location.hash);
    if (route.view === 'home') {
      // อัปเดตเฉพาะหน้าปกที่เปลี่ยน ไม่สร้างการ์ดใหม่ทั้งหมด (focus ไม่หาย animation ไม่เล่นซ้ำ)
      var covers = document.querySelectorAll('#grid .cover[data-cover]');
      if (!covers.length) { renderGrid(); return; }
      Array.prototype.forEach.call(covers, function (el) {
        var q = findProject(el.getAttribute('data-cover'));
        var key = coverKey(q);
        if (q && el.getAttribute('data-key') !== key) { el.innerHTML = coverInner(q, 800); el.setAttribute('data-key', key); }
      });
      return;
    }
    var p = findProject(route.id);
    if (!p) return;
    var coverImg = document.getElementById('coverImg');
    if (coverImg) coverImg.innerHTML = coverInner(p, 1600);
    var box = document.getElementById('coverBox');
    if (box) box.classList.toggle('no-cover', !imagesFor(p).cover.length);
    var label = document.getElementById('coverLabel');
    if (label) label.textContent = imagesFor(p).cover.length ? 'เปลี่ยนรูปหน้าปก' : 'อัปโหลดรูปหน้าปก';
    renderGallery(p, 'materials');
    renderGallery(p, 'steps');
  }

  /* ---------------- อัปโหลด / แก้ไข / ลบ ---------------- */

  function baseReq(p, kind) { return { cls: p.cls, projectId: p.id, title: p.title, kind: kind }; }

  function withBusy(fn, cls) {
    if (state.busy) { toast('รอให้รายการก่อนหน้าเสร็จก่อนนะ', 'error'); return; }
    state.busy = true;
    var failed = false;
    Promise.resolve().then(fn).then(function (r) { failed = r === 'resync'; },
      function (err) { failed = true; toast(err.message, 'error'); })
      .then(function () {
        state.busy = false;
        refreshImages();
        // มีอะไรผิดพลาด = หน้าจออาจไม่ตรงกับ Drive แล้ว ดึงรายการรูปใหม่
        if (failed && cls) loadImages(cls);
      });
  }

  function uploadFlow(p, kind) {
    var conf = U.KINDS[kind];
    var existing = kind === 'cover' ? 0 : imagesFor(p)[kind].length;
    pickFiles(kind !== 'cover').then(function (files) {
      if (!files.length) return;
      var quota = U.checkImageQuota(existing, files.length, conf.max);
      if (quota.accepted === 0) { toast(conf.label + 'ครบ ' + conf.max + ' รูปแล้ว ลบรูปเดิมก่อน', 'error'); return; }
      files = files.slice(0, quota.accepted);
      withBusy(function () {
        var done = 0;
        var errors = [];
        var stop = false;
        return files.reduce(function (chain, file, i) {
          return chain.then(function () {
            if (stop) return;
            var label = files.length > 1 ? ' (' + (i + 1) + '/' + files.length + ')' : '';
            toast('กำลังย่อรูป' + label, 'busy', true);
            return compressImage(file).then(function (img) {
              toast('กำลังอัปโหลด' + label + ' · ' + U.formatBytes(img.bytes), 'busy', true);
              var req = baseReq(p, kind);
              req.action = 'upload';
              req.dataUrl = img.dataUrl;
              return api(req);
            }).then(function (res) {
              var imgs = imagesFor(p);
              if (kind === 'cover') imgs.cover = [res.file];
              else imgs[kind].push(res.file);
              done++;
              refreshImages();
              if (res.file && res.file.warning) errors.push(res.file.warning);
            }).catch(function (err) {
              errors.push(file.name + ': ' + err.message);
              if (/ครบ|เต็ม|ถูกลบ|เชื่อมต่อ/.test(err.message)) stop = true; // ส่งรูปที่เหลือต่อไปก็ไม่ผ่าน
            });
          });
        }, Promise.resolve()).then(function () {
          var extra = quota.rejected ? ' (เกินจำนวน ข้ามไป ' + quota.rejected + ' รูป)' : '';
          if (errors.length) {
            toast('อัปโหลดได้ ' + done + ' จาก ' + files.length + ' รูป · ' + errors[errors.length - 1] + extra, 'error');
            return 'resync';
          }
          toast('อัปโหลดแล้ว ' + done + ' รูป' + extra);
        });
      }, p.cls);
    });
  }

  function replaceFlow(p, kind, fileId) {
    pickFiles(false).then(function (files) {
      if (!files.length) return;
      withBusy(function () {
        toast('กำลังย่อรูป', 'busy', true);
        return compressImage(files[0]).then(function (img) {
          toast('กำลังอัปโหลด · ' + U.formatBytes(img.bytes), 'busy', true);
          var req = baseReq(p, kind);
          req.action = 'replace';
          req.fileId = fileId;
          req.dataUrl = img.dataUrl;
          return api(req);
        }).then(function (res) {
          var list = imagesFor(p)[kind];
          var i = list.map(function (f) { return f.id; }).indexOf(fileId);
          if (i !== -1) list[i] = res.file; else list.push(res.file);
          toast('เปลี่ยนรูปแล้ว');
        });
      }, p.cls);
    });
  }

  function deleteFlow(p, kind, fileId, question) {
    if (!fileId) return;
    if (state.busy) { toast('รอให้รายการก่อนหน้าเสร็จก่อนนะ', 'error'); return; }
    if (!window.confirm(question || 'ลบรูปนี้ใช่ไหม? (รูปจะไปอยู่ในถังขยะของ Google Drive)')) return;
    withBusy(function () {
      toast('กำลังลบรูป', 'busy', true);
      var req = baseReq(p, kind);
      req.action = 'delete';
      req.fileId = fileId;
      return api(req).then(function () {
        var e = imagesFor(p);
        e[kind] = e[kind].filter(function (f) { return f.id !== fileId; });
        toast('ลบรูปแล้ว');
      });
    }, p.cls);
  }

  function openLightbox(fileId) {
    var img = lightbox.querySelector('img');
    delete img.dataset.retry;
    img.dataset.fid = fileId;
    img.dataset.w = 2000;
    img.src = U.driveImageUrl(fileId, 2000);
    img.alt = 'รูปขนาดใหญ่';
    lightbox.hidden = false;
    lightbox.querySelector('button').focus();
  }
  function closeLightbox() { lightbox.hidden = true; lightbox.querySelector('img').removeAttribute('src'); }
  lightbox.addEventListener('click', closeLightbox);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !lightbox.hidden) closeLightbox(); });

  app.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('ph-upload')) {
      e.preventDefault();
      e.target.click();
    }
  });

  app.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    var route = U.parseRoute(location.hash);
    var p = route.view === 'project' ? findProject(route.id) : null;
    if (btn.dataset.pid) {
      // ปุ่มบนหน้าปกในการ์ดหน้าแรก อยู่ใน <a> — อย่าให้กดแล้วเปิดหน้าโครงงาน
      e.preventDefault();
      e.stopPropagation();
      p = findProject(btn.dataset.pid);
    }
    var action = btn.dataset.action;
    if (action === 'view') { openLightbox(btn.dataset.id); return; }
    if (!p || !API) return;
    if (state.loading[p.cls]) { toast('รอโหลดรูปเดิมให้เสร็จก่อนนะ', 'error'); return; }
    if (action === 'upload') uploadFlow(p, btn.dataset.kind);
    else if (action === 'replace') replaceFlow(p, btn.dataset.kind, btn.dataset.id);
    else if (action === 'delete') deleteFlow(p, btn.dataset.kind, btn.dataset.id);
    else if (action === 'delete-cover') {
      // อ่าน id ตอนกด เพราะเปลี่ยนรูปหน้าปกแล้ว id จะเปลี่ยน
      var cur = imagesFor(p).cover[0];
      deleteFlow(p, 'cover', cur && cur.id,
        'ลบรูปหน้าปกใช่ไหม? หน้าปกจะกลับเป็นแบบเริ่มต้น (รูปจะไปอยู่ในถังขยะของ Google Drive)');
    }
  });

  /* ---------------- เส้นทาง + animation ---------------- */

  function render() {
    var route = U.parseRoute(location.hash);
    if (route.view === 'project') {
      var p = findProject(route.id);
      if (p) { renderProject(p); return; }
    }
    document.title = 'โครงงานวิทยาศาสตร์ ม.1 · สันทรายวิทยาคม';
    renderHome(route.cls || state.cls);
  }

  function navigate() {
    if (!state.data) return;
    if (!reduceMotion && document.startViewTransition) {
      var t = document.startViewTransition(render);
      // ถูกยกเลิกได้ถ้าหมุนจอ/ย่อหน้าต่างระหว่าง animation — ไม่ใช่ error
      [t.ready, t.finished, t.updateCallbackDone].forEach(function (pr) { if (pr) pr.catch(function () {}); });
    } else {
      render();
      app.classList.remove('view-enter');
      void app.offsetWidth;
      if (!reduceMotion) app.classList.add('view-enter');
    }
  }

  window.addEventListener('hashchange', navigate);

  loadData().then(function (data) {
    state.data = data;
    addWatermark();
    render();
  }).catch(function (err) {
    app.innerHTML = '<div class="card empty"><div class="badge">⚠️</div><h2>โหลดหน้าเว็บไม่สำเร็จ</h2><p>' + esc(err.message) + '</p></div>';
  });

  // ให้เทสต์ในเบราว์เซอร์เรียกได้
  window.__app = { compressImage: compressImage, state: state, refreshImages: refreshImages };
})();
