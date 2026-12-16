/* I-MODE System (ระบบใหม่) · เปิดเคสใหม่ (new.html)
   ประเภท → ลูกค้า (เดิม/ใหม่) → เครื่องของลูกค้านั้น → อาการ + รูป → นัดหมาย + ช่าง
   บันทึกผ่าน rpc case_create (ฐานข้อมูลออกเลขเคส สร้างลูกค้าใหม่ และเช็คสิทธิ์ service.edit) */
(async function () {
  'use strict';
  var C = window.SvCommon, esc = window.NextShell.esc;
  var $ = function (id) { return document.getElementById(id); };
  var errEl = $('err');
  /* 2026-12-15: วัน/เวลานัดใช้ตัวเลือกเดียวกับป๊อปอัปนัดหมายหน้ารายละเอียดเคส (th-pickers.js) */
  function apQuickPaint() {
    Array.prototype.forEach.call($('apQuick').querySelectorAll('[data-q]'), function (b) {
      var d = new Date(); d.setDate(d.getDate() + +b.getAttribute('data-q'));
      b.classList.toggle('on', C.ymd(d) === $('apDay').value);
    });
  }
  var apDP = window.ThPickers.date($('apDayTxt'), $('apDay'), function () { apQuickPaint(); checkTechLoad(); });
  var apTP = window.ThPickers.time($('apTimeTxt'), $('apTime'));
  apTP.set('09:00');
  $('apQuick').addEventListener('click', function (e) {
    var b = e.target.closest('[data-q]'); if (!b) return;
    var d = new Date(); d.setDate(d.getDate() + +b.getAttribute('data-q')); apDP.set(C.ymd(d));
  });
  var api, customers = [], machines = [], techs = [];
  var st = { type: C.TYPES[0].id, prio: 'ปกติ', cust: null, newName: '', q: '', mach: '', photos: [], techs: [], round: '' };
  /* 2026-12-16: เคส PM · เลือกเครื่องแล้วดึงใบประกัน + รอบ PM ของเครื่องนั้น (pmCache[เครื่อง])
     ถ้ายังไม่ได้รัน SQL 09-pm.sql ไม่มีรอบ PM ให้เลือก · ถ้ายังไม่ได้รัน 12-pm-case-link.sql เห็นรอบแต่ผูกเคสไม่ได้ */
  var pmCache = {}, pmAuto = '', wantRound = '';

  function showErr(m) { errEl.innerHTML = m ? '<div class="nx-err" role="alert">' + esc(m) + '</div>' : ''; if (m) errEl.scrollIntoView({ block: 'center' }); }

  /* 2026-12-15: งานติดตั้งเครื่อง ไม่มี "อาการ" = เรียกว่า "รายละเอียดเพิ่มเติม" (บันทึกลงช่อง issue เดิม) */
  function isInstall() { return st.type === 'ติดตั้งเครื่อง'; }
  function isPm() { return st.type === 'PM'; }
  function issueWord() { return isPm() ? 'รายละเอียดงาน PM' : isInstall() ? 'รายละเอียดเพิ่มเติม' : 'อาการที่ลูกค้าแจ้ง'; }
  function renderChips() {
    $('issueH').textContent = '4. ' + (isPm() ? 'รายละเอียดงาน PM' : isInstall() ? 'รายละเอียดเพิ่มเติม' : 'อาการ');
    $('issueL').textContent = issueWord() + ' (ต้องใส่)';
    $('types').innerHTML = C.TYPES.map(function (t) { return '<button type="button" data-type="' + esc(t.id) + '" aria-pressed="' + (st.type === t.id) + '">' + esc(t.long) + '</button>'; }).join('');
    var lab = '<span class="mut" style="font-size:14px">ความเร่งด่วน</span>';
    $('prios').innerHTML = lab + C.PRIORITIES.map(function (p) { return '<button type="button" class="' + (p !== 'ปกติ' ? 'urg' : '') + '" data-prio="' + esc(p) + '" aria-pressed="' + (st.prio === p) + '">' + esc(p) + '</button>'; }).join('');
  }

  function renderCust() {
    var box = $('custBox');
    if (st.cust || st.newName) {
      box.innerHTML = '<div class="nc-sel"><span><b>' + esc(st.cust ? st.cust.name : st.newName) + '</b>' + (st.cust ? '' : ' <span class="nx-badge ok">ลูกค้าใหม่</span>') + '</span>' +
        '<button type="button" class="nx-btn" data-cust-clear style="height:34px">เปลี่ยน</button></div>';
      return;
    }
    var q = st.q.trim().toLowerCase();
    var hits = q ? customers.filter(function (c) { return [c.name, c.branch, c.contact, c.phone].join(' ').toLowerCase().indexOf(q) >= 0; }).slice(0, 8) : [];
    box.innerHTML = '<label class="nc-f" style="margin-top:0">ค้นหาลูกค้าเดิม หรือพิมพ์ชื่อลูกค้าใหม่<input id="custQ" autocomplete="off" value="' + esc(st.q) + '" placeholder="ชื่อบริษัท ผู้ติดต่อ เบอร์โทร"></label>' +
      (q ? '<div class="nc-list" role="listbox" aria-label="ผลค้นหาลูกค้า">' + hits.map(function (c) {
        return '<button type="button" role="option" data-cust="' + esc(c.id) + '"><b>' + esc(c.name || '-') + '</b>' + (c.branch ? ' ' + esc(c.branch) : '') +
          '<span class="mut"> · ' + esc([c.contact, c.mcount ? 'มีเครื่อง ' + c.mcount + ' เครื่อง' : ''].filter(Boolean).join(' · ')) + '</span></button>';
      }).join('') + '<button type="button" class="add" data-cust-new>+ ลูกค้าใหม่ "' + esc(st.q.trim()) + '"</button></div>' : '');
  }

  function renderMach() {
    var box = $('machBox');
    if (!st.cust && !st.newName) { box.innerHTML = '<div class="mut" style="font-size:14px">เลือกลูกค้าก่อน</div>'; return; }
    var list = st.cust ? machines.filter(function (m) { return m.customerId === st.cust.id; }) : [];
    box.innerHTML = list.map(function (m) {
      return '<label><input type="radio" name="mach" value="' + esc(m.id) + '"' + (st.mach === m.id ? ' checked' : '') + '> <span>' + esc(m.nameTh || m.name || '-') +
        (m.model ? ' · ' + esc(m.model) : '') + (m.imodeSn ? ' · <span class="mono">' + esc(m.imodeSn) + '</span>' : '') + '</span></label>';
    }).join('') +
      '<label><input type="radio" name="mach" value="__free"' + (st.mach === '__free' || !list.length ? ' checked' : '') + '> <span>เครื่องที่ยังไม่มีในระบบ</span></label>' +
      '<div id="freeMach" class="nc-two"' + (st.mach === '__free' || !list.length ? '' : ' hidden') + '>' +
        '<label class="nc-f">ชื่อเครื่อง / รุ่น<input id="fm_machine" autocomplete="off"></label><label class="nc-f">S/N (ถ้ามี)<input id="fm_serial" autocomplete="off"></label></div>' +
      '<div id="pmBox"></div>';
    if (!list.length) st.mach = '__free';
    paintPm();
  }

  /* ---------- 2026-12-16: กล่องประกัน + รอบ PM (เฉพาะประเภท PM) ---------- */
  var PM_DONE = { done: 1, cancelled: 1 };
  async function loadPm(mid) {
    var x = { w: [], kind: {}, rounds: null, link: true };
    var r = await Promise.all([
      api.sb.from('machine_warranties').select('id,warranty_no,start_date,end_date,months').eq('machine_id', mid).order('end_date', { ascending: false }).limit(20),
      api.sb.from('machine_warranties').select('id,pm_kind,pm_per_year').eq('machine_id', mid).limit(20),
      api.sb.from('pm_rounds').select('id,warranty_id,round_no,rounds_total,due_date,stage,case_id').eq('machine_id', mid).is('deleted_at', null).order('due_date').limit(200)
    ]);
    x.w = r[0].error ? [] : (r[0].data || []);
    if (!r[1].error) (r[1].data || []).forEach(function (k) { x.kind[String(k.id)] = k; });
    if (!r[2].error) x.rounds = r[2].data || [];
    else {
      /* ยังไม่ได้รัน 12-pm-case-link.sql (ไม่มีช่อง case_id) → อ่านรอบได้ แต่ผูกเคสไม่ได้ */
      var r2 = await api.sb.from('pm_rounds').select('id,warranty_id,round_no,rounds_total,due_date,stage').eq('machine_id', mid).is('deleted_at', null).order('due_date').limit(200);
      if (!r2.error) { x.rounds = r2.data || []; x.link = false; }
    }
    return x;
  }
  function pmDay(v) { if (!v) return '-'; var d = new Date(String(v).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? '-' : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }); }
  function pmLate(v) { var d = new Date(String(v).slice(0, 10) + 'T00:00:00'), t = new Date(); t.setHours(0, 0, 0, 0); var n = Math.round((d - t) / 864e5); return n < 0 ? ' · <b class="nc-late">เลยมา ' + (-n) + ' วัน</b>' : n === 0 ? ' · <b class="nc-late">วันนี้</b>' : ''; }
  function pmRoundsOf(x) { return x.rounds || []; }
  function pmText(x) {
    var rd = pmRoundsOf(x).filter(function (r) { return r.id === st.round; })[0];
    var w = rd ? x.w.filter(function (y) { return String(y.id) === String(rd.warranty_id); })[0] : x.w[0];
    return 'PM' + (rd ? ' รอบที่ ' + rd.round_no + '/' + rd.rounds_total : '') + (w && w.warranty_no ? ' ตามใบประกัน ' + w.warranty_no : '');
  }
  function fillIssue(x) {
    var el = $('issue'), cur = el.value.trim();
    if (cur && cur !== pmAuto) return;
    pmAuto = pmText(x); el.value = pmAuto;
  }
  async function paintPm() {
    var box = $('pmBox'); if (!box) return;
    if (!isPm() || !st.mach || st.mach === '__free') { box.innerHTML = ''; if (!isPm()) st.round = ''; return; }
    var mid = st.mach;
    if (!pmCache[mid]) { box.innerHTML = '<div class="nc-pm mut">กำลังโหลดประกัน / รอบ PM…</div>'; pmCache[mid] = await loadPm(mid); if (st.mach !== mid) return; }
    var x = pmCache[mid], w = x.w[0], all = pmRoundsOf(x);
    if (!w) {
      st.round = '';
      box.innerHTML = '<div class="nc-pm"><b>🛡 เครื่องนี้ยังไม่มีใบประกัน</b><div class="mut">เปิดเคส PM ได้ตามปกติ (ไม่ผูกรอบ)' +
        (api.can('warranty.edit') ? ' · <a href="../warranty/index.html?machine=' + encodeURIComponent(mid) + '">ออกใบประกัน ›</a>' : '') + '</div></div>';
      fillIssue(x); return;
    }
    var k = x.kind[String(w.id)] || {}, wr = all.filter(function (r) { return String(r.warranty_id) === String(w.id); });
    var done = wr.filter(function (r) { return r.stage === 'done'; }).length, total = wr.length ? wr[0].rounds_total : 0;
    var kindTxt = k.pm_kind === 'on_call' ? 'PM เรียกรายครั้ง' : (k.pm_per_year ? 'รอบประจำปี ปีละ ' + k.pm_per_year + ' รอบ' : '');
    /* รอบที่เลือกได้ = ยังไม่ปิด/ยกเลิก และยังไม่มีเคส (รอบที่มีเคสแล้วแสดงเป็นเลือกไม่ได้) */
    var open = all.filter(function (r) { return !PM_DONE[r.stage]; });
    var free = open.filter(function (r) { return !r.case_id; });
    if (!x.link || x.rounds === null) st.round = '';
    else if (wantRound && free.some(function (r) { return r.id === wantRound; })) { st.round = wantRound; wantRound = ''; }
    else if (st.round !== 'none' && !free.some(function (r) { return r.id === st.round; })) st.round = free[0] ? free[0].id : 'none';
    var h = '<div class="nc-pm"><div class="h"><b>🛡 ประกัน ' + esc(w.warranty_no || '-') + (kindTxt ? ' · ' + esc(kindTxt) : '') + '</b>' +
      '<a href="../warranty/index.html?id=' + encodeURIComponent(w.id) + '" target="_blank" rel="noopener">ดูใบประกัน ›</a></div>' +
      '<div class="mut">' + pmDay(w.start_date) + ' – ' + pmDay(w.end_date) + (total ? ' · ทำแล้ว ' + done + ' จาก ' + total + ' รอบ · เหลือ ' + (total - done) + ' รอบ' : '') + '</div>';
    if (x.rounds === null) h += '<div class="mut nc-pm-n">ยังดูรอบ PM ไม่ได้ (ต้องรัน SQL 09-pm.sql ก่อน)</div>';
    else if (!open.length) h += '<div class="mut nc-pm-n">ไม่มีรอบ PM ที่ค้างอยู่ · เปิดเคสแบบไม่ผูกรอบ</div>';
    else {
      h += '<div class="nc-pm-q">เคสนี้คือรอบไหน</div><div class="nc-pm-r" role="radiogroup" aria-label="รอบ PM">' + open.slice(0, 6).map(function (r) {
        var dis = !x.link || !!r.case_id;
        return '<label class="' + (st.round === r.id ? 'on' : '') + (dis ? ' dis' : '') + '"><input type="radio" name="pmRound" value="' + esc(r.id) + '"' + (st.round === r.id ? ' checked' : '') + (dis ? ' disabled' : '') + '> ' +
          'รอบ ' + r.round_no + '/' + r.rounds_total + ' · ' + pmDay(r.due_date) + pmLate(r.due_date) + (r.case_id ? ' · มีเคสแล้ว' : '') + '</label>';
      }).join('') + (x.link ? '<label class="' + (st.round === 'none' ? 'on' : '') + '"><input type="radio" name="pmRound" value="none"' + (st.round === 'none' ? ' checked' : '') + '> ไม่ผูกรอบ</label>' : '') + '</div>' +
        (x.link ? '' : '<div class="mut nc-pm-n">ผูกเคสกับรอบได้หลังรัน SQL 12-pm-case-link.sql</div>');
    }
    box.innerHTML = h + '</div>';
    fillIssue(x);
  }

  function renderThumbs() {
    $('thumbs').innerHTML = st.photos.map(function (p, i) {
      return '<div><img src="' + esc(p.data) + '" alt=""><button type="button" class="x" data-rm="' + i + '" aria-label="เอารูปที่ ' + (i + 1) + ' ออก">✕</button></div>';
    }).join('') + '<label class="add" title="เพิ่มรูป"><span aria-hidden="true">+</span><input type="file" id="files" accept="image/*" multiple class="vh"><span class="vh">เพิ่มรูป</span></label>';
  }

  function renderTechs() {
    $('techs').innerHTML = techs.length ? techs.map(function (t) {
      return '<label><input type="checkbox" class="vh" value="' + esc(t.id) + '"' + (st.techs.indexOf(t.id) >= 0 ? ' checked' : '') + '>' + esc(t.name || t.id) + '</label>';
    }).join('') : '<span class="mut" style="font-size:14px">ไม่พบรายชื่อช่าง</span>';
  }

  async function checkTechLoad() {
    var day = $('apDay').value || '', w = $('techWarn');
    if (!day || !st.techs.length) { w.innerHTML = ''; return; }
    var r = await api.sb.from('service_cases').select('assignee').like('appointment', day + '%').is('deleted_at', null);
    if (r.error) { w.innerHTML = ''; return; }
    w.innerHTML = st.techs.map(function (tid) {
      var n = (r.data || []).filter(function (c) { return String(c.assignee || '').split(',').map(function (x) { return x.trim(); }).indexOf(tid) >= 0; }).length;
      return n ? '<div class="nc-warn">' + esc(C.techNames(tid, techs)) + ' มีงานวันนั้นแล้ว ' + n + ' งาน</div>' : '';
    }).join('');
  }

  /* ย่อรูปให้ด้านยาวไม่เกิน 1280px (JPEG) ก่อนเก็บ */
  function shrink(file) {
    return new Promise(function (ok, bad) {
      var fr = new FileReader();
      fr.onerror = bad;
      fr.onload = function () {
        var img = new Image();
        img.onerror = bad;
        img.onload = function () {
          var k = Math.min(1, 1280 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
          cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          ok(cv.toDataURL('image/jpeg', 0.8));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function pickCust(c) {
    st.cust = c; st.newName = ''; st.mach = '';
    $('contact').value = c.contact || ''; $('phone').value = c.phone || '';
    $('location').value = c.location || c.address || ''; $('map_url').value = c.map_url || '';
    renderCust(); renderMach();
  }

  try {
    api = await window.NextShell.start({ title: 'Service', moduleId: 'service' });
    if (!api.can('service.edit')) throw new Error('บัญชีนี้ไม่มีสิทธิ์เปิดเคส');
  } catch (e) { $('f').hidden = true; errEl = document.querySelector('main'); errEl.insertAdjacentHTML('beforeend', '<div class="nx-err" role="alert">' + esc(e.message) + '</div>'); return; }

  renderChips(); renderCust(); renderMach(); renderThumbs(); renderTechs();
  $('channel').innerHTML = C.CHANNELS.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('');

  var res = await Promise.all([
    api.sb.from('customers').select('id,name,branch,contact,phone,location,address,map_url').is('deleted_at', null).order('name').limit(2000),
    api.sb.from('machines').select('id,customerId,name,nameTh,model,serial,imodeSn').is('deleted_at', null).limit(5000),
    C.loadTechs(api.sb)
  ]);
  if (res[0].error) showErr('โหลดรายชื่อลูกค้าไม่ได้: ' + res[0].error.message);
  customers = res[0].data || []; machines = res[1].data || []; techs = res[2];
  var count = {}; machines.forEach(function (m) { count[m.customerId] = (count[m.customerId] || 0) + 1; });
  customers.forEach(function (c) { c.mcount = count[c.id] || 0; });
  renderTechs();
  /* 2026-11-24: ?customer=<id> จากหน้าลูกค้า → เลือกลูกค้าให้เลย */
  try {
    var sp = new URLSearchParams(location.search), pc = sp.get('customer'), pm = sp.get('machine');
    /* 2026-12-16: ?type=pm&round=<id> จากบอร์ด PM / หน้าประกัน → ประเภท PM + รอบนั้น */
    if (String(sp.get('type') || '').toLowerCase() === 'pm') { st.type = 'PM'; wantRound = sp.get('round') || ''; renderChips(); }
    /* 2026-11-25: ?machine=<id> จากหน้าเครื่องจักร → เลือกลูกค้า + เครื่องให้เลย */
    var mh = pm && machines.filter(function (m) { return m.id === pm; })[0];
    if (mh && !pc) pc = mh.customerId;
    var hit = pc && customers.filter(function (c) { return c.id === pc; })[0];
    if (hit) { pickCust(hit); if (mh && mh.customerId === hit.id) { st.mach = mh.id; renderMach(); } }
  } catch (e) {}

  var f = $('f');
  f.addEventListener('click', function (e) {
    var b;
    if ((b = e.target.closest('[data-type]'))) { st.type = b.getAttribute('data-type'); renderChips(); paintPm(); }
    else if ((b = e.target.closest('[data-prio]'))) { st.prio = b.getAttribute('data-prio'); renderChips(); }
    else if ((b = e.target.closest('[data-cust]'))) pickCust(customers.filter(function (c) { return c.id === b.getAttribute('data-cust'); })[0]);
    else if (e.target.closest('[data-cust-new]')) { st.newName = st.q.trim(); st.cust = null; st.mach = '__free'; renderCust(); renderMach(); $('contact').focus(); }
    else if (e.target.closest('[data-cust-clear]')) { st.cust = null; st.newName = ''; st.mach = ''; renderCust(); renderMach(); var q = $('custQ'); if (q) q.focus(); }
    else if ((b = e.target.closest('[data-rm]'))) { st.photos.splice(+b.getAttribute('data-rm'), 1); renderThumbs(); }
  });
  f.addEventListener('input', function (e) {
    if (e.target.id === 'custQ') { st.q = e.target.value; var pos = e.target.selectionStart; renderCust(); var q = $('custQ'); q.focus(); q.setSelectionRange(pos, pos); }
  });
  f.addEventListener('change', async function (e) {
    var t = e.target;
    if (t.name === 'mach') { st.mach = t.value; var fm = $('freeMach'); if (fm) fm.hidden = st.mach !== '__free'; paintPm(); }
    else if (t.name === 'pmRound') { st.round = t.value; paintPm(); }
    else if (t.closest('#techs')) { st.techs = Array.prototype.map.call($('techs').querySelectorAll('input:checked'), function (x) { return x.value; }); checkTechLoad(); }
    else if (t.id === 'files') {
      var files = Array.prototype.slice.call(t.files || []).filter(function (x) { return /^image\//.test(x.type); });
      for (var i = 0; i < files.length && st.photos.length < 20; i++) {
        try { st.photos.push({ name: files[i].name, type: 'image/jpeg', data: await shrink(files[i]) }); } catch (x) { showErr('อ่านรูป ' + files[i].name + ' ไม่ได้'); }
      }
      renderThumbs();
    }
  });

  f.addEventListener('submit', async function (e) {
    e.preventDefault(); showErr('');
    var name = st.cust ? st.cust.name : st.newName;
    if (!name) { showErr('เลือกลูกค้า หรือเพิ่มลูกค้าใหม่ก่อน'); return; }
    var issue = $('issue').value.trim(); if (!issue) { showErr('ใส่' + issueWord() + 'ก่อน'); $('issue').focus(); return; }
    var m = st.mach && st.mach !== '__free' ? machines.filter(function (x) { return x.id === st.mach; })[0] : null;
    var now = new Date().toISOString(), by = (api.user && (api.user.name || api.user.username)) || '';
    var p = {
      customer_id: st.cust ? st.cust.id : '', customer: name,
      contact: $('contact').value.trim(), phone: $('phone').value.trim(), location: $('location').value.trim(), map_url: $('map_url').value.trim(),
      machine_id: m ? m.id : '', machine: m ? (m.nameTh || m.name || '') : (($('fm_machine') || {}).value || '').trim(),
      model: m ? (m.model || '') : '', serial: m ? (m.serial || '') : (($('fm_serial') || {}).value || '').trim(),
      service_type: st.type, priority: st.prio, channel: $('channel').value, issue: issue, note: $('note').value.trim(),
      assignee: st.techs.join(','), appointment: $('apDay').value ? $('apDay').value + 'T' + ($('apTime').value || '09:00') : '',
      media: st.photos.map(function (x) { return { at: now, by: by, name: x.name, type: x.type, data: x.data }; })
    };
    var btn = $('save'); btn.disabled = true; btn.textContent = 'กำลังบันทึก…';
    var r = await api.sb.rpc('case_create', { p: p });
    if (r.error) { btn.disabled = false; btn.textContent = 'บันทึกเคส'; showErr('บันทึกไม่สำเร็จ: ' + r.error.message); return; }
    var row = Array.isArray(r.data) ? r.data[0] : r.data;
    /* 2026-12-16: เคส PM → ผูกกับรอบ PM ที่เลือก (ไม่สำเร็จก็ยังเปิดเคสได้ แจ้งให้รู้) */
    if (row && isPm() && st.round && st.round !== 'none') {
      var lk = await api.sb.rpc('pm_link_case', { p_round: st.round, p_case: row.id });
      if (lk.error) alert('เปิดเคสแล้ว แต่ผูกกับรอบ PM ไม่สำเร็จ: ' + lk.error.message);
    }
    /* 2026-12-15 (เจ้าของสั่ง): เปิดเคสพร้อมช่างอย่างน้อย 1 คน + วันนัด = ขยับไปขั้นถัดไปเลย (ไม่สำเร็จก็ยังเปิดเคสได้ตามปกติ) */
    if (row && st.techs.length && p.appointment && api.can('service.edit') && (row.stage || 'received') === 'received') {
      try { await api.sb.rpc('case_move_stage', { p_case: row.id, p_stage: 'inspect', p_note: 'นัดหมายช่างแล้ว (อัตโนมัติ)' }); } catch (e) {}
    }
    location.href = 'case.html?id=' + encodeURIComponent(row.id);
  });
})();
