/* I-MODE System (ระบบใหม่) · หน้ารายละเอียดเคส Service  (case.html?id=...)
   - แถบขั้น กดย้ายขั้นได้, ปุ่มขั้นต่อไป, พัก Hold / ลูกค้าตอบแล้ว (ผ่าน rpc case_move_stage)
   - ข้อมูลลูกค้า เครื่อง (+ประกัน) งาน ใบเสนอราคา รายงานบริการ รูป
   - แชทเคส (ตาราง case_messages เดิม) + แท็บประวัติการย้ายขั้น · ลากขอบซ้ายปรับความกว้างได้ (จำไว้ในเครื่อง)
   - ลบ = ย้ายไปถังขยะ (app_soft_delete ต้องมีเหตุผล) */
(async function () {
  'use strict';
  var C = window.SvCommon, esc = window.NextShell.esc;
  var $ = function (id) { return document.getElementById(id); };
  var pageEl = $('page'), errEl = $('err');
  var id = new URLSearchParams(location.search).get('id') || '';
  var api, c, techs = [], machine = null, warranty = null, pmRound = null, quotes = [], reports = [], msgs = [], tab = 'chat', busy = false;
  var openStep = null, openField = null, myIds = [];
  /* 2026-12-15 อนิเมชั่นแบบแอปเดิม: กล่องเลื่อนลง/ขึ้น + จาง, วงกลมเด้ง, เส้นไล่สีเขียว (ลดการเคลื่อนไหว = จางอย่างเดียว) */
  var animStep = false, animField = false, prevAt = null, swapStep = null, swapField = null;
  var REDUCE = false; try { REDUCE = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var EASE_IN = 'cubic-bezier(.22,.9,.3,1)';
  function slideIn(el) {
    if (!el || !el.animate) return;
    if (REDUCE) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 }); return; }
    var h = el.offsetHeight;
    el.style.overflow = 'hidden';
    var a = el.animate([{ height: '0px', opacity: 0, marginTop: '0px' }, { height: h + 'px', opacity: 1 }], { duration: 340, easing: EASE_IN });
    a.onfinish = a.oncancel = function () { el.style.overflow = ''; };
  }
  function slideOut(el, done) {
    if (!el || !el.animate) { done(); return; }
    if (REDUCE) { el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160 }).onfinish = done; return; }
    el.style.overflow = 'hidden';
    var a = el.animate([{ height: el.offsetHeight + 'px', opacity: 1 }, { height: '0px', opacity: 0, marginTop: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 280, easing: 'ease-in', fill: 'forwards' });
    var fin = false; function go() { if (!fin) { fin = true; done(); } }
    a.onfinish = go; setTimeout(go, 400);
  }
  /* 2026-12-15 สไลด์ซ้าย-ขวาแบบแอปเดิม: เปิดกล่องอยู่แล้วกดขั้นอื่น เนื้อหาเดิมเลื่อนออก เนื้อหาใหม่เลื่อนเข้าตามทิศของขั้น */
  function grabBox(el) { var inn = el && el.querySelector(':scope > .sd-in'); return inn ? { html: inn.innerHTML, h: el.offsetHeight } : null; }
  function slideSwap(box, old, dir) {
    if (!box || !old || !dir || REDUCE || !box.animate) return;
    var inn = box.querySelector(':scope > .sd-in'); if (!inn) return;
    var newH = box.offsetHeight, ly = document.createElement('div');
    ly.className = 'sd-in sd-old'; ly.innerHTML = old.html; ly.setAttribute('aria-hidden', 'true'); ly.inert = true;
    box.classList.add('sd-swap'); box.appendChild(ly);
    var o = { duration: 400, easing: EASE_IN };
    box.animate([{ height: old.h + 'px' }, { height: newH + 'px' }], o);
    ly.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(' + (-dir * 100) + '%)', opacity: 0 }], { duration: 400, easing: EASE_IN, fill: 'forwards' });
    inn.animate([{ transform: 'translateX(' + (dir * 100) + '%)', opacity: 0 }, { transform: 'none', opacity: 1 }], o);
    setTimeout(function () { ly.remove(); box.classList.remove('sd-swap'); }, 430);
  }
  /* มือถือ: แถบขั้นปัดซ้าย-ขวาได้ และเลื่อนไปที่ขั้นที่เปิด/ขั้นปัจจุบันให้อัตโนมัติ */
  var barFirst = true;
  function centerBar() {
    var ol = pageEl.querySelector('.cs-steps > ol'); if (!ol || ol.scrollWidth <= ol.clientWidth + 2) return;
    var li = ol.querySelector('li.open') || ol.querySelector('li[aria-current]'); if (!li) return;
    var r = li.getBoundingClientRect(), R = ol.getBoundingClientRect();
    var left = ol.scrollLeft + (r.left - R.left) - (ol.clientWidth - r.width) / 2;
    try { ol.scrollTo({ left: left, behavior: barFirst || REDUCE ? 'auto' : 'smooth' }); } catch (e) { ol.scrollLeft = left; }
    barFirst = false;
  }
  /* หลังวาดหน้า: เล่นอนิเมชั่นเฉพาะส่วนที่เพิ่งเปลี่ยน */
  function afterPaint() {
    if (animStep) slideIn(pageEl.querySelector('.cs-steps .sd'));
    if (animField) slideIn(pageEl.querySelector('.sd-fd'));
    if (swapStep) slideSwap(pageEl.querySelector('.cs-steps .sd'), swapStep, swapStep.dir);
    if (swapField) slideSwap(pageEl.querySelector('.sd-fd'), swapField, swapField.dir);
    animStep = animField = false; swapStep = swapField = null;
    centerBar();
    if (!C.isOnsite(c)) return;
    var at = C.ONSITE_FLOW.indexOf(C.baseStage(c));
    if (prevAt != null && at > prevAt && !REDUCE) {
      var lis = pageEl.querySelectorAll('.cs-steps > ol > li');
      for (var i = prevAt + 1; i <= at; i++) if (lis[i]) { lis[i].classList.add('grow'); lis[i].style.setProperty('--d', ((i - prevAt - 1) * 0.18) + 's'); }
    }
    prevAt = at;
  }
  var WKEY = 'imode.next.caseChatW';

  function showErr(m) { errEl.innerHTML = m ? '<div class="nx-err" role="alert">' + esc(m) + '</div>' : ''; }
  function field(label, val, cls) { return '<div class="lb">' + esc(label) + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + (val || '<span class="mut">-</span>') + '</div>'; }

  /* 2026-12-01 หน้าใหม่: วงกลมตัวเลขแบบหน้าเดิม (เสร็จ = เขียว ✓, ตอนนี้ = กรมท่า) กดวงกลมเพื่อย้ายขั้นได้ */
  function stageDate(s) {
    var log = Array.isArray(c.stage_log) ? c.stage_log : [], hit = null;
    log.forEach(function (l) { if (l.to === s) hit = l.at; });
    if (!hit && s === 'received') hit = c.created_at;
    return hit ? C.fmtDate(hit, false) : '';
  }
  /* 2026-12-15: เคส Onsite / ติดตั้ง = 5 ขั้นแบบแอปเดิม กดวงกลมแล้วมีกล่องข้อมูลของขั้นนั้นลงมา (กดซ้ำ/ปุ่มปิด = ปิด)
     ขั้น 3 มีขั้นย่อยของช่าง 9 ขั้น · ช่างที่ได้รับมอบหมายย้ายได้เฉพาะขั้นย่อย · คนที่มีสิทธิ์ service.edit (แอดมินขึ้นไป) ย้ายขั้นหลักได้ทุกขั้น ไม่ต้องรอช่าง */
  function isMine() {
    return String(c.assignee || '').split(',').map(function (x) { return x.trim(); }).some(function (x) { return x && myIds.indexOf(x) >= 0; });
  }
  function canField() { return api.can('service.edit') || isMine(); }
  function hasReport() { return reports.length > 0; }
  function fieldHits() {
    var hit = {}; (Array.isArray(c.field_status_log) ? c.field_status_log : []).forEach(function (l) { if (l && l.status) hit[l.status] = l; });
    return hit;
  }
  function onsiteStageDate(s) {
    if (s === 'inspect' && c.appointment) return C.fmtDate(c.appointment);
    return stageDate(s);
  }
  function onsiteBar() {
    var F = C.ONSITE_FLOW, st = C.stageOf(c), held = st === 'hold', base = C.baseStage(c), at = F.indexOf(base);
    var wait = base === 'repair' && !C.fieldDone(c, hasReport());
    return '<nav class="nx-card cs-steps" aria-label="ขั้นของเคส"><ol>' + F.map(function (s, i) {
      var cls = (i < at ? 'done' : (i === at ? (held ? 'held' : 'cur') : '')) + (openStep === s ? ' open' : '') + (wait && s === 'return' ? ' lockd' : '');
      var dot = i < at ? '✓' : (i === at && held ? '⏸️' : String(i + 1));
      var sub = i === at ? (held ? 'Hold ' + C.holdDays(c) + ' วัน' : 'ตอนนี้') : (i < at ? onsiteStageDate(s) : (wait && s === 'return' ? '🔒 รอช่าง' : ''));
      var inner = '<i aria-hidden="true">' + dot + '</i><span>' + esc(C.stageLabel(c, s)) + '</span>' + (sub ? '<small>' + esc(sub) + '</small>' : '');
      return '<li class="' + cls + '"' + (i === at ? ' aria-current="step"' : '') + '><button type="button" data-step="' + s + '" aria-expanded="' + (openStep === s) + '" title="ดูรายละเอียดขั้นนี้">' + inner + '</button></li>';
    }).join('') + '</ol>' + (held ? '<div class="held-tag">⏸️ พัก Hold ' + C.holdDays(c) + ' วัน · รอลูกค้าตัดสินใจ</div>' : '') +
      (openStep ? '<div class="sd"><div class="sd-in">' + drawerHtml(openStep) + '</div></div>' : '') + '</nav>';
  }
  function drawerHtml(s) {
    var F = C.ONSITE_FLOW, i = F.indexOf(s), base = C.baseStage(c), at = F.indexOf(base), edit = api.can('service.edit');
    function head(sub) { return '<div class="sd-head"><h3>' + (i + 1) + '. ' + esc(C.stageLabel(c, s)) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</h3><button type="button" class="sd-x" data-step="' + s + '">ปิด</button></div>'; }
    function kv(l, v) { return '<dt>' + esc(l) + '</dt><dd>' + (v || '<span class="mut">-</span>') + '</dd>'; }
    /* แอดมินขึ้นไปย้ายมาขั้นนี้ได้เลย (ขั้นอื่นที่ไม่ใช่ขั้นปัจจุบัน) */
    var jump = edit && i !== at && C.stageOf(c) !== 'closed' ? '<button type="button" class="cs-a" data-jump="' + s + '">ย้ายเคสมาขั้นนี้</button>' : '';
    var h = '';
    if (s === 'received') {
      h = head('เคสนี้เข้ามาอย่างไร') + '<dl class="sd-kv">' + kv('รับแจ้ง', esc(C.fmtDate(c.created_at))) + kv('ช่องทาง', esc(c.channel || '')) +
        kv('ผู้ติดต่อ', esc([c.contact, c.phone].filter(Boolean).join(' · '))) + kv(c.service_type === 'PM' ? 'รายละเอียดงาน PM' : c.service_type === 'ติดตั้งเครื่อง' ? 'รายละเอียดเพิ่มเติม' : 'อาการที่แจ้ง', esc(c.issue || '')) + '</dl>';
    } else if (s === 'inspect') {
      var qs = quotes.length ? quotes.map(function (q) { return esc(q.id) + (q.status ? ' · ' + esc(q.status) : ''); }).join('<br>') : '<span class="mut">เคสนี้ยังไม่มีใบเสนอราคา</span>';
      var crew = String(c.assignee || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      h = head('ใครรับผิดชอบ และนัดลูกค้าไว้เมื่อไร') +
        '<dl class="sd-kv">' + kv('ใบเสนอราคา', qs) + '</dl>' +
        (api.can('quote.view') || api.can('quote.edit') ? '<div class="sd-acts"><a class="cs-a" href="../../modules/service/quote-service.html?caseId=' + encodeURIComponent(c.id) + '">ทำใบเสนอราคา ›</a></div>' : '') +
        '<hr class="sd-hr"><dl class="sd-kv">' +
        kv('ช่างผู้รับผิดชอบ' + (crew.length > 1 ? ' (' + crew.length + ' คน)' : ''), crew.length ? crew.map(function (t, k) {
          return '<span class="sd-crew">' + esc(C.techNames(t, techs)) + (k === 0 && crew.length > 1 ? ' <b>หัวหน้างาน</b>' : '') + '</span>';
        }).join('') : '<span class="mut">ยังไม่ได้มอบหมายช่าง</span>') +
        kv('นัดหมาย', c.appointment ? esc(C.fmtDate(c.appointment)) : '<span class="mut">ยังไม่มีนัดหมาย</span>') +
        kv('สถานที่', esc(c.location || '')) + '</dl>' +
        (api.can('calendar.edit') || edit ? '<div class="sd-acts"><button type="button" class="cs-a" data-assign>' + (crew.length || c.appointment ? 'แก้ไขช่าง / นัดหมาย ›' : 'เลือกช่างและวันนัดหมาย ›') + '</button></div>' : '');
    } else if (s === 'repair') {
      var hit = fieldHits(), cur = c.field_status || '', done = C.fieldDone(c, hasReport()), ci = C.FIELD_STEPS.indexOf(cur);
      var dots = C.FIELD_STEPS.map(function (fs, k) {
        var on = !!hit[fs] && (ci < 0 || k <= ci || fs === 'รออะไหล่');
        return '<li class="' + (on ? 'done' : '') + (fs === cur ? ' now' : '') + (openField === k ? ' open' : '') + '"><button type="button" data-fstep="' + k + '" aria-expanded="' + (openField === k) + '">' +
          '<i aria-hidden="true">' + (fs === cur ? String(k + 1) : on ? '✓' : String(k + 1)) + '</i><span>' + esc(fs) + '</span>' +
          (hit[fs] ? '<small>' + esc(C.fmtDate(hit[fs].createdAt || hit[fs].at)) + '</small>' : '') + '</button></li>';
      }).join('');
      var nextF = ci < 0 ? C.FIELD_STEPS[0] : (cur === 'รออะไหล่' ? 'ทดสอบเครื่อง' : C.FIELD_STEPS[ci + 1]);
      if (cur === 'กำลัง PM / Maintenance') nextF = 'ทดสอบเครื่อง';
      h = head('ความคืบหน้าที่ช่างอัปเดตจากหน้างาน · กดวงกลมเพื่อดูรายละเอียด') + '<ol class="sd-field">' + dots + '</ol>' +
        (openField != null ? fieldDetail(openField) : '') +
        '<p class="' + (done ? 'sd-ok' : 'sd-wait') + '">' + (done ? '✔ ช่างทำงานเสร็จแล้ว ไปขั้น "งานเสร็จ / ตรวจรับ" ได้'
          : '⏳ ยังรอช่างอัปเดตให้ถึง "จบงาน" หรือบันทึกใบตรวจ' + (edit ? ' (แอดมินกดข้ามไปขั้นถัดไปได้)' : '')) + '</p>' +
        '<div class="sd-acts">' + (canField() && !done && nextF ? '<button type="button" class="cs-a go" data-fset="' + esc(nextF) + '">ถัดไป: ' + esc(nextF) + ' →</button>' : '') +
        (canField() && !done && cur !== 'รออะไหล่' && ci >= 0 ? '<button type="button" class="cs-a hold" data-fset="รออะไหล่">📦 รออะไหล่</button>' : '') +
        '<a class="cs-a" href="../../modules/service/index.html?page=field-service&caseId=' + encodeURIComponent(c.id) + '&intent=field">เปิดหน้างานช่าง ›</a></div>';
    } else if (s === 'return') {
      h = head('ใบตรวจและเอกสารของงานนี้') + '<dl class="sd-kv">' +
        kv('ใบตรวจ', reports.length ? reports.map(function (r) { return '<a href="reports.html?id=' + encodeURIComponent(r.id) + '">' + esc(r.report_no || r.id) + '</a>'; }).join(', ') : '<span class="mut">ยังไม่มีใบตรวจ</span>') +
        kv('เครื่อง', esc([machine ? (machine.nameTh || machine.name) : c.machine, machine && machine.factorySn ? 'S/N ' + machine.factorySn : (c.serial ? 'S/N ' + c.serial : '')].filter(Boolean).join(' · '))) + '</dl>' +
        '<div class="sd-acts"><button type="button" class="cs-a" data-media-first>เอกสาร &amp; รูปภาพ ›</button>' +
        (c.machine_id ? '<a class="cs-a" href="../machines/detail.html?id=' + encodeURIComponent(c.machine_id) + '">ประวัติ / เอกสารเครื่อง ›</a>' : '') + '</div>' +
        '<p class="sd-hint">ตรวจรับเรียบร้อยแล้วกด "ตรวจรับแล้ว ปิดเคส"</p>';
    } else {
      h = head(base === 'closed' ? 'งานนี้จบแล้ว' : 'ยังไม่ได้ปิดเคส') + '<dl class="sd-kv">' + kv('ปิดเมื่อ', base === 'closed' ? esc(C.fmtDate(lastAt('closed') || c.updated_at)) : '') + '</dl>';
    }
    return h + (jump ? '<div class="sd-acts">' + jump + '</div>' : '');
  }
  function lastAt(s) { var hit = null; (Array.isArray(c.stage_log) ? c.stage_log : []).forEach(function (l) { if (l.to === s) hit = l.at; }); return hit; }
  function fieldDetail(k) {
    var fs = C.FIELD_STEPS[k], l = fieldHits()[fs];
    var body = !l ? '<p class="mut">ขั้นนี้ยังไม่ได้อัปเดต</p>'
      : '<dl class="sd-kv"><dt>เวลา</dt><dd>' + esc(C.fmtDate(l.createdAt || l.at)) + '</dd>' +
        (l.by_name || l.techId ? '<dt>โดย</dt><dd>' + esc(l.by_name || C.techNames(l.techId, techs)) + '</dd>' : '') +
        (l.note ? '<dt>หมายเหตุ</dt><dd>' + esc(l.note) + '</dd>' : '') + '</dl>' +
        (Array.isArray(l.media) && l.media.length ? '<div class="cs-media">' + l.media.map(function (m) {
          var src = typeof m === 'string' ? m : (m && (m.data || m.url)) || '';
          return src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener"><img src="' + esc(src) + '" alt="" loading="lazy"></a>' : '';
        }).join('') + '</div>' : '');
    return '<div class="sd-fd"><div class="sd-in"><b>' + (k + 1) + '. ' + esc(fs) + '</b>' + body +
      (canField() && c.field_status !== fs ? '<div class="sd-acts"><button type="button" class="cs-a" data-fset="' + esc(fs) + '">ตั้งเป็นขั้นนี้</button></div>' : '') + '</div></div>';
  }

  function stageBar() {
    if (C.isOnsite(c)) return onsiteBar();
    var st = C.stageOf(c), held = st === 'hold', base = held ? C.unholdStage(c) : st, at = C.FLOW.indexOf(base), edit = api.can('service.edit');
    return '<nav class="nx-card cs-steps" aria-label="ขั้นของเคส"><ol>' + C.FLOW.map(function (s, i) {
      var cls = i < at ? 'done' : (i === at ? (held ? 'held' : 'cur') : '');
      var dot = i < at ? '✓' : (i === at && held ? '⏸️' : String(i + 1));
      var sub = i === at ? (held ? 'Hold ' + C.holdDays(c) + ' วัน' : 'ตอนนี้') : (i < at ? stageDate(s) : '');
      var name = C.stageName(s).replace(' / รับเครื่อง', '');
      var inner = '<i aria-hidden="true">' + dot + '</i><span>' + esc(name) + '</span>' + (sub ? '<small>' + esc(sub) + '</small>' : '');
      return '<li class="' + cls + '"' + (i === at ? ' aria-current="step"' : '') + '>' +
        (edit && !(i === at && !held) ? '<button type="button" data-stage="' + s + '" title="ย้ายไปขั้นนี้">' + inner + '</button>' : '<div>' + inner + '</div>') + '</li>';
    }).join('') + '</ol>' + (held ? '<div class="held-tag">⏸️ พัก Hold ' + C.holdDays(c) + ' วัน · รอลูกค้าตัดสินใจ</div>' : '') + '</nav>';
  }

  function mediaHtml() {
    var m = Array.isArray(c.media) ? c.media : [];
    if (!m.length) return '<div class="mut" style="font-size:14px">ยังไม่มีรูป</div>';
    return '<div class="cs-media">' + m.map(function (x, i) {
      var src = x.data || x.url || '', isImg = /^data:image|\.(jpe?g|png|webp|gif)(\?|$)/i.test(src) || /^image\//.test(x.type || '');
      var isVid = /^data:video|\.(mp4|mov|webm)(\?|$)/i.test(src) || /^video\//.test(x.type || '');
      var inner = src && isImg ? '<img src="' + esc(src) + '" alt="" loading="lazy">' : '<span>' + (isVid ? '▶ วิดีโอ' : 'ไฟล์') + '<br><small>' + esc(x.name || '') + '</small></span>';
      return src ? '<button type="button" data-media="' + i + '" aria-label="เปิดไฟล์ ' + (i + 1) + '">' + inner + '</button>'
                 : '<div class="off" title="ไฟล์อยู่ในเครื่องที่อัปโหลด ยังไม่ได้ขึ้นเซิร์ฟเวอร์">' + inner + '</div>';
    }).join('') + '</div>';
  }

  function msgBody() {
    return msgs.length ? msgs.map(function (m) {
          var mine = m.author_id && api.user && m.author_id === api.user.id;
          var photos = Array.isArray(m.photos) ? m.photos.map(function (p) { var s = typeof p === 'string' ? p : (p && (p.data || p.url)); return s ? '<img src="' + esc(s) + '" alt="" loading="lazy">' : ''; }).join('') : '';
          return '<div class="msg' + (mine ? ' me' : '') + '"><b>' + esc(m.author_name || '') + ' · ' + esc(C.fmtDate(m.created_at)) + '</b>' + esc(m.body || '') + photos + '</div>';
        }).join('') : '<div class="mut" style="text-align:center;padding:24px 0">ยังไม่มีข้อความ</div>';
  }
  /* 2026-11-29: ข้อความใหม่จากคนอื่นขึ้นเองทันที (realtime) โดยไม่ล้างช่องที่กำลังพิมพ์ */
  function paintChat() {
    var b = $('chatBody'); if (!b || tab !== 'chat') return;
    var atEnd = b.scrollHeight - b.scrollTop - b.clientHeight < 80;
    b.innerHTML = msgBody(); if (atEnd) b.scrollTop = b.scrollHeight;
  }
  function addMsg(m) { if (!m || m.case_id !== id || msgs.some(function (x) { return x.id === m.id; })) return; msgs.push(m); paintChat(); }
  function chatHtml() {
    /* 2026-12-15: ประวัติ = การย้ายขั้นหลัก + ขั้นย่อยของช่าง (เรียงล่าสุดก่อน) */
    var log = (Array.isArray(c.stage_log) ? c.stage_log : []).map(function (l) { return { t: l.at, l: l }; })
      .concat((Array.isArray(c.field_status_log) ? c.field_status_log : []).map(function (f) { return { t: f.createdAt || f.at, f: f }; }))
      .sort(function (x, y) { return String(y.t || '').localeCompare(String(x.t || '')); });
    var body = tab === 'chat'
      ? msgBody()
      : (log.length ? log.map(function (e) {
          var l = e.l, f = e.f;
          if (f) return '<div class="ev">🔧 ' + esc(f.by_name || C.techNames(f.techId, techs) || 'ช่าง') + ' อัปเดตหน้างาน: ' + esc(f.status || '') +
            (f.note ? ' · ' + esc(f.note) : '') + '<br><small>' + esc(C.fmtDate(e.t)) + '</small></div>';
          return '<div class="ev">● ' + esc(l.by_name || '') + ' ย้าย ' + esc(l.from ? C.stageLabel(c, l.from) : '-') + ' → ' + esc(C.stageLabel(c, l.to)) +
            (l.note ? ' · ' + esc(l.note) : '') + '<br><small>' + esc(C.fmtDate(l.at)) + '</small></div>';
        }).join('') : '<div class="mut" style="text-align:center;padding:24px 0">ยังไม่มีประวัติการย้ายขั้นในระบบใหม่</div>');
    return '<section class="cs-chat nx-card" aria-label="แชทเคส">' +
      '<div class="rz" data-resize role="separator" aria-orientation="vertical" aria-label="ลากเพื่อปรับความกว้างแชท" tabindex="0"></div>' +
      '<div class="tabs" role="tablist"><button role="tab" type="button" data-tab="chat" aria-selected="' + (tab === 'chat') + '">แชทเคส</button><button role="tab" type="button" data-tab="log" aria-selected="' + (tab === 'log') + '">ประวัติ</button></div>' +
      '<div class="body" id="chatBody">' + body + '</div>' +
      (tab === 'chat' ? '<form class="send" id="sendForm"><label class="vh" for="msg">ข้อความ</label><input id="msg" autocomplete="off" placeholder="พิมพ์ข้อความ…"><button class="nx-btn primary" type="submit">ส่ง</button></form>' : '') +
      '</section>';
  }

  function ageDays() { var d = new Date(c.created_at); return isNaN(d) ? '' : Math.max(0, Math.floor((Date.now() - d) / 864e5)) + ' วัน'; }
  function ymdOf(v) { var d = new Date(v); return isNaN(d) ? '' : C.ymd(d); }

  function render() {
    var st = C.stageOf(c), held = st === 'hold', edit = api.can('service.edit'), nx = C.nextStageOf(c);
    var urgent = c.priority === 'ด่วนมาก' || c.priority === 'สูง';

    /* ปุ่มหลัก: ปุ่มเขียวใหญ่ = ไปขั้นต่อไป (หรือ "ลูกค้าตอบแล้ว" ตอน Hold) */
    var acts = '';
    if (edit && st !== 'closed') {
      if (held) acts += '<button type="button" class="cs-a go" data-move="' + C.unholdStage(c) + '">ลูกค้าตอบแล้ว ทำงานต่อ →</button>';
      else if (nx) acts += '<button type="button" class="cs-a go" data-move="' + nx + '">' + esc(C.nextLabelOf(c)) + ' →</button>';
    }
    var tel = String(c.phone || '').replace(/[^0-9+]/g, '');
    if (tel) acts += '<a class="cs-a call" href="tel:' + esc(tel) + '">📞 โทรหาลูกค้า</a>';
    if (api.can('calendar.view') || api.can('calendar.edit')) acts += (api.can('calendar.edit') || edit ? '<button type="button" class="cs-a" data-assign>📅 นัดหมาย / ช่าง</button>' : '<a class="cs-a" href="../calendar/index.html' + (c.appointment ? '?d=' + ymdOf(c.appointment) : '') + '">📅 นัดหมาย / ช่าง</a>');
    if (api.can('quote.view') || api.can('quote.edit')) acts += '<a class="cs-a" href="../../modules/service/quote-service.html?caseId=' + encodeURIComponent(c.id) + '">📄 ทำใบเสนอราคา</a>';
    if (edit && st !== 'closed' && !held) acts += '<button type="button" class="cs-a hold" data-move="hold">⏸️ พัก Hold</button>';

    var mName = machine ? (machine.nameTh || machine.name || '') : (c.machine || '');
    var mModel = machine ? machine.model : c.model;
    var sn = machine ? (machine.imodeSn || '') : '';
    var fsn = machine ? (machine.factorySn || machine.serial || '') : (c.serial || '');
    var w = '';
    if (warranty && warranty.end_date) {
      var live = new Date(warranty.end_date) >= new Date(new Date().toDateString());
      w = '<span class="nx-badge ' + (live ? 'ok' : 'bad') + '">' + (live ? 'ในประกัน ถึง ' : 'หมดประกัน ') + esc(C.fmtDate(warranty.end_date, false)) + '</span>';
    } else if (machine && machine.warranty) w = esc(machine.warranty);
    var map = c.map_url && /^https?:\/\//i.test(c.map_url) ? ' <a href="' + esc(c.map_url) + '" target="_blank" rel="noopener">เปิดแผนที่ ›</a>' : '';
    var nMedia = Array.isArray(c.media) ? c.media.length : 0;
    function kv(l, v) { return '<dt>' + esc(l) + '</dt><dd>' + (v || '<span class="mut">-</span>') + '</dd>'; }
    function tile(l, v) { return '<div><small>' + esc(l) + '</small><b>' + (v || '<span class="mut">-</span>') + '</b></div>'; }

    pageEl.innerHTML =
      '<div class="cs-grid" id="grid"><div class="cs-col">' +
        '<section class="nx-card cs-hd"><div class="tk"><h1>' + esc(c.ticket || c.id) + '</h1>' +
          '<span class="nx-badge cs-st' + (held ? ' hold' : '') + '">● ' + esc(C.stageLabel(c, held ? st : C.baseStage(c)).replace(' / รับเครื่อง', '')) + '</span>' +
          '<span class="nx-badge">' + esc(C.typeName(c.service_type)) + '</span>' +
          (c.priority && c.priority !== 'ปกติ' ? '<span class="nx-badge' + (urgent ? ' bad' : '') + '">' + esc(c.priority) + '</span>' : '') +
          (api.can('service.delete') ? '<button type="button" class="cs-del" data-del title="ย้ายเคสไปถังขยะ">ลบ</button>' : '') + '</div>' +
          '<div class="cu">' + esc(c.customer || '-') + '</div>' +
          '<div class="meta">' +
            '<span>📅 รับแจ้ง <b>' + esc(C.fmtDate(c.created_at)) + '</b></span>' +
            (ageDays() && st !== 'closed' ? '<span>⏳ อายุเคส <b>' + ageDays() + '</b></span>' : '') +
            (c.channel ? '<span>💬 ช่องทาง <b>' + esc(c.channel) + '</b></span>' : '') +
            (c.contact || c.phone ? '<span>👤 ผู้ติดต่อ <b>' + esc([c.contact, c.phone].filter(Boolean).join(' ')) + '</b></span>' : '') +
            (c.location || map ? '<span>📍 <b>' + esc(c.location || '') + '</b>' + map + '</span>' : '') +
          '</div></section>' +
        stageBar() +
        (acts ? '<div class="cs-acts">' + acts + '</div>' : '') +
        pmBox() +
        '<div class="cs-two">' +
          '<section class="nx-card cs-box cs-prob"><h2><span class="ic">❗</span>' + (c.service_type === 'PM' ? 'รายละเอียดงาน PM' : c.service_type === 'ติดตั้งเครื่อง' ? 'รายละเอียดเพิ่มเติม' : 'ปัญหาที่ลูกค้าแจ้ง') + '</h2>' +
            '<p class="issue">' + esc(c.issue || '-') + '</p>' +
            (c.note ? '<div class="note"><small>หมายเหตุ</small>' + esc(c.note) + '</div>' : '') +
            '<h3>รูป / วิดีโอ (' + nMedia + ')</h3>' + mediaHtml() + '</section>' +
          '<section class="nx-card cs-box"><h2><span class="ic soft">⚙</span>ข้อมูลเครื่องจักร</h2>' +
            '<dl class="cs-kv">' + kv('เครื่อง', esc([mName, mModel].filter(Boolean).join(' · '))) +
              kv('I-MODE S/N', sn ? '<span class="mono">' + esc(sn) + '</span>' : '') + kv('S/N โรงงาน', esc(fsn)) + kv('ประกัน', w) + '</dl>' +
            (c.machine_id ? '<a class="cs-lnk" href="../machines/detail.html?id=' + encodeURIComponent(c.machine_id) + '">ดูประวัติเครื่องนี้ ›</a>' : '') + '</section>' +
        '</div>' +
        '<section class="nx-card cs-box"><h2>งาน</h2><div class="cs-job">' +
          tile('ช่างรับผิดชอบ', esc(C.techNames(c.assignee, techs))) +
          tile('นัดหมาย', esc(C.fmtDate(c.appointment))) +
          tile('ใบเสนอราคา', quotes.map(function (q) { return esc(q.id) + (q.status ? ' · ' + esc(q.status) : ''); }).join('<br>')) +
          tile('รายงานบริการ', reports.map(function (r) { return '<a href="reports.html?id=' + encodeURIComponent(r.id) + '">' + esc(r.report_no || r.id) + '</a>' + (r.status ? ' · ' + esc(r.status) : ''); }).join('<br>')) +
        '</div></section>' +
      '</div>' +
      chatHtml() +
      '</div>';
    var w0 = 0; try { w0 = parseInt(localStorage.getItem(WKEY), 10) || 0; } catch (e) {}
    if (w0) $('grid').style.setProperty('--chat-w', w0 + 'px');
    var b = $('chatBody'); if (b && tab === 'chat') b.scrollTop = b.scrollHeight;
    afterPaint();
  }

  async function loadMsgs() {
    var r = await api.sb.from('case_messages').select('id,body,photos,author_id,author_name,created_at').eq('case_id', id).order('created_at').limit(300);
    msgs = r.error ? [] : (r.data || []);
  }
  async function load() {
    var r = await api.sb.from('service_cases').select('*').eq('id', id).is('deleted_at', null).maybeSingle();
    if (r.error) throw new Error('โหลดเคสไม่ได้: ' + r.error.message);
    if (!r.data) throw new Error('ไม่พบเคสนี้ (อาจถูกย้ายไปถังขยะแล้ว)');
    c = r.data;
    document.title = (c.ticket || 'เคส') + ' · I-MODE System';
    var jobs = [
      C.loadTechs(api.sb).then(function (t) { techs = t; }),
      api.sb.from('quotations').select('id,status,grand').eq('case_id', id).is('deleted_at', null).then(function (x) { quotes = x.data || []; }),
      api.sb.from('service_reports').select('id,report_no,status').eq('case_id', id).then(function (x) { reports = x.data || []; }),
      loadMsgs(),
      api.sb.from('profiles').select('technician_id,username').eq('id', api.user.id).maybeSingle().then(function (x) {
        var p = x.data || {}; myIds = [p.technician_id, p.username, api.user.username].filter(Boolean);
      })
    ];
    if (c.machine_id) {
      jobs.push(api.sb.from('machines').select('id,name,nameTh,model,serial,factorySn,imodeSn,warranty').eq('id', c.machine_id).maybeSingle().then(function (x) { machine = x.data || null; }));
      jobs.push(api.sb.from('machine_warranties').select('id,warranty_no,end_date').eq('machine_id', c.machine_id).order('end_date', { ascending: false }).limit(1).then(function (x) { warranty = (x.data || [])[0] || null; }));
    }
    /* 2026-12-16: เคส PM → รอบ PM ที่ผูกกับเคสนี้ (ยังไม่ได้รัน SQL 12 = ไม่มีช่อง case_id → ไม่แสดงรอบ) */
    pmRound = null;
    if (c.service_type === 'PM') jobs.push(api.sb.from('pm_rounds').select('id,warranty_id,round_no,rounds_total,due_date,stage').eq('case_id', id).is('deleted_at', null).limit(1).then(function (x) { pmRound = x.error ? null : ((x.data || [])[0] || null); }));
    await Promise.all(jobs);
  }
  /* 2026-12-16: กล่อง "ประกัน + PM" ในหน้าเคส PM */
  var PM_ST = { due: 'ถึงรอบ PM', informed: 'แจ้งลูกค้าแล้ว', booked: 'นัดแล้ว', visiting: 'ตรวจหน้างาน', report: 'ออกรายงาน', done: 'ปิดงาน', cancelled: 'ยกเลิกรอบนี้' };
  function pmBox() {
    if (c.service_type !== 'PM') return '';
    var wl = warranty && warranty.id ? '<a href="../warranty/index.html?id=' + encodeURIComponent(warranty.id) + '">' + esc(warranty.warranty_no || 'ใบประกัน') + ' ›</a>' : '<span class="mut">ไม่มีใบประกัน</span>';
    var rl = pmRound ? '<a href="../pm/index.html?round=' + encodeURIComponent(pmRound.id) + '">รอบ ' + pmRound.round_no + '/' + pmRound.rounds_total + ' · ' + esc(PM_ST[pmRound.stage] || pmRound.stage) + ' ›</a>' : '<span class="mut">ไม่ได้ผูกรอบ</span>';
    return '<section class="nx-card cs-box cs-pm"><h2><span class="ic soft">🛡</span>ประกัน + PM</h2>ใบประกัน ' + wl + ' · รอบ PM ' + rl +
      (pmRound && pmRound.stage !== 'done' && pmRound.stage !== 'cancelled' ? '<div class="mut" style="font-size:13px">ปิดเคสนี้แล้ว รอบ PM ' + pmRound.round_no + '/' + pmRound.rounds_total + ' ขยับเป็น "ปิดงาน" ให้เอง</div>' : '') + '</section>';
  }

  /* 2026-12-15: ป๊อปอัปยืนยันแบบแอปเดิม (แทน confirm ของเบราว์เซอร์) · คืนค่า Promise<true/false> */
  function askBox(title, lines, yes) {
    return new Promise(function (done) {
      var prev = document.activeElement, ovl = document.createElement('div');
      ovl.className = 'cs-ask';
      ovl.innerHTML = '<div class="cs-ask-card" role="alertdialog" aria-modal="true" aria-labelledby="csAskT"><div class="cs-ask-ic" aria-hidden="true">❓</div>' +
        '<h4 id="csAskT">' + esc(title) + '</h4><div class="cs-ask-body">' + lines.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '</div>' +
        '<div class="cs-ask-acts"><button type="button" class="cs-ask-no">ยกเลิก</button><button type="button" class="cs-ask-yes">' + esc(yes || 'ยืนยัน') + '</button></div></div>';
      function close(v) { document.removeEventListener('keydown', key, true); ovl.remove(); try { if (prev) prev.focus(); } catch (e) {} done(v); }
      function key(e) { if (e.key === 'Escape') { e.preventDefault(); close(false); } }
      ovl.addEventListener('click', function (e) { if (e.target === ovl || e.target.closest('.cs-ask-no')) close(false); else if (e.target.closest('.cs-ask-yes')) close(true); });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(ovl); ovl.querySelector('.cs-ask-yes').focus();
    });
  }
  /* Onsite: ช่างยังไม่จบงาน แต่จะไปขั้นหลังจาก "กำลังให้บริการ" = ข้ามแทนช่าง */
  function skipsTech(stage) {
    return C.isOnsite(c) && C.baseStage(c) === 'repair' && C.ONSITE_FLOW.indexOf(stage) > C.ONSITE_FLOW.indexOf('repair') && !C.fieldDone(c, hasReport());
  }
  /* กดวงกลม/ปุ่มย้ายไปขั้นที่ระบุ: ถามครั้งเดียว (รวมเรื่องข้ามขั้นที่รอช่าง) แล้วย้าย */
  async function askMove(stage) {
    var F = C.flowOf(c), from = F.indexOf(C.baseStage(c)), to = F.indexOf(stage), lines = [];
    var gap = to - from - 1;
    if (gap > 0) lines.push('ข้าม ' + gap + ' ขั้น: ' + F.slice(from + 1, to).map(function (x) { return C.stageLabel(c, x); }).join(', '));
    if (to < from) lines.push('ย้อนกลับจากขั้น "' + C.stageLabel(c, F[from]) + '"');
    var skip = skipsTech(stage);
    if (skip) lines.push('ช่างยังไม่ได้อัปเดตถึง "จบงาน" ระบบจะบันทึกในประวัติว่าคุณเป็นคนข้ามขั้นที่รอช่าง');
    if (!await askBox('จะไปขั้น "' + C.stageLabel(c, stage) + '" ไหม?', lines, 'ไปขั้นนี้')) return;
    move(stage, skip ? 'ข้ามขั้นที่รอช่าง' : '', true);
  }
  async function move(stage, note, asked) {
    if (busy) return;
    if (C.techBlock(c, stage)) { showErr(C.TECH_BLOCK_MSG); openAssign(); return; }
    if (!asked && skipsTech(stage)) {
      if (!await askBox('ข้ามขั้นที่รอช่าง?', ['ช่างยังไม่ได้อัปเดตถึง "จบงาน"', 'ไปขั้น "' + C.stageLabel(c, stage) + '" เลยไหม? ระบบจะบันทึกในประวัติว่าคุณเป็นคนข้าม'], 'ข้ามไปเลย')) return;
      note = 'ข้ามขั้นที่รอช่าง';
    }
    busy = true; showErr('');
    var res = await api.sb.rpc('case_move_stage', { p_case: id, p_stage: stage, p_note: note || '' });
    if (res.error) showErr('ย้ายขั้นไม่สำเร็จ: ' + res.error.message);
    else { var r = await api.sb.from('service_cases').select('*').eq('id', id).maybeSingle(); if (r.data) c = r.data; }
    busy = false; render();
  }

  /* ขั้นย่อยของช่าง: ผ่าน rpc case_field_step (ไฟล์ SQL 11) ช่างที่ได้รับมอบหมาย หรือคนที่มี service.edit เท่านั้น */
  async function setField(fs) {
    if (busy) return;
    busy = true; showErr('');
    var res = await api.sb.rpc('case_field_step', { p_case: id, p_status: fs, p_note: '' });
    if (res.error) showErr(/case_field_step/.test(res.error.message) && /function|find/i.test(res.error.message)
      ? 'ยังอัปเดตขั้นย่อยไม่ได้: ต้องรันไฟล์ next/supabase/11-onsite-field-step.sql ใน Supabase ก่อน'
      : 'อัปเดตขั้นไม่สำเร็จ: ' + res.error.message);
    else { var r = await api.sb.from('service_cases').select('*').eq('id', id).maybeSingle(); if (r.data) c = r.data; openField = null; }
    busy = false; render();
  }

  try {
    api = await window.NextShell.start({ title: 'Service', moduleId: 'service' });
    if (!id) throw new Error('ไม่ได้ระบุเคส');
    await load(); render();
  } catch (e) { pageEl.innerHTML = ''; showErr(e.message); return; }
  try {
    api.sb.channel('case-msg-' + id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'case_messages', filter: 'case_id=eq.' + id }, function (p) { addMsg(p.new); }).subscribe();
  } catch (e) {}
  /* 2026-12-15 Realtime แบบแอปเดิม: คนอื่นเปลี่ยนขั้น / ขั้นย่อยช่าง / ช่าง / นัดหมาย ของเคสนี้ หน้านี้อัปเดตเองไม่ต้องรีเฟรช
     ไม่ขัดจังหวะ: ถ้ากำลังบันทึก หรือเปิดหน้าต่างนัดหมาย/ป๊อปอัปอยู่ จะรอจนปิดก่อน · ข้อความที่พิมพ์ในแชทไม่หาย */
  var liveT = null;
  function sig(x) { return x ? [x.stage, x.stage_before_hold, x.field_status, x.assignee, x.appointment, x.status, x.priority, x.issue, x.machine_id, x.updated_at, JSON.stringify(x.field_status_log || []).length].join('|') : ''; }
  function liveSoon(ms) { clearTimeout(liveT); liveT = setTimeout(liveRefresh, ms || 400); }
  async function liveRefresh() {
    var dlg = $('asgDlg');
    if (busy || (dlg && dlg.open) || document.querySelector('.cs-ask')) { liveSoon(1500); return; }
    var r = await api.sb.from('service_cases').select('*').eq('id', id).maybeSingle();
    if (r.error || !r.data) return;
    if (r.data.deleted_at) { showErr('เคสนี้ถูกย้ายไปถังขยะโดยผู้ใช้อื่น'); return; }
    if (sig(r.data) === sig(c)) return;
    var mid = c.machine_id; c = r.data;
    if (c.machine_id !== mid) { try { await load(); } catch (e) {} }
    var m = $('msg'), val = m ? m.value : '', foc = m && document.activeElement === m, pos = m ? m.selectionStart : 0;
    render();
    m = $('msg'); if (m && val) { m.value = val; if (foc) { m.focus(); try { m.setSelectionRange(pos, pos); } catch (e) {} } } else if (m && foc) m.focus();
  }
  try {
    api.sb.channel('case-row-' + id).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'service_cases', filter: 'id=eq.' + id }, function () { liveSoon(); }).subscribe();
  } catch (e) {}
  /* สำรอง: กลับมาที่แท็บนี้แล้วดึงข้อความล่าสุด (กรณี realtime หลุด) */
  document.addEventListener('visibilitychange', async function () { if (document.visibilityState !== 'visible') return; await loadMsgs(); paintChat(); liveSoon(50); });

  pageEl.addEventListener('click', function (e) {
    var b;
    if ((b = e.target.closest('[data-move]'))) move(b.getAttribute('data-move'));
    else if ((b = e.target.closest('[data-step]'))) {
      var s = b.getAttribute('data-step');
      /* ขั้นที่เคสยังไปไม่ถึง + คนที่ย้ายขั้นหลักได้ = ถามย้ายขั้นทันที (ช่างกดได้แค่ดูกล่องข้อมูล) */
      if (api.can('service.edit') && C.stageOf(c) !== 'closed' && C.flowOf(c).indexOf(s) > C.flowOf(c).indexOf(C.baseStage(c))) { askMove(s); return; }
      if (openStep === s) slideOut(pageEl.querySelector('.cs-steps .sd'), function () { openStep = null; openField = null; render(); });
      else {
        var F0 = C.flowOf(c), was = openStep && grabBox(pageEl.querySelector('.cs-steps .sd'));
        if (was) { was.dir = F0.indexOf(s) > F0.indexOf(openStep) ? 1 : -1; swapStep = was; } else animStep = true;
        openStep = s; openField = null; render();
      }
    }
    else if ((b = e.target.closest('[data-fstep]'))) {
      var k = +b.getAttribute('data-fstep');
      if (openField === k) slideOut(pageEl.querySelector('.sd-fd'), function () { openField = null; render(); });
      else {
        var wf = openField != null && grabBox(pageEl.querySelector('.sd-fd'));
        if (wf) { wf.dir = k > openField ? 1 : -1; swapField = wf; } else animField = true;
        openField = k; render();
      }
    }
    else if ((b = e.target.closest('[data-fset]'))) setField(b.getAttribute('data-fset'));
    else if ((b = e.target.closest('[data-jump]'))) {
      askMove(b.getAttribute('data-jump'));
    }
    else if (e.target.closest('[data-media-first]')) { if (Array.isArray(c.media) && c.media.length) openMedia(c.media[0]); else showErr('เคสนี้ยังไม่มีรูปหรือเอกสาร'); }
    else if ((b = e.target.closest('[data-stage]'))) {
      var to = b.getAttribute('data-stage');
      if (window.confirm('ย้ายเคสไปขั้น "' + C.stageName(to) + '"?')) move(to);
    }
    else if ((b = e.target.closest('[data-tab]'))) { tab = b.getAttribute('data-tab'); render(); }
    else if ((b = e.target.closest('[data-media]'))) openMedia(c.media[+b.getAttribute('data-media')]);
    else if (e.target.closest('[data-assign]')) openAssign();
    else if (e.target.closest('[data-del]')) {
      $('delWhat').textContent = (c.ticket || c.id) + ' · ' + (c.customer || '') + ' (กู้คืนได้จากหน้าถังขยะ)';
      $('delReason').value = ''; $('delDlg').showModal();
    }
  });
  /* 2026-12-08: นัดหมาย / มอบหมายช่าง เป็นป๊อปอัปในหน้าเคส (ไม่ต้องไปหน้าปฏิทิน) */
  var asgSel = [];
  /* 2026-12-13: ช่างแบ่งหัวข้อตาม Role ของบัญชี (รวม Engineer) หมวดหัวหน้าอยู่ก่อนหมวดปกติของสายเดียวกัน
     บัญชีที่มีระดับหัวหน้า (Lead / Supervisor) ขึ้นเฉพาะหมวดหัวหน้า ไม่ซ้ำในหมวดอื่น */
  var ROLE_ORDER = ['หัวหน้าช่าง', 'Senior Technician', 'Technician', 'หัวหน้าวิศวกร', 'Engineer', 'หัวหน้า R&D', 'R&D'];
  var ROLE_TH = { 'Senior Technician': 'ช่างอาวุโส', 'Technician': 'ช่าง', 'Engineer': 'วิศวกร' };
  var LEAD_RE = /lead|supervisor|หัวหน้า/i;
  function techGroup(t) {
    var rs = (t.roles && t.roles.length ? t.roles : [t.role]).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    var lead = rs.filter(function (x) { return LEAD_RE.test(x); })[0];
    if (lead) return /r&d/i.test(lead) ? 'หัวหน้า R&D' : /engineer|วิศวกร/i.test(lead) ? 'หัวหน้าวิศวกร' : 'หัวหน้าช่าง';
    return rs[0] || 'อื่นๆ';
  }
  function asgTechsPaint() {
    var groups = {};
    techs.forEach(function (t) { var r = techGroup(t); (groups[r] = groups[r] || []).push(t); });
    var keys = Object.keys(groups).sort(function (a, b) {
      var ia = ROLE_ORDER.indexOf(a), ib = ROLE_ORDER.indexOf(b); ia = ia < 0 ? 99 : ia; ib = ib < 0 ? 99 : ib;
      return ia - ib || (a === 'อื่นๆ') - (b === 'อื่นๆ') || a.localeCompare(b);
    });
    $('asgTechs').innerHTML = keys.map(function (k) {
      var head = ROLE_TH[k] && ROLE_TH[k] !== k ? ROLE_TH[k] + ' (' + k + ')' : k;
      return '<div class="asg-grp">' + esc(head) + '</div><div class="asg-techs">' + groups[k].map(function (t) {
        var nm = t.name || t.id;
        return '<label><input type="checkbox" class="vh" value="' + esc(t.id) + '"' + (asgSel.indexOf(t.id) >= 0 ? ' checked' : '') + '>'
          + '<span class="asg-av" aria-hidden="true">' + esc(String(nm).trim().charAt(0).toUpperCase()) + '</span><span class="asg-nm">' + esc(nm) + '</span><span class="asg-ck" aria-hidden="true">✓</span></label>';
      }).join('') + '</div>';
    }).join('') || '<div class="mut" style="font-size:14px">ยังไม่มีรายชื่อช่าง</div>';
  }
  async function asgWarn() {
    var day = $('asgDay').value, w = $('asgWarn'); if (!day || !asgSel.length) { w.innerHTML = ''; return; }
    var r = await api.sb.from('service_cases').select('id,assignee').like('appointment', day + '%').is('deleted_at', null);
    w.innerHTML = asgSel.map(function (tid) {
      var n = (r.data || []).filter(function (x) { return x.id !== id && String(x.assignee || '').split(',').map(function (s) { return s.trim(); }).indexOf(tid) >= 0; }).length;
      return n ? '<div class="nc-warn">' + esc(C.techNames(tid, techs)) + ' มีงานวันนั้นแล้ว ' + n + ' งาน</div>' : '';
    }).join('');
  }
  function openAssign() {
    var ap = String(c.appointment || '');
    $('asgWhat').textContent = (c.ticket || c.id) + ' · ' + (c.customer || '');
    asgDP.set(ap.slice(0, 10)); asgTP.set((ap.match(/T(\d\d:\d\d)/) || [])[1] || '09:00'); asgDP.close(); asgTP.close(); asgQuickPaint();
    asgSel = String(c.assignee || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    $('asgErr').innerHTML = ''; asgTechsPaint(); asgWarn(); $('asgDlg').showModal();
  }
  $('asgTechs').addEventListener('change', function () {
    asgSel = Array.prototype.map.call($('asgTechs').querySelectorAll('input:checked'), function (x) { return x.value; }); asgWarn();
  });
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
  var asgDP = thDatePicker($('asgDayTxt'), $('asgDay'), function () { asgQuickPaint(); asgWarn(); });
  var asgTP = thTimePicker($('asgTimeTxt'), $('asgTime'));
  function asgQuickPaint() {
    Array.prototype.forEach.call($('asgQuick').querySelectorAll('[data-q]'), function (b) {
      var d = new Date(); d.setDate(d.getDate() + +b.getAttribute('data-q'));
      b.classList.toggle('on', C.ymd(d) === $('asgDay').value);
    });
  }
  $('asgQuick').addEventListener('click', function (e) {
    var b = e.target.closest('[data-q]'); if (!b) return;
    var d = new Date(); d.setDate(d.getDate() + +b.getAttribute('data-q')); asgDP.set(C.ymd(d));
  });
  /* กด Enter ในช่องกรอกต้องเป็น "บันทึก" ไม่ใช่ "ยกเลิก" (ปุ่มยกเลิกอยู่ก่อนในฟอร์ม เบราว์เซอร์เลยถือเป็นปุ่มหลัก) */
  Array.prototype.forEach.call($('asgForm').querySelectorAll('button[value="cancel"]'), function (b) {
    b.type = 'button'; b.addEventListener('click', function () { $('asgDlg').close('cancel'); });
  });
  $('asgForm').addEventListener('submit', async function (e) {
    if (e.submitter && e.submitter.value !== 'ok') return;
    e.preventDefault();
    var day = $('asgDay').value; if (!day) { $('asgErr').innerHTML = '<div class="nx-err" role="alert">เลือกวันที่ก่อน</div>'; return; }
    var btn = $('asgSave'); btn.disabled = true;
    var r = await api.sb.from('service_cases').update({ appointment: day + 'T' + ($('asgTime').value || '09:00'), assignee: asgSel.join(','), updated_at: new Date().toISOString() }).eq('id', id);
    btn.disabled = false;
    if (r.error) { $('asgErr').innerHTML = '<div class="nx-err" role="alert">บันทึกไม่สำเร็จ: ' + esc(r.error.message) + '</div>'; return; }
    var q = await api.sb.from('service_cases').select('*').eq('id', id).maybeSingle(); if (q.data) c = q.data;
    $('asgDlg').close('ok');
    /* 2026-12-15 (เจ้าของสั่ง): มีช่างอย่างน้อย 1 คน + วันนัด แล้วเคสยังอยู่ขั้นแรก = ขยับไปขั้นถัดไปเอง (ไม่ถอยขั้น) */
    if (asgSel.length && day && C.stageOf(c) === 'received' && api.can('service.edit')) { move('inspect', 'นัดหมายช่างแล้ว (อัตโนมัติ)', true); return; }
    render();
  });
  pageEl.addEventListener('submit', async function (e) {
    if (e.target.id !== 'sendForm') return;
    e.preventDefault();
    var inp = $('msg'), text = inp.value.trim(); if (!text) return;
    inp.disabled = true;
    var r = await api.sb.from('case_messages').insert({ case_id: id, body: text });
    inp.disabled = false;
    if (r.error) { showErr('ส่งข้อความไม่สำเร็จ: ' + r.error.message); return; }
    inp.value = ''; await loadMsgs(); paintChat(); var b = $('chatBody'); if (b) b.scrollTop = b.scrollHeight; inp.focus();
  });
  // ลากขอบซ้ายของแชทเพื่อปรับความกว้าง (คอม)
  pageEl.addEventListener('pointerdown', function (e) {
    var h = e.target.closest('[data-resize]'); if (!h) return;
    var grid = $('grid'), right = grid.getBoundingClientRect().right;
    h.setPointerCapture(e.pointerId);
    function mv(ev) { var w = Math.min(760, Math.max(300, right - ev.clientX)); grid.style.setProperty('--chat-w', w + 'px'); }
    function up() { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up);
      try { localStorage.setItem(WKEY, parseInt(getComputedStyle(grid).getPropertyValue('--chat-w'), 10) || ''); } catch (x) {} }
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
  });
  pageEl.addEventListener('keydown', function (e) {
    var h = e.target.closest('[data-resize]'); if (!h || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    var grid = $('grid'), cur = parseInt(getComputedStyle(grid).getPropertyValue('--chat-w'), 10) || 420;
    var w = Math.min(760, Math.max(300, cur + (e.key === 'ArrowLeft' ? 40 : -40)));
    grid.style.setProperty('--chat-w', w + 'px'); try { localStorage.setItem(WKEY, w); } catch (x) {}
    e.preventDefault();
  });

  function openMedia(m) {
    if (!m) return;
    var src = m.data || m.url || '', vid = /^data:video|\.(mp4|mov|webm)/i.test(src) || /^video\//.test(m.type || '');
    var d = document.createElement('dialog'); d.className = 'sv-dlg cs-view';
    d.innerHTML = (vid ? '<video controls src="' + esc(src) + '"></video>' : '<img alt="" src="' + esc(src) + '">') +
      '<form method="dialog" class="sv-dlg-btns"><button class="nx-btn">ปิด</button></form>';
    document.body.appendChild(d); d.addEventListener('close', function () { d.remove(); }); d.showModal();
  }

  $('delDlg').addEventListener('close', async function () {
    if (this.returnValue !== 'ok') return;
    var reason = $('delReason').value.trim(); if (!reason) return;
    var res = await api.sb.rpc('app_soft_delete', { p_table: 'service_cases', p_id: id, p_reason: reason });
    if (res.error) { showErr('ลบไม่สำเร็จ: ' + res.error.message); return; }
    location.href = 'index.html';
  });
})();
