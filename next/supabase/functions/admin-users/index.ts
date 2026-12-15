// I-MODE System · Edge Function "admin-user" (2026-12-14) · ชื่อ (slug) บน Supabase = admin-user
// เพิ่มบัญชี / เปลี่ยนรหัสผ่าน / แก้ชื่อ-บทบาทหลัก-ทีม / ปิด-เปิดใช้งาน จากหน้า ตั้งค่า > บัญชีและสิทธิ์
// - หน้าเว็บไม่ถือกุญแจลับ: service_role อ่านจาก env ของ Supabase เท่านั้น (ไม่มีในไฟล์นี้ / ไม่มีใน GitHub)
// - ตรวจสิทธิ์คนกดทุกครั้งด้วย app_can('settings.accounts') (Dev / CEO / Admin มี '*' อยู่แล้ว)
// - ปรับว่าใครทำได้ ให้แก้ตาราง app_role_perms ไม่ต้องแก้โค้ด
// - ทุกคำสั่งบันทึกลง account_admin_log (ไม่เก็บรหัสผ่าน)
import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const DOMAIN = Deno.env.get('USERNAME_DOMAIN') || 'imode.local'; // ต้องตรงกับ shared/config.js usernameDomain
const PERM = 'settings.accounts';
const ADMIN_PERMS = ['*', 'settings.*', PERM];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const out = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (code: string, status = 400) => out({ error: code }, status);

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const USER_RE = /^[a-z0-9][a-z0-9._-]{1,31}$/;
function pwOk(p: unknown): p is string {
  return typeof p === 'string' && p.length >= 8 && p.length <= 72 && !/^\s|\s$/.test(p);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('method', 405);

  const auth = req.headers.get('Authorization') || '';
  const jwt = auth.replace(/^Bearer\s+/i, '');
  if (!jwt) return fail('not_signed_in', 401);

  // คนกด: ใช้ JWT ของเขาเอง ให้ฐานข้อมูลตอบว่ามีสิทธิ์ไหม
  const asCaller = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: me, error: meErr } = await asCaller.auth.getUser(jwt);
  if (meErr || !me?.user) return fail('not_signed_in', 401);
  const { data: allowed, error: canErr } = await asCaller.rpc('app_can', { p_perm: PERM });
  if (canErr || allowed !== true) return fail('not_allowed', 403);

  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const actorId = me.user.id;
  const { data: actorP } = await admin.from('profiles').select('username,full_name').eq('id', actorId).maybeSingle();

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail('bad_json'); }
  const action = str(body.action, 20);

  // บทบาทที่มีจริง (จากตารางสิทธิ์) + บทบาทที่ถือว่าเป็นผู้ดูแลบัญชี
  const { data: rp } = await admin.from('app_role_perms').select('role,perm').limit(5000);
  const ROLES = new Set((rp || []).map((r) => r.role as string));
  const ADMIN_ROLES = new Set((rp || []).filter((r) => ADMIN_PERMS.includes(r.perm as string)).map((r) => r.role as string));

  async function log(act: string, target: string | null, targetUser: string, detail: Record<string, unknown> = {}) {
    await admin.from('account_admin_log').insert({
      actor: actorId, actor_name: actorP?.full_name || actorP?.username || me.user.email,
      action: act, target, target_username: targetUser, detail,
    });
  }
  async function target(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const { data } = await admin.from('profiles').select('id,username,full_name,role,extra_roles,is_active,team').eq('id', id).maybeSingle();
    return data;
  }
  // นับผู้ดูแลบัญชีที่ยังใช้งานได้ ไม่รวมคนที่กำลังจะถูกเปลี่ยน
  async function otherAdmins(exceptId: string) {
    const { data } = await admin.from('profiles').select('id,role,extra_roles,is_active').neq('id', exceptId).limit(5000);
    return (data || []).filter((p) => p.is_active !== false &&
      [p.role, ...((p.extra_roles as string[]) || [])].some((r) => ADMIN_ROLES.has(r))).length;
  }
  async function revoke(id: string) {
    await admin.rpc('admin_revoke_sessions', { p_user: id }); // ให้เครื่องที่ล็อกอินค้างอยู่ออกจากระบบ
  }

  if (action === 'create') {
    const username = str(body.username, 32).toLowerCase();
    const full_name = str(body.full_name, 120);
    const role = str(body.role, 60);
    const team = str(body.team, 60);
    const extra = Array.isArray(body.extra_roles) ? (body.extra_roles as unknown[]).map((r) => str(r, 60)).filter((r) => r && r !== role) : [];
    if (!USER_RE.test(username)) return fail('bad_username');
    if (!full_name) return fail('bad_name');
    if (!ROLES.has(role) || extra.some((r) => !ROLES.has(r))) return fail('bad_role');
    if (!pwOk(body.password)) return fail('bad_password');
    // 2026-12-14 ผูกบัญชีใหม่กับข้อมูลช่างเดิม (หน้าบุคลากร) · ต้องมีอยู่จริง และยังไม่มีบัญชีอื่นผูก
    const technician_id = str(body.technician_id, 80);
    // 2026-12-15 สีประจำบัญชี (ปฏิทิน) · ไม่บังคับ ต้องเป็น #rrggbb
    const color = /^#[0-9a-f]{6}$/i.test(str(body.color, 7)) ? str(body.color, 7).toLowerCase() : '';
    if (technician_id) {
      const { data: tch } = await admin.from('technicians').select('id').eq('id', technician_id).maybeSingle();
      if (!tch) return fail('bad_technician');
      const { data: linked } = await admin.from('profiles').select('id').eq('technician_id', technician_id).limit(1);
      if (linked && linked.length) return fail('technician_linked', 409);
    }
    const { data: dup } = await admin.from('profiles').select('id').ilike('username', username.replace(/[\\%_]/g, (c) => '\\' + c)).limit(1);
    if (dup && dup.length) return fail('username_taken', 409);

    const { data: cr, error: ce } = await admin.auth.admin.createUser({
      email: `${username}@${DOMAIN}`, password: body.password as string, email_confirm: true,
      user_metadata: { username, full_name, role, team, ...(technician_id ? { technician_id } : {}) },
    });
    if (ce || !cr?.user) return fail(/already|registered|exists/i.test(ce?.message || '') ? 'username_taken' : 'create_failed', /already|registered|exists/i.test(ce?.message || '') ? 409 : 500);
    // trigger handle_new_user สร้างแถว profiles แล้ว · เติมค่าที่เหลือให้แน่นอน
    const { error: pe } = await admin.from('profiles').upsert({
      id: cr.user.id, username, full_name, role, team, extra_roles: [...new Set(extra)], is_active: true,
      ...(technician_id ? { technician_id } : {}),
    }, { onConflict: 'id' });
    if (pe) { await admin.auth.admin.deleteUser(cr.user.id); return fail('profile_failed', 500); }
    // ตั้งสีแยกอีกคำสั่ง: ถ้ายังไม่ได้รัน SQL 05 (ไม่มีคอลัมน์ color) บัญชียังสร้างได้ตามปกติ
    let colorSet = false;
    if (color) colorSet = !(await admin.from('profiles').update({ color }).eq('id', cr.user.id)).error;
    await log('create', cr.user.id, username, { full_name, role, team, extra_roles: extra, technician_id: technician_id || null, color: colorSet ? color : null });
    return out({ ok: true, user: { id: cr.user.id, username, full_name, role, team, extra_roles: extra, is_active: true, technician_id: technician_id || null, ...(colorSet ? { color } : {}) } });
  }

  const t = await target(str(body.id, 40));
  if (!t) return fail('not_found', 404);

  if (action === 'set_password') {
    if (!pwOk(body.password)) return fail('bad_password');
    const { error } = await admin.auth.admin.updateUserById(t.id, { password: body.password as string });
    if (error) return fail('password_failed', 500);
    if (t.id !== actorId) await revoke(t.id);
    await log('set_password', t.id, t.username);
    return out({ ok: true });
  }

  if (action === 'update') {
    const full_name = str(body.full_name, 120);
    const role = str(body.role, 60);
    const team = str(body.team, 60);
    if (!full_name) return fail('bad_name');
    if (!ROLES.has(role)) return fail('bad_role');
    if (role !== t.role && t.id === actorId) return fail('self_role');
    if (role !== t.role && ADMIN_ROLES.has(t.role) && !ADMIN_ROLES.has(role) &&
        !((t.extra_roles as string[]) || []).some((r) => ADMIN_ROLES.has(r)) && t.is_active !== false &&
        (await otherAdmins(t.id)) < 1) return fail('last_account_admin');
    const extra = ((t.extra_roles as string[]) || []).filter((r) => r !== role);
    const { error } = await admin.from('profiles').update({ full_name, role, team, extra_roles: extra }).eq('id', t.id);
    if (error) return fail('update_failed', 500);
    await admin.auth.admin.updateUserById(t.id, { user_metadata: { username: t.username, full_name, role, team } });
    await log('update', t.id, t.username, { from: { full_name: t.full_name, role: t.role, team: t.team }, to: { full_name, role, team } });
    return out({ ok: true, user: { ...t, full_name, role, team, extra_roles: extra } });
  }

  if (action === 'set_active') {
    const active = body.active === true;
    if (!active && t.id === actorId) return fail('self_disable');
    if (!active && (await otherAdmins(t.id)) < 1 &&
        [t.role, ...((t.extra_roles as string[]) || [])].some((r) => ADMIN_ROLES.has(r))) return fail('last_account_admin');
    const { error } = await admin.auth.admin.updateUserById(t.id, { ban_duration: active ? 'none' : '876000h' });
    if (error) return fail('active_failed', 500);
    const { error: pe } = await admin.from('profiles').update({ is_active: active }).eq('id', t.id);
    if (pe) return fail('active_failed', 500);
    if (!active) await revoke(t.id);
    await log(active ? 'enable' : 'disable', t.id, t.username);
    return out({ ok: true, user: { ...t, is_active: active } });
  }

  return fail('bad_action');
});
