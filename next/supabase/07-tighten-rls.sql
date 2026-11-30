-- I-MODE System · 07 ล็อกสิทธิ์เขียนในฐานข้อมูลตามบทบาท + เอา hash บัญชีทดสอบเก่าออกจากตั้งค่า (2026-11-29)
-- รันใน Supabase SQL Editor ทีเดียวทั้งไฟล์ · รันซ้ำได้
-- ก่อนหน้า: พนักงานทุกคน (รวมช่าง) เขียน/ลบ 6 ตารางนี้ได้ (policy staff_all = is_staff())
-- หลังรัน: ทุกคนยังอ่านได้เหมือนเดิม แต่เขียน/ลบได้เฉพาะบทบาทที่มีสิทธิ์
--   ประกัน          : warranty.edit หรือ machine.edit หรือ service.edit
--   เอกสารเครื่อง     : machine.edit หรือ service.edit
--   อะไหล่ / ใบสั่งซื้อ / เงินสดย่อย : service.edit
--   ตั้งค่าระบบ       : settings.edit หรือ service.edit หรือ quote.edit (ระบบเดิมเขียนเลขใบเสนอ/การอนุมัติลงที่นี่)
-- ผลกับบทบาทตอนนี้: Technician (มีแค่ service.view, calendar.view) เขียนตารางเหล่านี้ไม่ได้อีก บทบาทอื่นเหมือนเดิม
-- ถ้าระบบเดิมส่วนไหนพัง ให้รันส่วน ROLLBACK ท้ายไฟล์

begin;

-- 1) ตารางทั่วไป: แยก อ่าน / เขียน
do $$
declare t text; w text;
begin
  for t, w in values
    ('machine_warranties', 'app_can(''warranty.edit'') or app_can(''machine.edit'') or app_can(''service.edit'')'),
    ('machine_documents',  'app_can(''machine.edit'') or app_can(''service.edit'')'),
    ('spare_parts',        'app_can(''service.edit'')'),
    ('purchase_orders',    'app_can(''service.edit'')'),
    ('petty_cash',         'app_can(''service.edit'')'),
    ('system_settings',    'app_can(''settings.edit'') or app_can(''service.edit'') or app_can(''quote.edit'')')
  loop
    execute format('drop policy if exists staff_all on public.%I', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_ins', t);
    execute format('drop policy if exists %I on public.%I', t || '_upd', t);
    execute format('drop policy if exists %I on public.%I', t || '_del', t);
    execute format('create policy %I on public.%I for select to authenticated using (is_staff())', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (is_staff() and (%s))', t || '_ins', t, w);
    execute format('create policy %I on public.%I for update to authenticated using (is_staff() and (%s)) with check (is_staff() and (%s))', t || '_upd', t, w, w);
    execute format('create policy %I on public.%I for delete to authenticated using (is_staff() and (%s))', t || '_del', t, w);
  end loop;
end $$;

-- 2) uatAccounts (บัญชีทดสอบเก่า มี hash รหัสผ่าน) ย้ายไปเก็บสำรองที่อ่านจากหน้าเว็บไม่ได้ แล้วลบออกจากตั้งค่า
create schema if not exists backup_20261129;
revoke all on schema backup_20261129 from public, anon, authenticated;
create table if not exists backup_20261129.settings_uat (saved_at timestamptz default now(), data jsonb);
insert into backup_20261129.settings_uat (data)
  select data->'uatAccounts' from public.system_settings
   where id = 'main' and data ? 'uatAccounts'
     and not exists (select 1 from backup_20261129.settings_uat);
update public.system_settings set data = data - 'uatAccounts' where id = 'main' and data ? 'uatAccounts';

commit;

-- ตรวจผล (ควรเห็นตารางละ 4 policy: _read _ins _upd _del และ uat_left = false)
select tablename, string_agg(policyname, ', ' order by policyname) from pg_policies
 where schemaname = 'public' and tablename in ('machine_warranties','machine_documents','spare_parts','purchase_orders','petty_cash','system_settings')
 group by tablename;
select (data ? 'uatAccounts') as uat_left, (select count(*) from backup_20261129.settings_uat) as uat_backup_rows from public.system_settings where id = 'main';

/* ---------- ROLLBACK (รันเฉพาะถ้าต้องการคืนแบบเดิม) ----------
begin;
do $$ declare t text; begin
  foreach t in array array['machine_warranties','machine_documents','spare_parts','purchase_orders','petty_cash','system_settings'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_ins', t);
    execute format('drop policy if exists %I on public.%I', t || '_upd', t);
    execute format('drop policy if exists %I on public.%I', t || '_del', t);
    execute format('drop policy if exists staff_all on public.%I', t);
    execute format('create policy staff_all on public.%I for all to authenticated using (is_staff()) with check (is_staff())', t);
  end loop; end $$;
update public.system_settings s set data = s.data || jsonb_build_object('uatAccounts', (select data from backup_20261129.settings_uat order by saved_at limit 1))
 where id = 'main' and exists (select 1 from backup_20261129.settings_uat);
commit;
---------------------------------------------------------------- */
