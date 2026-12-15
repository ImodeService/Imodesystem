/* I-MODE System (ระบบใหม่) · ฟอร์มเพิ่มบัญชีผู้ใช้ ใช้ร่วมกันหลายหน้า (2026-12-14)
   NextAccounts.add(api, { users, values }) → Promise(user | null)
   - เรียก Edge Function "admin-user" (action create) · Function ตรวจสิทธิ์ settings.accounts เอง (Dev / CEO / Admin)
   - สร้างเสร็จแสดงข้อมูลเข้าใช้ครั้งเดียว + ปุ่มคัดลอก
   - 2026-12-15 ช่อง "สีประจำบัญชี" (ตัวเลือกสีจาก next-color.js) ตั้งค่าเริ่มเป็นสีที่ยังไม่มีใครใช้
   ต้องโหลด next-form.js และ next-color.js ก่อน */
(function () {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var ERR = {
    not_signed_in: 'หมดเวลาเข้าระบบ กรุณาเข้าใหม่', not_allowed: 'เฉพาะ Dev / CEO / Admin จัดการบัญชีได้',
    bad_username: 'ชื่อผู้ใช้ใช้ได้เฉพาะ a-z 0-9 จุด ขีด (2-32 ตัว ขึ้นต้นด้วยตัวอักษรหรือตัวเลข)', bad_name: 'กรุณากรอกชื่อ-นามสกุล',
    bad_role: 'บทบาทไม่ถูกต้อง', bad_password: 'รหัสผ่านต้องยาว 8-72 ตัว และไม่ขึ้นต้น/ลงท้ายด้วยช่องว่าง', username_taken: 'ชื่อผู้ใช้นี้มีคนใช้แล้ว',
    bad_technician: 'ไม่พบข้อมูลช่างคนนี้', technician_linked: 'ช่างคนนี้มีบัญชีผูกอยู่แล้ว'
  };
  async function call(api, body) {
    var r = await api.sb.functions.invoke('admin-user', { body: body });
    if (!r.error) return r.data;
    var code = '';
    if (r.error.context && typeof r.error.context.json === 'function') { try { code = (await r.error.context.json()).error || ''; } catch (e) {} }
    if (!code && (r.error.name === 'FunctionsFetchError' || (r.error.context && r.error.context.status === 404))) throw new Error('ยังติดตั้งระบบเพิ่มบัญชีไม่เสร็จ (Edge Function admin-user)');
    throw new Error(ERR[code] || ('ทำรายการไม่ได้' + (code ? ' (' + code + ')' : '')));
  }
  function genPw() {
    var cs = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', a = new Uint32Array(7); crypto.getRandomValues(a);
    var c = Array.prototype.map.call(a, function (n) { return cs[n % cs.length]; }).join('');
    return 'Imode-' + c.slice(0, 4) + '-' + c.slice(4);
  }
  function toast(t) { var el = document.querySelector('.nx-toast,.st-toast'); if (!el) return; el.textContent = t; el.classList.add('on'); setTimeout(function () { el.classList.remove('on'); }, 2600); }
  function cred(u, pw) {
    var txt = 'ชื่อ: ' + u.full_name + '\nชื่อผู้ใช้: ' + u.username + '\nรหัสผ่าน: ' + pw + '\nเข้าที่: ' + location.origin;
    var d = document.createElement('dialog'); d.className = 'cu-dlg';
    d.innerHTML = '<h2>✓ สร้างบัญชีแล้ว</h2><p class="nf-sub">ส่งข้อมูลนี้ให้พนักงานทาง LINE ส่วนตัว · ปิดหน้านี้แล้วจะดูรหัสอีกไม่ได้</p>' +
      '<div class="na-cred"><dl><dt>ชื่อ</dt><dd>' + esc(u.full_name) + '</dd><dt>ชื่อผู้ใช้</dt><dd class="na-mono">' + esc(u.username) + '</dd><dt>รหัสผ่าน</dt><dd class="na-mono">' + esc(pw) + '</dd><dt>เข้าที่</dt><dd>' + esc(location.host) + '</dd></dl></div>' +
      '<p class="na-warn">ถ้าพนักงานลืมหรืออยากเปลี่ยนรหัส ให้ติดต่อผู้ดูแล (Dev / CEO / Admin)</p>' +
      '<div class="cu-dbtn"><button type="button" class="nx-btn" data-cp>📋 คัดลอกข้อความ</button><button type="button" class="nx-btn primary" data-ok>เสร็จ</button></div>';
    document.body.appendChild(d);
    d.querySelector('[data-cp]').onclick = async function () { try { await navigator.clipboard.writeText(txt); toast('คัดลอกแล้ว'); } catch (e) { toast('คัดลอกไม่ได้ กรุณาจดเอง'); } };
    d.querySelector('[data-ok]').onclick = function () { d.close(); };
    d.addEventListener('close', function () { d.remove(); });
    d.showModal();
  }
  async function add(api, o) {
    o = o || {};
    var users = o.users || [], rp = await api.sb.from('app_role_perms').select('role').limit(2000), roles = [];
    (rp.data || []).forEach(function (p) { if (roles.indexOf(p.role) < 0) roles.push(p.role); });
    var NC = window.NextColor, color = NC ? NC.freeColor(users.map(function (u) { return u.color; })) : '';
    var made = null, pw = '', v0 = Object.assign({ password: genPw(), role: roles.indexOf('Technician') >= 0 ? 'Technician' : roles[0] }, o.values || {});
    var p = window.NextForm.open({
      title: 'เพิ่มบัญชีผู้ใช้', sub: 'พนักงานล็อกอินด้วยชื่อผู้ใช้ + รหัสผ่าน (ไม่ต้องมีอีเมล)', okLabel: 'สร้างบัญชี', values: v0,
      fields: [
        { k: 'full_name', label: 'ชื่อ-นามสกุล', req: true },
        { k: 'username', label: 'ชื่อผู้ใช้ (ใช้ล็อกอิน)', req: true, hint: 'a-z, 0-9, จุด ขีด · ตัวพิมพ์เล็ก' },
        { k: 'role', label: 'บทบาทหลัก', type: 'select', options: roles, req: true, hint: 'สิทธิ์ดูได้ที่ ตั้งค่า > บัญชีและสิทธิ์' },
        { k: 'team', label: 'ทีม', hint: 'เลือกทีมเดิม หรือพิมพ์ใหม่' },
        { k: 'password', label: 'รหัสผ่าน', req: true, wide: true, hint: 'ผู้เพิ่มเป็นคนตั้ง อย่างน้อย 8 ตัว · พิมพ์เอง หรือกดสุ่มก็ได้ · พนักงานเปลี่ยนเองไม่ได้ ต้องติดต่อผู้ดูแล' }
      ],
      check: function (v) {
        v.username = v.username.toLowerCase();
        if (!/^[a-z0-9][a-z0-9._-]{1,31}$/.test(v.username)) return ERR.bad_username;
        if (users.some(function (u) { return String(u.username || '').toLowerCase() === v.username; })) return ERR.username_taken;
        return v.password.length < 8 || v.password.length > 72 ? 'รหัสผ่านต้องยาว 8-72 ตัว' : '';
      },
      save: async function (v) {
        var body = { action: 'create', full_name: v.full_name, username: v.username, role: v.role, team: v.team, password: v.password };
        if (color) body.color = color;
        if (o.techId) body.technician_id = o.techId; /* ผูกกับข้อมูลช่างเดิม (หน้าบุคลากร) */
        try { var r = await call(api, body); }
        catch (e) { return e.message; }
        made = r.user; pw = v.password;
        if (color && made && !made.color) { /* Edge Function รุ่นเก่ายังไม่ตั้งสี: ตั้งผ่าน RPC แทน */
          if (NC.canEdit(api) && !(await NC.save(api, made.id, color))) made.color = color;
        }
      }
    });
    var el = document.getElementById('nf_password');
    if (el) {
      el.classList.add('na-mono'); el.setAttribute('autocomplete', 'new-password'); el.setAttribute('spellcheck', 'false');
      var w = document.createElement('div'); w.className = 'na-pw'; el.parentNode.insertBefore(w, el); w.appendChild(el);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'nx-btn'; b.textContent = 'สุ่มใหม่'; b.onclick = function () { el.value = genPw(); }; w.appendChild(b);
    }
    var grid = document.querySelector('#nfDlg .nf-grid');
    if (NC && grid) grid.appendChild(NC.inline(color, function (c) { color = c; }));
    var tm = document.getElementById('nf_team');
    if (tm) {
      var teams = []; users.concat(o.teams || []).forEach(function (u) { var t = typeof u === 'string' ? u : u.team; if (t && teams.indexOf(t) < 0) teams.push(t); });
      var dl = document.createElement('datalist'); dl.id = 'naTeams'; dl.innerHTML = teams.sort().map(function (t) { return '<option value="' + esc(t) + '">'; }).join('');
      tm.setAttribute('list', 'naTeams'); tm.parentNode.appendChild(dl);
    }
    await p;
    if (made) cred(made, pw);
    return made;
  }
  window.NextAccounts = { add: add, genPw: genPw };
})();
