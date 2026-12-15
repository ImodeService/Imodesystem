/* I-MODE System (ระบบใหม่) · ตัวเลือกวันที่/เวลาแบบไทย ใช้ร่วมกัน (2026-12-15)
   คัดจาก case.js (ป๊อปอัปนัดหมายหน้ารายละเอียดเคส) ให้หน้าเปิดเคสใช้ตัวเดียวกัน
   ต้องมี style .dp-pop / .tp-pop จาก case.css */
(function () {
  'use strict';
  /* 2026-12-13: ช่องวันที่ = พิมพ์ได้ (วว/ดด/ปปปป พ.ศ. หรือ ค.ศ.) + กดแล้วมีปฏิทินเลื่อนลงมาให้เลือก ค่าจริงเก็บใน input ซ่อน (YYYY-MM-DD) */
  function thDatePicker(txt, hid, onPick) {
    var MON = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
    var pop = document.createElement('div'); pop.className = 'dp-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'เลือกวันที่');
    txt.parentNode.appendChild(pop);
    var view = new Date();
    function show(v) { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v || ''); txt.value = m ? m[3] + '/' + m[2] + '/' + (+m[1] + 543) : ''; }
    function set(v) { hid.value = v; show(v); if (onPick) onPick(v); }
    function parse(s) {
      var m = /^\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2,4})\s*$/.exec(s); if (!m) return null;
      var y = +m[3]; if (y < 100) y += 2500; if (y > 2400) y -= 543;
      var d = new Date(y, +m[2] - 1, +m[1]); return d.getDate() === +m[1] && d.getMonth() === +m[2] - 1 ? iso(d) : null;
    }
    function paint() {
      var y = view.getFullYear(), mo = view.getMonth(), first = new Date(y, mo, 1).getDay(), days = new Date(y, mo + 1, 0).getDate(), today = iso(new Date());
      var h = '<div class="dp-hd"><button type="button" data-nav="-1" aria-label="เดือนก่อน">‹</button><b>' + MON[mo] + ' ' + (y + 543) + '</b><button type="button" data-nav="1" aria-label="เดือนถัดไป">›</button></div><div class="dp-grid">';
      ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].forEach(function (w) { h += '<span class="dp-w">' + w + '</span>'; });
      for (var i = 0; i < first; i++) h += '<span></span>';
      for (var d = 1; d <= days; d++) { var v = y + '-' + pad(mo + 1) + '-' + pad(d);
        h += '<button type="button" data-d="' + v + '" class="' + (v === hid.value ? 'on ' : '') + (v === today ? 'td' : '') + '">' + d + '</button>'; }
      pop.innerHTML = h + '</div><div class="dp-ft"><button type="button" data-d="' + today + '">วันนี้</button></div>';
    }
    function open() { var cur = hid.value ? new Date(hid.value + 'T00:00') : new Date(); view = new Date(cur.getFullYear(), cur.getMonth(), 1); paint(); pop.hidden = false; }
    function close() { pop.hidden = true; }
    txt.addEventListener('click', open);
    txt.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { e.preventDefault(); open(); } else if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === 'Enter') { var v = parse(txt.value); if (v) { e.preventDefault(); set(v); close(); } } });
    txt.addEventListener('input', function () { var v = parse(txt.value); if (v) { hid.value = v; view = new Date(v + 'T00:00'); view.setDate(1); if (!pop.hidden) paint(); if (onPick) onPick(v); } });
    txt.addEventListener('blur', function () { setTimeout(function () { if (pop.contains(document.activeElement)) return; var v = parse(txt.value); if (v) set(v); else show(hid.value); close(); }, 150); });
    pop.addEventListener('mousedown', function (e) { e.preventDefault(); });
    pop.addEventListener('click', function (e) {
      var n = e.target.closest('[data-nav]'); if (n) { view.setMonth(view.getMonth() + +n.getAttribute('data-nav')); paint(); return; }
      var b = e.target.closest('[data-d]'); if (b) { set(b.getAttribute('data-d')); close(); txt.focus(); }
    });
    document.addEventListener('pointerdown', function (e) { if (!pop.hidden && e.target !== txt && !pop.contains(e.target)) close(); });
    return { set: set, show: show, close: close };
  }
  /* 2026-12-13: ช่องเวลา = พิมพ์ได้ (เช่น 9, 930, 9:30, 13.15) + กดแล้วมีกล่องเลือก 2 คอลัมน์ ชั่วโมง | นาที (เหมือนตัวเลือกเวลาเดิม) ค่าจริงเก็บใน input ซ่อน (HH:MM) */
  function thTimePicker(txt, hid) {
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var pop = document.createElement('div'); pop.className = 'dp-pop tp-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'เลือกเวลา');
    txt.parentNode.appendChild(pop);
    function show(v) { txt.value = v ? v + ' น.' : ''; }
    function set(v) { hid.value = v; show(v); }
    function parse(s) {
      s = String(s).replace(/น\.?|\s/g, ''); var m = /^(\d{1,2})(?:[:.]?(\d{2}))?$/.exec(s); if (!m) return null;
      var hh = +m[1], mm = m[2] == null ? 0 : +m[2]; return hh < 24 && mm < 60 ? pad(hh) + ':' + pad(mm) : null;
    }
    function cur() { var p = (hid.value || '09:00').split(':'); return { h: p[0], m: p[1] }; }
    function paint() {
      var c = cur(), hs = '', ms = '';
      for (var h = 0; h < 24; h++) hs += '<button type="button" data-h="' + pad(h) + '"' + (pad(h) === c.h ? ' class="on"' : '') + '>' + pad(h) + '</button>';
      for (var m = 0; m < 60; m += 5) ms += '<button type="button" data-m="' + pad(m) + '"' + (pad(m) === c.m ? ' class="on"' : '') + '>' + pad(m) + '</button>';
      pop.innerHTML = '<div class="tp-cols"><div class="tp-col" aria-label="ชั่วโมง"><div class="tp-cap">ชั่วโมง</div>' + hs + '</div><div class="tp-col" aria-label="นาที"><div class="tp-cap">นาที</div>' + ms + '</div></div>';
      function center() { Array.prototype.forEach.call(pop.querySelectorAll('.tp-col'), function (col) { var on = col.querySelector('.on'); if (on) col.scrollTop = on.offsetTop - (col.clientHeight - on.offsetHeight) / 2; }); }
      center(); requestAnimationFrame(center);
    }
    function open() { pop.hidden = false; paint(); }
    function close() { pop.hidden = true; }
    txt.addEventListener('click', open);
    txt.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { e.preventDefault(); open(); } else if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === 'Enter') { var v = parse(txt.value); if (v) { e.preventDefault(); set(v); close(); } } });
    txt.addEventListener('input', function () { var v = parse(txt.value); if (v) hid.value = v; });
    txt.addEventListener('blur', function () { setTimeout(function () { if (pop.contains(document.activeElement)) return; var v = parse(txt.value); if (v) set(v); else show(hid.value); close(); }, 150); });
    pop.addEventListener('mousedown', function (e) { e.preventDefault(); });
    pop.addEventListener('click', function (e) {
      var c = cur(), h = e.target.closest('[data-h]'), m = e.target.closest('[data-m]');
      if (h) { set(h.getAttribute('data-h') + ':' + c.m); paint(); }          // เลือกชั่วโมง: ยังเปิดไว้ให้เลือกนาที
      else if (m) { set(c.h + ':' + m.getAttribute('data-m')); close(); txt.focus(); }
    });
    document.addEventListener('pointerdown', function (e) { if (!pop.hidden && e.target !== txt && !pop.contains(e.target)) close(); });
    return { set: set, close: close };
  }
  window.ThPickers = { date: thDatePicker, time: thTimePicker };
})();
