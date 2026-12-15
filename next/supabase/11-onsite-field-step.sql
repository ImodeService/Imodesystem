-- 2026-12-15 · เคส Onsite / ติดตั้ง: ขั้นย่อยของช่าง (field_status) ในขั้น "กำลังให้บริการ"
-- รันครั้งเดียวใน Supabase SQL Editor (รันซ้ำได้ ไม่ลบข้อมูล)
--
-- กติกา (เจ้าของ OK 2026-12-15):
--   - ช่างที่ได้รับมอบหมายในเคสนั้น (assignee มีรหัสช่าง/username ของตัวเอง) อัปเดตได้เฉพาะขั้นย่อยของช่าง
--   - คนที่มีสิทธิ์ service.edit (Admin / CEO / Dev / Service Manager / Technical Lead / Sale-Admin) อัปเดตแทนได้
--   - ย้ายขั้นหลักยังใช้ case_move_stage เดิม ซึ่งต้องมี service.edit อยู่แล้ว (ช่างมีแค่ service.view จึงย้ายขั้นหลักไม่ได้)
--   - ทุกครั้งบันทึกต่อท้าย field_status_log ว่าใครกด เวลาเท่าไร

create or replace function public.case_is_my_job(p_assignee text)
returns boolean language sql stable security definer set search_path = public, pg_catalog as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and coalesce(p.is_active, true)
       and (   (p.technician_id is not null and p.technician_id = any(string_to_array(replace(coalesce(p_assignee, ''), ' ', ''), ',')))
            or (p.username is not null and p.username = any(string_to_array(replace(coalesce(p_assignee, ''), ' ', ''), ','))))
  )
$$;
revoke all on function public.case_is_my_job(text) from public, anon;
grant execute on function public.case_is_my_job(text) to authenticated;

create or replace function public.case_field_step(p_case text, p_status text, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare c public.service_cases; st text; now_txt text;
begin
  if not (p_status = any(array['กำลังเดินทาง','ถึงหน้างาน','เริ่มตรวจเช็ก','กำลัง PM / Maintenance','กำลังซ่อม Service',
                               'รออะไหล่','ทดสอบเครื่อง','รอลูกค้าตรวจรับ','จบงาน'])) then
    raise exception 'ไม่รู้จักขั้นของช่าง: %', p_status;
  end if;
  select * into c from public.service_cases where id = p_case and deleted_at is null for update;
  if not found then raise exception 'ไม่พบเคส'; end if;
  if not (public.app_can('service.edit') or public.case_is_my_job(c.assignee)) then
    raise exception 'อัปเดตขั้นของช่างได้เฉพาะช่างที่ได้รับมอบหมายในเคสนี้' using errcode = '42501';
  end if;
  if coalesce(c.stage, 'received') = 'closed' then raise exception 'เคสปิดแล้ว'; end if;
  now_txt := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  st := coalesce(c.stage, 'received');

  update public.service_cases set
    field_status = p_status,
    field_status_log = coalesce(field_status_log, '[]'::jsonb) || jsonb_build_object(
      'id', gen_random_uuid()::text, 'status', p_status, 'note', coalesce(p_note, ''), 'media', '[]'::jsonb,
      'createdAt', now_txt, 'by', auth.uid(), 'by_name', public.app_my_name(),
      'techId', (select coalesce(p.technician_id, p.username) from public.profiles p where p.id = auth.uid())),
    -- ช่างเริ่มงานแล้ว: เคสที่ยังอยู่ขั้นก่อนหน้า ไปอยู่ "กำลังให้บริการ" (repair) ให้เอง
    stage = case when st in ('received', 'inspect', 'quote', 'transport') then 'repair' else stage end,
    stage_log = case when st in ('received', 'inspect', 'quote', 'transport')
                     then coalesce(stage_log, '[]'::jsonb) || jsonb_build_object('at', now(), 'from', st, 'to', 'repair',
                          'by', auth.uid(), 'by_name', public.app_my_name(), 'note', 'ช่างเริ่มงาน: ' || p_status)
                     else stage_log end,
    -- สถานะของแอปเดิมให้ตรงกัน (เหมือน saveFieldStatus เดิม)
    status = case when p_status = 'รออะไหล่' then 'รออะไหล่'
                  when p_status = 'จบงาน' then 'รอส่งงาน'
                  when status in ('เสร็จสิ้น', 'ปิดเคส') then status
                  else 'กำลังดำเนินการ' end,
    updated_at = now_txt
  where id = p_case;
end $$;
revoke all on function public.case_field_step(text, text, text) from public, anon;
grant execute on function public.case_field_step(text, text, text) to authenticated;

-- ตรวจหลังรัน: ต้องได้ 2 แถว
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('case_is_my_job', 'case_field_step');
