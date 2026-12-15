/* I-MODE System (ระบบใหม่) · ตัวเลือกสีประจำบัญชี ใช้ร่วมกันหลายหน้า (2026-12-15)
   สีนี้ใช้เป็นสีงานในปฏิทิน และสีวงกลมหน้าชื่อ (profiles.color)
   - NextColor.canEdit(api)  → true ถ้าเป็น Dev / CEO / Admin / Service Manager / Technical Lead (ฐานข้อมูลตรวจซ้ำใน account_set_color)
   - NextColor.popover(anchor, hex, onSave)  → ป๊อปอัปฝั่งขวาของจอ (ระดับเดียวกับปุ่ม) ลากย้ายได้: กล่องความเข้ม + แถบสีไหล + ตาราง 16 สี · onSave(hex) คืน '' หรือข้อความผิดพลาด
   - NextColor.inline(hex, onChange) → element ตัวเลือกสีแบบฝังในฟอร์ม (ฟอร์มเพิ่มบัญชี)
   - NextColor.save(api, key, hex)    → เรียก RPC account_set_color (key = technician_id หรือ id ของบัญชี)
   - NextColor.freeColor(usedList)    → สีในชุดหลักที่ยังไม่มีใครใช้ */
(function () {
  'use strict';
  var ROLES = ['Dev', 'CEO', 'Admin', 'Service Manager', 'Technical Lead'];
  var PALETTE = ['#2F6FDE', '#E0793B', '#2E9E6B', '#8A4FBF', '#C2415D', '#0E8A9A', '#9A7B0A', '#5A6478'];
  var PRESETS = ['#E53935', '#E91E63', '#9C27B0', '#673AB7', '#3F51B5', '#2196F3', '#03A9F4', '#00BCD4',
    '#009688', '#4CAF50', '#8BC34A', '#CDDC39', '#FFC107', '#FF9800', '#FF5722', '#795548'];
  var HEX = /^#[0-9a-f]{6}$/i;

  function css() {
    if (document.getElementById('ncCss')) return;
    var s = document.createElement('style'); s.id = 'ncCss';
    s.textContent =
      '.nc-pk{width:260px;max-width:100%;border:1px solid var(--line);border-radius:12px;padding:12px;background:var(--card);color:var(--fg);box-sizing:border-box}' +
      '.nc-pop{position:fixed;z-index:1000;box-shadow:0 8px 24px rgba(0,0,0,.25);cursor:move}' +
      '.nc-bar{display:flex;align-items:center;gap:6px;margin:-4px 0 8px;font-size:13px;color:var(--mut);user-select:none;touch-action:none}.nc-bar b{font-weight:600;color:var(--fg)}.nc-pop .nc-grid,.nc-pop input,.nc-pop .nc-btns{cursor:auto}' +
      '.nc-sq{height:130px;border-radius:8px;position:relative;cursor:crosshair;touch-action:none;background-image:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,transparent)}' +
      '.nc-sq b{position:absolute;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.4);box-sizing:border-box;pointer-events:none}' +
      '.nc-hue{height:14px;border-radius:7px;margin:12px 0;position:relative;cursor:pointer;touch-action:none;background:linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)}' +
      '.nc-hue b{position:absolute;top:-3px;width:20px;height:20px;margin-left:-10px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.4);box-sizing:border-box;pointer-events:none}' +
      '.nc-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:6px}' +
      '.nc-grid button{aspect-ratio:1;border-radius:6px;border:2px solid transparent;padding:0;cursor:pointer;min-width:0}' +
      '.nc-grid button[aria-pressed="true"]{border-color:var(--fg)}' +
      '.nc-row{display:flex;align-items:center;gap:8px;margin-top:10px}' +
      '.nc-row i{width:24px;height:24px;border-radius:50%;display:inline-block;flex:none;border:1px solid var(--line)}' +
      '.nc-row input{width:92px;height:32px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg);font:inherit;font-size:13px;padding:0 8px;text-transform:uppercase}' +
      '.nc-hint{font-size:12px;color:var(--mut);margin:8px 0 0;line-height:1.5}' +
      '.nc-btns{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}' +
      '.nc-err{color:var(--bad-fg);font-size:12px;margin:8px 0 0}' +
      '.nc-dot,button.nc-dot{-webkit-appearance:none;appearance:none;box-sizing:border-box;width:28px;height:28px;min-width:28px;min-height:28px;margin:0;border-radius:50%;border:2px solid var(--line);padding:0;display:inline-block;vertical-align:middle;flex:none;font-size:0;line-height:0;background-clip:padding-box;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}' +
      'button.nc-dot{cursor:pointer}button.nc-dot:hover,button.nc-dot[aria-expanded="true"]{border-color:var(--fg)}' +
      '.nc-field{display:flex;flex-direction:column;gap:6px;margin-top:4px}.nc-field>span{font-size:13px;color:var(--mut)}';
    document.head.appendChild(s);
  }

  /* hex <-> hsv */
  function toHsv(hex) {
    var r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
  }
  function toHex(h, s, v) {
    var f = function (n) { var k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return '#' + [f(5), f(3), f(1)].map(function (x) { return ('0' + Math.round(x * 255).toString(16)).slice(-2); }).join('');
  }

  /* แผงเลือกสี (ใช้ทั้งแบบป๊อปอัปและแบบฝังในฟอร์ม) */
  function panel(hex, onChange) {
    css();
    var cur = HEX.test(hex || '') ? hex.toLowerCase() : PALETTE[0].toLowerCase(), hsv = toHsv(cur);
    var el = document.createElement('div'); el.className = 'nc-pk';
    el.innerHTML = '<div class="nc-sq" role="slider" aria-label="ความเข้มของสี" tabindex="0"><b></b></div>' +
      '<div class="nc-hue" role="slider" aria-label="โทนสี" aria-valuemin="0" aria-valuemax="360" tabindex="0"><b></b></div>' +
      '<div class="nc-grid">' + PRESETS.map(function (c) { return '<button type="button" data-c="' + c + '" style="background:' + c + '" aria-label="สี ' + c + '"></button>'; }).join('') + '</div>' +
      '<div class="nc-row"><i></i><input type="text" maxlength="7" aria-label="รหัสสี" spellcheck="false"></div>' +
      '<p class="nc-hint">ลากแถบสีไหลเลือกโทน ลากจุดในกล่องเลือกความเข้ม หรือกดสีจากตาราง</p>';
    var sq = el.querySelector('.nc-sq'), sb = sq.querySelector('b'), hu = el.querySelector('.nc-hue'), hb = hu.querySelector('b'), sw = el.querySelector('.nc-row i'), inp = el.querySelector('.nc-row input');
    function paint(fromInput) {
      sq.style.backgroundColor = toHex(hsv.h, 1, 1);
      sb.style.left = (hsv.s * 100) + '%'; sb.style.top = ((1 - hsv.v) * 100) + '%'; sb.style.background = cur;
      hb.style.left = (hsv.h / 360 * 100) + '%'; hb.style.background = toHex(hsv.h, 1, 1);
      hu.setAttribute('aria-valuenow', Math.round(hsv.h));
      sw.style.background = cur; if (!fromInput) inp.value = cur.toUpperCase();
      el.querySelectorAll('.nc-grid button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-c').toLowerCase() === cur)); });
    }
    function set(fromInput) { cur = toHex(hsv.h, hsv.s, hsv.v); paint(fromInput); if (onChange) onChange(cur); }
    function drag(box, fn) {
      box.addEventListener('pointerdown', function (e) {
        e.preventDefault(); box.setPointerCapture(e.pointerId); box.focus();
        var mv = function (ev) { var r = box.getBoundingClientRect(); fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height))); set(); };
        mv(e); box.onpointermove = mv;
        box.onpointerup = box.onpointercancel = function () { box.onpointermove = null; };
      });
    }
    drag(sq, function (x, y) { hsv.s = x; hsv.v = 1 - y; });
    drag(hu, function (x) { hsv.h = Math.min(359.9, x * 360); });
    hu.addEventListener('keydown', function (e) { var d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0; if (!d) return; e.preventDefault(); hsv.h = (hsv.h + d + 360) % 360; set(); });
    sq.addEventListener('keydown', function (e) {
      var k = { ArrowRight: [.04, 0], ArrowLeft: [-.04, 0], ArrowUp: [0, .04], ArrowDown: [0, -.04] }[e.key]; if (!k) return;
      e.preventDefault(); hsv.s = Math.max(0, Math.min(1, hsv.s + k[0])); hsv.v = Math.max(0, Math.min(1, hsv.v + k[1])); set();
    });
    el.querySelector('.nc-grid').addEventListener('click', function (e) { var b = e.target.closest('[data-c]'); if (!b) return; hsv = toHsv(b.getAttribute('data-c')); set(); });
    inp.addEventListener('input', function () { var v = inp.value.trim(); if (v[0] !== '#') v = '#' + v; if (HEX.test(v)) { hsv = toHsv(v); set(true); } });
    paint();
    el.value = function () { return cur; };
    return el;
  }

  function close() { var p = document.getElementById('ncPop'); if (p) { if (p._anchor) { p._anchor.setAttribute('aria-expanded', 'false'); if (p._orig) p._anchor.style.background = p._orig; } p.remove(); } }
  document.addEventListener('pointerdown', function (e) { var p = document.getElementById('ncPop'); if (p && !p.contains(e.target) && !(p._anchor && p._anchor.contains(e.target))) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', close);
  window.addEventListener('scroll', function (e) { var p = document.getElementById('ncPop'); if (p && !p.contains(e.target)) close(); }, true);

  /* ป๊อปอัปใต้ปุ่มวงกลม · กดบันทึกแล้วเรียก onSave(hex) */
  function popover(anchor, hex, onSave) {
    var again = document.getElementById('ncPop'); if (again && again._anchor === anchor) { close(); return; }
    close(); css();
    var pk = panel(hex, function (c) { anchor.style.background = c; });
    pk.id = 'ncPop'; pk.classList.add('nc-pop'); pk._anchor = anchor; pk._orig = hex;
    pk.setAttribute('role', 'dialog'); pk.setAttribute('aria-label', 'เลือกสีประจำบัญชี');
    var ft = document.createElement('div');
    ft.innerHTML = '<p class="nc-err" hidden></p><div class="nc-btns"><button type="button" class="nx-btn" data-x>ยกเลิก</button><button type="button" class="nx-btn primary" data-ok>บันทึกสี</button></div>';
    pk.appendChild(ft);
    document.body.appendChild(pk);
    var bar = document.createElement('div'); bar.className = 'nc-bar'; bar.innerHTML = '<span aria-hidden="true">⠿</span><b>สีประจำบัญชี</b><span>· ลากเพื่อย้าย</span>';
    pk.insertBefore(bar, pk.firstChild);
    /* เปิดที่ฝั่งขวาของจอ ระดับเดียวกับวงกลมที่กด · ไม่ล้นจอ */
    var r = anchor.getBoundingClientRect(), w = pk.offsetWidth, h = pk.offsetHeight;
    function place(x, y) {
      pk.style.left = Math.max(8, Math.min(x, window.innerWidth - pk.offsetWidth - 8)) + 'px';
      pk.style.top = Math.max(8, Math.min(y, window.innerHeight - pk.offsetHeight - 8)) + 'px';
    }
    place(window.innerWidth - w - 24, r.top + r.height / 2 - h / 2);
    /* ลากย้าย: จับตรงพื้นกล่อง/หัวกล่อง (ไม่ใช่กล่องสี แถบสี ตารางสี ช่องพิมพ์ หรือปุ่ม) */
    pk.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.target.closest('.nc-sq,.nc-hue,.nc-grid,input,button')) return;
      e.preventDefault();
      var sx = e.clientX - pk.offsetLeft, sy = e.clientY - pk.offsetTop;
      pk.setPointerCapture(e.pointerId);
      pk.onpointermove = function (ev) { place(ev.clientX - sx, ev.clientY - sy); };
      pk.onpointerup = pk.onpointercancel = function () { pk.onpointermove = null; };
    });
    anchor.setAttribute('aria-expanded', 'true');
    ft.querySelector('[data-x]').onclick = function () { close(); };
    ft.querySelector('[data-ok]').onclick = async function () {
      var b = this, er = ft.querySelector('.nc-err'); b.disabled = true; er.hidden = true;
      var m = await onSave(pk.value());
      b.disabled = false;
      if (m) { er.textContent = m; er.hidden = false; return; }
      pk._orig = pk.value(); close();
    };
    pk.querySelector('.nc-sq').focus();
  }

  /* แบบฝังในฟอร์ม: วงกลมสี + แผงเลือกสีใต้วงกลม */
  function inline(hex, onChange, label) {
    css();
    var w = document.createElement('div'); w.className = 'nc-field nf-wide';
    w.innerHTML = '<span>' + (label || 'สีประจำบัญชี (งานของคนนี้จะขึ้นสีนี้ในปฏิทิน)') + '</span>';
    w.appendChild(panel(hex, onChange));
    return w;
  }

  function canEdit(api) {
    var u = api && api.user; if (!u) return false;
    return [u.role].concat(u.extraRoles || []).some(function (r) { return ROLES.indexOf(r) >= 0; });
  }
  async function save(api, key, hex) {
    var r = await api.sb.rpc('account_set_color', { p_tech: String(key), p_color: hex });
    if (!r.error) return '';
    return /function|does not exist|schema cache/i.test(r.error.message) ? 'ยังตั้งสีไม่ได้: ต้องรัน SQL 05 / 10 ก่อน' : 'บันทึกสีไม่สำเร็จ: ' + r.error.message;
  }
  function freeColor(used) {
    var u = (used || []).map(function (c) { return String(c || '').toLowerCase(); });
    for (var i = 0; i < PALETTE.length; i++) if (u.indexOf(PALETTE[i].toLowerCase()) < 0) return PALETTE[i];
    for (var j = 0; j < PRESETS.length; j++) if (u.indexOf(PRESETS[j].toLowerCase()) < 0) return PRESETS[j];
    return PALETTE[u.length % PALETTE.length];
  }

  css(); /* ใส่สไตล์ตั้งแต่โหลด: วงกลมสี (.nc-dot) ในตารางต้องกลมตั้งแต่แรก ไม่ต้องรอเปิดตัวเลือกสี */
  window.NextColor = { ROLES: ROLES, PALETTE: PALETTE, PRESETS: PRESETS, panel: panel, popover: popover, inline: inline, close: close, canEdit: canEdit, save: save, freeColor: freeColor, valid: function (c) { return HEX.test(c || ''); } };
})();
