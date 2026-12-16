-- =====================================================================
-- next/supabase/12-pm-case-link.sql  (2026-12-16)  เคส PM ใน Service ผูกกับรอบ PM
--   * pm_rounds.case_id: เลขเคส Service (service_cases.id) ที่ทำ PM รอบนี้
--   * rpc pm_link_case(round, case): ผูกเคสกับรอบ (คนเปิดเคสต้องมีสิทธิ์ service.edit)
--   * trigger: เคส PM ขยับขั้น → รอบ PM ที่ผูกไว้ขยับตาม (ขยับไปข้างหน้าเท่านั้น)
--       มอบหมาย / นัดหมาย (inspect) → นัดแล้ว (booked) · กำลังให้บริการ (repair) → ตรวจหน้างาน (visiting)
--       งานเสร็จ / ตรวจรับ (return) → ออกรายงาน (report) · ปิดเคส (closed) → ปิดงาน (done)
-- ต้องรัน 09-pm.sql ก่อน · ไม่ลบ/แก้ข้อมูลเดิม · รันซ้ำได้
-- ประเภทงาน "PM" เก็บใน service_cases.service_type (เป็นข้อความอยู่แล้ว ไม่ต้องแก้ตาราง)
-- =====================================================================
do $$
begin
  if to_regclass('public.pm_rounds') is null then
    raise exception 'ยังไม่มีตาราง pm_rounds: ต้องรัน 09-pm.sql ก่อน แล้วค่อยรันไฟล์นี้';
  end if;
end $$;

begin;

alter table public.pm_rounds add column if not exists case_id text;
create index if not exists pm_rounds_case_idx on public.pm_rounds (case_id) where case_id is not null;

-- ผูกเคสกับรอบ PM (1 รอบ = 1 เคส · ถ้ารอบนี้มีเคสอื่นที่ยังไม่ถูกลบผูกอยู่แล้ว ไม่ให้ผูกซ้ำ)
create or replace function public.pm_link_case(p_round uuid, p_case text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.pm_rounds; c public.service_cases; ns text;
begin
  if not public.app_can('service.edit') then raise exception 'ไม่มีสิทธิ์' using errcode = '42501'; end if;
  select * into r from public.pm_rounds where id = p_round and deleted_at is null for update;
  if not found then raise exception 'ไม่พบรอบ PM'; end if;
  select * into c from public.service_cases where id = p_case and deleted_at is null;
  if not found then raise exception 'ไม่พบเคส'; end if;
  if r.case_id is not null and r.case_id <> p_case
     and exists (select 1 from public.service_cases x where x.id = r.case_id and x.deleted_at is null) then
    raise exception 'รอบ PM นี้มีเคสผูกอยู่แล้ว';
  end if;
  -- ยังไม่ได้นัด → นัดแล้ว (มีเคสแล้ว)
  ns := case when r.stage in ('due', 'informed') then 'booked' else r.stage end;
  update public.pm_rounds set
    case_id = p_case,
    stage = ns,
    appt_at = coalesce(nullif(c.appointment, '')::timestamptz, appt_at),
    stage_log = stage_log || jsonb_build_object('at', now(), 'from', r.stage, 'to', ns, 'by', auth.uid(), 'by_name', public.app_my_name(), 'note', 'ผูกเคส ' || coalesce(c.ticket, p_case)),
    updated_at = now()
  where id = p_round;
end $$;

revoke all on function public.pm_link_case(uuid, text) from public, anon;
grant execute on function public.pm_link_case(uuid, text) to authenticated;

-- เคสขยับขั้น → รอบ PM ที่ผูกไว้ขยับตาม
create or replace function public.pm_follow_case()
returns trigger language plpgsql security definer set search_path = public as $$
declare ns text; ord text[] := array['due', 'informed', 'booked', 'visiting', 'report', 'done'];
begin
  if new.stage is not distinct from old.stage and new.appointment is not distinct from old.appointment then return new; end if;
  ns := case new.stage when 'inspect' then 'booked' when 'repair' then 'visiting' when 'return' then 'report' when 'closed' then 'done' else null end;
  update public.pm_rounds r set
    stage = case when ns is not null and array_position(ord, ns) > coalesce(array_position(ord, r.stage), 0) then ns else r.stage end,
    appt_at = coalesce(nullif(new.appointment, '')::timestamptz, r.appt_at),
    stage_log = case when ns is not null and array_position(ord, ns) > coalesce(array_position(ord, r.stage), 0)
      then r.stage_log || jsonb_build_object('at', now(), 'from', r.stage, 'to', ns, 'by', auth.uid(), 'by_name', public.app_my_name(), 'note', 'ตามเคส ' || coalesce(new.ticket, new.id))
      else r.stage_log end,
    updated_at = now()
  where r.case_id = new.id and r.deleted_at is null and r.stage not in ('done', 'cancelled');
  return new;
exception when others then
  -- ขยับรอบ PM ไม่ได้ ต้องไม่ทำให้การย้ายขั้นของเคสล้ม
  return new;
end $$;

drop trigger if exists pm_follow_case on public.service_cases;
create trigger pm_follow_case after update of stage, appointment on public.service_cases
  for each row execute function public.pm_follow_case();

commit;
