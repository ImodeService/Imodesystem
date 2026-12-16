/* I-MODE System (ระบบใหม่) · บอร์ด PM (2026-12-14)
   คอลัมน์ตามขั้น ลากการ์ดย้ายขั้นได้เหมือนบอร์ด Service · การ์ดมีตัวนับวัน (เขียว >10 วัน ส้ม ≤10 วัน แดง เลยกำหนด)
   ย้ายขั้นผ่าน rpc pm_move_stage · บันทึกการแจ้งลูกค้าผ่าน pm_log_contact (ดู supabase/09-pm.sql) */
(async function () {
  'use strict';
  var REMIND = 10;
  var STAGES = [
    { id: 'due', name: 'ถึงรอบ PM' }, { id: 'informed', name: 'แจ้งลูกค้าแล้ว' }, { id: 'booked', name: 'นัดแล้ว' },
    { id: 'visiting', name: 'ตรวจหน้างาน' }, { id: 'report', name: 'ออกรายงาน' }, { id: 'done', name: 'ปิดงาน' }, { id: 'cancelled', name: 'ยกเลิกรอบนี้' }
  ];
  var FLOW = ['due', 'informed', 'booked', 'visiting', 'report', 'done'];
  var NEXT = { due: 'แจ้งลูกค้าแล้ว', informed: 'นัดแล้ว', booked: 'เริ่มตรวจหน้างาน', visiting: 'ตรวจเสร็จ ออกรายงาน', report: 'ปิดงาน' };
  var esc = window.NextShell.esc, $ = function (id) { return document.getElementById(id); };
  var rows = [], mach = {}, cust = {}, api, q = '', showDone = false, flt = '', dragId = null, edit = false;
  /* 2026-12-16: เคส PM · ?round=<id> / ?w=<ใบประกัน> = ดูเฉพาะรอบ/ใบประกันนั้น (ลิงก์จากหน้าเคส/หน้าประกัน) · caseT = เลขเคสที่ผูกกับรอบ */
  var P = new URLSearchParams(location.search), fR = P.get('round') || '', fW = P.get('w') || '', caseT = {};
  function caseLink(r) {
    if (r.case_id && caseT[r.case_id]) return '<a href="../service/case.html?id=' + encodeURIComponent(r.case_id) + '">🔧 ' + esc(caseT[r.case_id]) + ' ›</a>';
    if (edit && isOpen(r) && api.can('service.edit')) return '<a href="../service/new.html?type=pm&machine=' + encodeURIComponent(r.machine_id || '') + '&round=' + encodeURIComponent(r.id) + '">เปิดเคส PM</a>';
    return '';
  }

  function showErr(m) { $('err').innerHTML = m ? '<div class="nx-err" role="alert">' + esc(m) + '</div>' : ''; }
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function daysTo(v) { var d = new Date(String(v).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? null : Math.ceil((d - today()) / 864e5); }
  function day(v) { if (!v) return '-'; var d = new Date(String(v).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? '-' : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }); }
  function isOpen(r) { return r.stage !== 'done' && r.stage !== 'cancelled'; }
  function cd(r) {
    if (!isOpen(r)) return '';
    var d = daysTo(r.due_date); if (d === null) return '';
    if (d < 0) return '<span class="cd r">เลยมา ' + (-d) + ' วัน</span>';
    var inform = r.stage === 'due' || r.stage === 'informed';
    return '<span class="cd ' + (d <= REMIND && inform ? 'o' : (d <= REMIND ? 'n' : 'g')) + '">' + (d === 0 ? 'วันนี้' : 'เหลือ ' + d + ' วัน') + '</span>';
  }
  function mName(r) { var m = mach[r.machine_id]; return m ? (m.nameTh || m.name || m.model || '-') + (m.model && (m.nameTh || m.name) ? ' ' + m.model : '') : '-'; }
  function cName(r) { var c = cust[r.customer_id]; return c ? c.name + (c.branch ? ' · ' + c.branch : '') : '-'; }
  function visible() {
    var s = q.trim().toLowerCase();
    return rows.filter(function (r) {
      if (fR && r.id !== fR) return false;
      if (fW && String(r.warranty_id) !== fW) return false;
      if (!showDone && !fR && !fW && !isOpen(r)) return false;
      var d = daysTo(r.due_date);
      if (flt === 'late' && !(isOpen(r) && d < 0)) return false;
      if (flt === 'soon' && !(isOpen(r) && d >= 0 && d <= REMIND)) return false;
      if (s && [cName(r), mName(r), (mach[r.machine_id] || {}).serial, (mach[r.machine_id] || {}).imodeSn].join(' ').toLowerCase().indexOf(s) < 0) return false;
      return true;
    });
  }
  function sub(r) {
    var t = 'รอบที่ ' + r.round_no + '/' + r.rounds_total + ' · กำหนด ' + day(r.due_date);
    if (r.appt_at && (r.stage === 'booked' || r.stage === 'visiting')) t += ' · นัด ' + day(r.appt_at);
    if (r.stage === 'cancelled' && r.cancel_reason) t += ' · ' + r.cancel_reason;
    return t;
  }
  function cardHtml(r) {
    var opts = STAGES.map(function (s) { return '<option value="' + s.id + '"' + (s.id === r.stage ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('');
    return '<article class="sv-card pm-card" draggable="' + edit + '" data-id="' + r.id + '"><div class="t"><span>' + esc(cName(r)) + '</span>' + cd(r) + '</div>' +
      '<div class="c">' + esc(mName(r)) + '</div><div class="sub">' + esc(sub(r)) + '</div>' +
      (edit && isOpen(r) || caseLink(r) ? '<div class="acts">' + (edit && isOpen(r) ? '<button type="button" data-contact="' + r.id + '">แจ้งลูกค้า</button>' : '') + caseLink(r) + '</div>' : '') +
      (edit ? '<div class="f"><label class="vh" for="mv-' + r.id + '">ย้ายไปขั้น</label><select id="mv-' + r.id + '" data-move="' + r.id + '">' + opts + '</select></div>' : '') + '</article>';
  }
  function render() {
    var list = visible();
    $('board').innerHTML = STAGES.filter(function (s) { return showDone || fR || fW || (s.id !== 'done' && s.id !== 'cancelled'); }).map(function (s) {
      var it = list.filter(function (r) { return r.stage === s.id; }).sort(function (a, b) { return String(a.due_date).localeCompare(String(b.due_date)); });
      return '<section class="sv-col" data-stage="' + s.id + '"><div class="sv-col-h">' + esc(s.name) + '<span class="n">' + it.length + '</span></div><div class="sv-col-b">' + it.map(cardHtml).join('') + '</div></section>';
    }).join('');
    var m = list.filter(isOpen).sort(function (a, b) { return String(a.due_date).localeCompare(String(b.due_date)); });
    $('days').innerHTML = m.length ? m.map(function (r) {
      var st = STAGES.filter(function (s) { return s.id === r.stage; })[0].name;
      return '<article class="sv-mcard pm-card" data-id="' + r.id + '"><div class="t sv-card" style="border:none;padding:0;background:none;cursor:default"><span>' + esc(cName(r)) + '</span>' + cd(r) + '</div>' +
        '<div class="c" style="font-weight:600">' + esc(mName(r)) + '</div><div class="sub">' + esc(st + ' · ' + sub(r)) + '</div>' +
        (edit ? '<div class="btns"><button class="nx-btn" data-contact="' + r.id + '">แจ้งลูกค้า</button>' + (NEXT[r.stage] ? '<button class="nx-btn primary" data-next="' + r.id + '">' + esc(NEXT[r.stage]) + '</button>' : '') + '</div>' : '') +
        (caseLink(r) ? '<div class="acts">' + caseLink(r) + '</div>' : '') + '</article>';
    }).join('') : '<div class="nx-empty">ไม่มีรอบ PM</div>';
    var all = rows.filter(isOpen), late = all.filter(function (r) { return daysTo(r.due_date) < 0; }).length, soon = all.filter(function (r) { var d = daysTo(r.due_date); return d >= 0 && d <= REMIND; }).length;
    $('chips').innerHTML = [['', 'ทั้งหมด ' + all.length], ['late', 'เลยกำหนด ' + late], ['soon', 'ภายใน ' + REMIND + ' วัน ' + soon]].map(function (k) { return '<button type="button" data-f="' + k[0] + '" aria-pressed="' + (flt === k[0]) + '">' + k[1] + '</button>'; }).join('') +
      (fR || fW ? '<button type="button" data-fclear aria-pressed="true">' + (fR ? 'เฉพาะรอบนี้' : 'เฉพาะใบประกันนี้') + ' ✕</button>' : '');
  }
  function find(id) { return rows.filter(function (r) { return r.id === id; })[0]; }
  async function move(id, stage, note) {
    var r = find(id); if (!r || r.stage === stage) return;
    if (stage === 'cancelled' && !note) { askCancel(r); render(); return; }
    var old = r.stage; r.stage = stage; render();
    var res = await api.sb.rpc('pm_move_stage', { p_round: id, p_stage: stage, p_note: note || '' });
    if (res.error) { r.stage = old; render(); showErr('ย้ายไม่สำเร็จ: ' + res.error.message); } else if (stage === 'cancelled') { r.cancel_reason = note; render(); }
  }
  var xId = null;
  function askCancel(r) { xId = r.id; $('xWhat').textContent = cName(r) + ' · ' + mName(r) + ' · รอบที่ ' + r.round_no; $('xReason').value = ''; $('xDlg').showModal(); }
  $('xDlg').addEventListener('close', function () { var d = $('xDlg'); if (d.returnValue === 'ok' && xId && $('xReason').value.trim()) move(xId, 'cancelled', $('xReason').value.trim()); xId = null; });

  var cId = null;
  async function openContact(id) {
    var r = find(id); cId = id; $('cErr').hidden = true;
    $('cWhat').textContent = cName(r) + ' · ' + mName(r) + ' · รอบที่ ' + r.round_no + ' · กำหนด ' + day(r.due_date);
    $('cNote').value = ''; $('cDate').value = ''; $('cHist').innerHTML = '<div>กำลังโหลดประวัติ...</div>';
    $('cDlg').showModal();
    var h = await api.sb.from('pm_contacts').select('at,by_role,by_name,channel,result,new_date,note').eq('round_id', id).order('at', { ascending: true });
    var RES = { accept: 'ตอบรับ', postpone: 'ขอเลื่อน', unreachable: 'ติดต่อไม่ได้' };
    $('cHist').innerHTML = (h.data || []).length ? h.data.map(function (x) {
      return '<div>' + esc(new Date(x.at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + ' · ' + (x.by_role === 'sale' ? 'เซล' : 'แอดมิน') + ' ' + esc(x.by_name || '') + ' · ' + esc(x.channel) + ' · <b>' + RES[x.result] + '</b>' + (x.new_date ? ' ' + esc(day(x.new_date)) : '') + (x.note ? ' · ' + esc(x.note) : '') + '</div>';
    }).join('') : '<div class="sv-mut">ยังไม่เคยแจ้ง</div>';
  }
  $('cFrm').addEventListener('submit', async function (e) {
    if (e.submitter && e.submitter.value === 'cancel') return;
    e.preventDefault();
    var res = $('cRes').value, dt = $('cDate').value;
    if (res === 'postpone' && !dt) { $('cErr').textContent = 'ขอเลื่อน ต้องใส่วันใหม่'; $('cErr').hidden = false; return; }
    var out = await api.sb.rpc('pm_log_contact', { p_round: cId, p_role: $('cRole').value, p_channel: $('cCh').value, p_result: res, p_new_date: dt || null, p_note: $('cNote').value });
    if (out.error) { $('cErr').textContent = 'บันทึกไม่สำเร็จ: ' + out.error.message; $('cErr').hidden = false; return; }
    $('cDlg').close(); await load();
  });

  async function load() {
    var cols = 'id,warranty_id,machine_id,customer_id,round_no,rounds_total,due_date,stage,appt_at,cancel_reason';
    var r = await api.sb.from('pm_rounds').select(cols + ',case_id').is('deleted_at', null).order('due_date').limit(2000);
    if (r.error) r = await api.sb.from('pm_rounds').select(cols).is('deleted_at', null).order('due_date').limit(2000); // ยังไม่ได้รัน SQL 12
    if (!r.error) {
      var ids = (r.data || []).map(function (x) { return x.case_id; }).filter(Boolean);
      if (ids.length) { var cs = await api.sb.from('service_cases').select('id,ticket').in('id', ids).is('deleted_at', null); (cs.data || []).forEach(function (c) { caseT[c.id] = c.ticket || c.id; }); }
    }
    if (r.error) { showErr('โหลดรอบ PM ไม่ได้: ' + r.error.message + ' (ยังไม่ได้รัน SQL 09-pm.sql ใช่ไหม)'); return; }
    showErr(''); rows = r.data || []; render();
  }
  try { api = await window.NextShell.start({ title: 'บอร์ด PM', moduleId: 'warranty' }); } catch (e) { showErr(e.message); return; }
  edit = api.can('warranty.edit');
  var res = await Promise.all([api.sb.from('machines').select('id,name,nameTh,model,serial,imodeSn').is('deleted_at', null).limit(10000), api.sb.from('customers').select('id,name,branch').is('deleted_at', null).limit(5000)]);
  (res[0].data || []).forEach(function (m) { mach[m.id] = m; }); (res[1].data || []).forEach(function (c) { cust[c.id] = c; });

  $('q').addEventListener('input', function (e) { q = e.target.value; render(); });
  $('showDone').addEventListener('change', function (e) { showDone = e.target.checked; render(); });
  $('chips').addEventListener('click', function (e) {
    if (e.target.closest('[data-fclear]')) { fR = fW = ''; history.replaceState(null, '', location.pathname); render(); return; }
    var b = e.target.closest('[data-f]'); if (b) { flt = b.getAttribute('data-f'); render(); }
  });
  function click(e) {
    var b;
    if ((b = e.target.closest('[data-contact]'))) openContact(b.getAttribute('data-contact'));
    else if ((b = e.target.closest('[data-next]'))) { var r = find(b.getAttribute('data-next')), i = FLOW.indexOf(r.stage); if (i >= 0 && i < FLOW.length - 1) move(r.id, FLOW[i + 1]); }
  }
  $('board').addEventListener('click', click); $('days').addEventListener('click', click);
  $('board').addEventListener('change', function (e) { var s = e.target.closest('[data-move]'); if (s) move(s.getAttribute('data-move'), s.value); });
  var bd = $('board');
  bd.addEventListener('dragstart', function (e) { var c = e.target.closest('.sv-card'); if (!c) return; dragId = c.getAttribute('data-id'); c.setAttribute('aria-grabbed', 'true'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragId); } catch (x) {} });
  bd.addEventListener('dragend', function (e) { var c = e.target.closest('.sv-card'); if (c) c.removeAttribute('aria-grabbed'); bd.querySelectorAll('.drop').forEach(function (x) { x.classList.remove('drop'); }); });
  bd.addEventListener('dragover', function (e) { var c = e.target.closest('.sv-col'); if (!c || !dragId) return; e.preventDefault(); bd.querySelectorAll('.drop').forEach(function (x) { if (x !== c) x.classList.remove('drop'); }); c.classList.add('drop'); });
  bd.addEventListener('drop', function (e) { var c = e.target.closest('.sv-col'); if (!c || !dragId) return; e.preventDefault(); var id = dragId; dragId = null; move(id, c.getAttribute('data-stage')); });
  await load();
})();
