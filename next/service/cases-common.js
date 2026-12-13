/* I-MODE System (ระบบใหม่) · ค่าที่หน้าเคส Service ใช้ร่วมกัน (บอร์ด, รายละเอียดเคส, เปิดเคสใหม่) */
(function () {
  'use strict';
  var STAGES = [
    { id: 'received',  name: 'รับเรื่อง' },
    { id: 'inspect',   name: 'ตรวจเช็ค' },
    { id: 'quote',     name: 'ใบเสนอราคา' },
    { id: 'hold',      name: 'Hold รอลูกค้าตัดสินใจ' },
    { id: 'transport', name: 'ขนส่ง / รับเครื่อง' },
    { id: 'repair',    name: 'กำลังซ่อม' },
    { id: 'return',    name: 'ส่งคืน' },
    { id: 'closed',    name: 'ปิดเคส' }
  ];
  var FLOW = ['received', 'inspect', 'quote', 'transport', 'repair', 'return', 'closed']; // ขั้นปกติ (ไม่รวม hold)
  var NEXT_LABEL = { received: 'ส่งไปตรวจเช็ค', inspect: 'ส่งไปทำใบเสนอราคา', quote: 'ลูกค้ายืนยัน ไปขนส่ง', transport: 'รับเครื่องแล้ว เริ่มซ่อม', repair: 'ซ่อมเสร็จ ส่งคืน', return: 'ปิดเคส' };
  /* เคสที่ยังไม่มี stage (มาจากระบบเดิม) เดาจากสถานะเดิม */
  var FROM_OLD = { 'เคสใหม่': 'received', 'นัดหมายแล้ว': 'inspect', 'กำลังดำเนินการ': 'repair', 'เสร็จสิ้น': 'return', 'ปิดเคส': 'closed' };
  /* ค่า service_type ต้องตรงกับระบบเดิม */
  var TYPES = [
    { id: 'ลูกค้าส่งเครื่องเข้าบริษัท', name: 'Workshop', long: 'Workshop (ส่งเครื่องเข้าซ่อม)' },
    { id: 'เข้าบริการหน้างาน', name: 'Onsite', long: 'Onsite (ช่างไปหน้างาน)' },
    { id: 'ติดตั้งเครื่อง', name: 'ติดตั้ง', long: 'ติดตั้งเครื่อง' }
  ];
  var PRIORITIES = ['ปกติ', 'สูง', 'ด่วนมาก'];
  var CHANNELS = ['LINE OA', 'โทรศัพท์', 'ฝ่ายขาย', 'อีเมล', 'อื่นๆ'];

  function stageOf(c) { return c.stage || FROM_OLD[c.status] || 'received'; }
  function stageName(id) { var s = STAGES.filter(function (x) { return x.id === id; })[0]; return s ? s.name : id; }
  function typeName(t) { var x = TYPES.filter(function (y) { return y.id === t; })[0]; return x ? x.name : (t || '-'); }
  function holdDays(c) { return c.hold_since ? Math.max(0, Math.floor((Date.now() - new Date(c.hold_since)) / 864e5)) : 0; }
  function nextStage(c) { var i = FLOW.indexOf(stageOf(c)); return i >= 0 && i < FLOW.length - 1 ? FLOW[i + 1] : null; }
  /* 2026-12-14: เคส Workshop ต้องมอบหมายช่างก่อนไปขั้น "ตรวจเช็ค" หรือขั้นหลังจากนั้น (Hold / ย้อนกลับรับเรื่อง ทำได้เสมอ) */
  var NEED_TECH_TYPES = ['ลูกค้าส่งเครื่องเข้าบริษัท'];
  function techBlock(c, to) { return NEED_TECH_TYPES.indexOf(c.service_type) >= 0 && !String(c.assignee || '').replace(/[,\s]/g, '') && FLOW.indexOf(to) >= 1; }
  var TECH_BLOCK_MSG = 'ต้องมอบหมายช่างก่อน จึงจะไปขั้นตรวจเช็คได้ (กด "นัดหมาย / ช่าง" ในหน้าเคส)';
  function unholdStage(c) { return c.stage_before_hold && c.stage_before_hold !== 'hold' ? c.stage_before_hold : 'quote'; }
  /* วันที่แบบไทย เช่น 21 พ.ย. 69 09:00 (รับทั้ง ISO และ 2026-11-21T09:00) */
  function fmtDate(v, withTime) {
    if (!v) return '';
    var d = new Date(v); if (isNaN(d)) return String(v);
    var s = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
    if (withTime !== false && /T\d\d:\d\d/.test(String(v))) s += ' ' + d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
    return s;
  }
  /* รายชื่อช่าง (assignee ในเคสเก็บเป็นรหัสช่างคั่นด้วย ,)
     2026-12-13: เพิ่ม role ให้แต่ละคน (Role ของบัญชีที่ผูกไว้ ถ้าไม่มีใช้ role ในรายชื่อช่าง) และดึงบัญชีสายช่าง
     (Technician / Engineer / R&D / Supervisor) ที่ยังไม่ผูกกับรายชื่อช่างมาด้วย รหัสของบัญชีพวกนี้ = username */
  var FIELD_ROLE = /technician|technical|engineer|r&d|supervisor|ช่าง|วิศวกร/i;
  async function loadTechs(sb) {
    var r = await Promise.all([sb.from('technicians').select('id,name,status,role').order('name'),
      sb.from('profiles').select('username,full_name,role,extra_roles,technician_id,is_active')]);
    if (r[0].error) r[0] = await sb.from('technicians').select('id,name,status').order('name');
    var techs = r[0].error ? [] : (r[0].data || []), profs = r[1].error ? [] : (r[1].data || []), byTech = {}, have = {};
    function allRoles(p) { return [p.role].concat(Array.isArray(p.extra_roles) ? p.extra_roles : []).filter(Boolean); }
    function fieldRole(p) { return allRoles(p).filter(function (x) { return FIELD_ROLE.test(String(x || '')); })[0] || ''; }
    profs.forEach(function (p) { if (p.technician_id && p.is_active !== false) byTech[p.technician_id] = p; });
    techs.forEach(function (t) { have[t.id] = 1; var p = byTech[t.id]; t.role = (p && (fieldRole(p) || p.role)) || t.role || ''; t.roles = p ? allRoles(p) : [t.role]; });
    profs.forEach(function (p) {
      if (p.is_active === false || !p.username || (p.technician_id && have[p.technician_id]) || have[p.username]) return;
      var role = fieldRole(p); if (!role) return;
      have[p.username] = 1; techs.push({ id: p.username, name: p.full_name || p.username, role: role, roles: allRoles(p), account: true });
    });
    return techs.sort(function (a, b) { return String(a.name || a.id).localeCompare(String(b.name || b.id), 'th'); });
  }
  function techNames(ids, techs) {
    if (!ids) return '';
    return String(ids).split(',').map(function (id) {
      id = id.trim(); var t = techs.filter(function (x) { return x.id === id; })[0];
      return t ? t.name : id;
    }).filter(Boolean).join(', ');
  }

  /* 2026-11-22 v2: หมวดงาน (เมนูซ้าย/แถบล่าง/การ์ดหน้าภาพรวม) = กลุ่มของขั้นงาน */
  var CATS = [
    { id: 'new',    name: 'งานใหม่',   stages: ['received', 'inspect'] },
    { id: 'wait',   name: 'รอลูกค้า',  stages: ['quote', 'hold'] },
    { id: 'repair', name: 'กำลังซ่อม', stages: ['transport', 'repair'] },
    { id: 'return', name: 'ส่งคืน',    stages: ['return'] }
  ];
  function ymd(x) { return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }
  /* เลยกำหนด = วันนัดผ่านไปแล้ว และเคสยังไม่ส่งคืน/ปิด */
  function isLate(c) {
    if (!c.appointment) return false;
    var st = stageOf(c); if (st === 'return' || st === 'closed') return false;
    var d = new Date(c.appointment); return !isNaN(d) && ymd(d) < ymd(new Date());
  }
  function lateDays(c) {
    var d = new Date(c.appointment), t = new Date(); d.setHours(0, 0, 0, 0); t.setHours(0, 0, 0, 0);
    return Math.round((t - d) / 864e5);
  }
  function catCounts(cases) {
    var m = {}; CATS.forEach(function (k) { m[k.id] = 0; });
    cases.forEach(function (c) { var st = stageOf(c); CATS.forEach(function (k) { if (k.stages.indexOf(st) >= 0) m[k.id]++; }); });
    return m;
  }
  window.SvCommon = {
    CATS: CATS, ymd: ymd, isLate: isLate, lateDays: lateDays, catCounts: catCounts,
    STAGES: STAGES, FLOW: FLOW, NEXT_LABEL: NEXT_LABEL, FROM_OLD: FROM_OLD, TYPES: TYPES,
    PRIORITIES: PRIORITIES, CHANNELS: CHANNELS,
    stageOf: stageOf, stageName: stageName, typeName: typeName, holdDays: holdDays,
    nextStage: nextStage, techBlock: techBlock, TECH_BLOCK_MSG: TECH_BLOCK_MSG, unholdStage: unholdStage, fmtDate: fmtDate, loadTechs: loadTechs, techNames: techNames
  };
})();
