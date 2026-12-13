-- I-MODE System (ระบบใหม่) · 08 เพิ่มบัญชีผ่านหน้าเว็บ (2026-12-14)
-- ใช้คู่กับ Edge Function "admin-user" (slug) (next/supabase/functions/admin-users/index.ts)
-- รันใน SQL Editor ได้หลายครั้ง (ไม่สร้างซ้ำ ไม่ลบข้อมูล)
--
-- 1) account_admin_log : บันทึกว่าใคร สร้าง/เปลี่ยนรหัส/แก้ไข/ปิด-เปิดใช้ บัญชีไหน เมื่อไหร่ (ไม่เก็บรหัสผ่าน)
--    อ่านได้เฉพาะคนที่มีสิทธิ์ settings.accounts · เขียนได้เฉพาะ Edge Function (service_role)
-- 2) admin_revoke_sessions : ให้เครื่องที่ล็อกอินค้างของบัญชีนั้นออกจากระบบ (เรียกได้เฉพาะ service_role)
-- 3) สิทธิ์ settings.accounts : Dev / CEO / Admin มี '*' อยู่แล้ว จึงไม่ต้องเพิ่มแถว
--    ถ้าวันหลังอยากให้บทบาทอื่นทำได้: insert into public.app_role_perms (role, perm) values ('ชื่อบทบาท', 'settings.accounts');

create table if not exists public.account_admin_log (
  id              bigserial primary key,
  at              timestamptz not null default now(),
  actor           uuid references auth.users(id) on delete set null,
  actor_name      text,
  action          text not null check (action in ('create', 'set_password', 'update', 'disable', 'enable')),
  target          uuid references auth.users(id) on delete set null,
  target_username text,
  detail          jsonb not null default '{}'::jsonb
);
create index if not exists account_admin_log_at_idx on public.account_admin_log (at desc);
create index if not exists account_admin_log_target_idx on public.account_admin_log (target);

alter table public.account_admin_log enable row level security;
drop policy if exists account_admin_log_read on public.account_admin_log;
create policy account_admin_log_read on public.account_admin_log for select to authenticated
  using (public.app_can('settings.accounts'));

revoke all on table public.account_admin_log from anon, authenticated;
grant select on table public.account_admin_log to authenticated;
revoke all on sequence public.account_admin_log_id_seq from anon, authenticated;

create or replace function public.admin_revoke_sessions(p_user uuid)
returns void language sql security definer set search_path = auth, public as $$
  delete from auth.sessions where user_id = p_user;
$$;
revoke all on function public.admin_revoke_sessions(uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_sessions(uuid) to service_role;

-- ตรวจผล: ควรได้ 1 แถว log_table = true และ fn = true
select to_regclass('public.account_admin_log') is not null as log_table,
       to_regprocedure('public.admin_revoke_sessions(uuid)') is not null as fn;
