-- I-MODE System — QC & R&D module
-- 10-qc-self-approve.sql — run AFTER 02a..09 in the Supabase SQL Editor. SAFE TO RE-RUN.
--
-- 2026-11-16 owner: "ทำให้คนอนุมัติเป็นคนเดียวกันได้"
-- Head QC (incl. admins / senior roles via 08) may now approve a QC they created, inspected or
-- sent, and an NCR plan they proposed. Only these three checks change; everything else
-- (Head QC only, the gate, no open NCR, reasons for return / reject) stays as it was.
--   qc_decide           approve / return / reject from the รออนุมัติ tab
--   qc_pass             "ผ่าน" chosen in the form: Head QC passes at once, own QC included
--   qc_ncr_plan_decide  NCR fix plan
-- qc.js reads the same setting and shows the approve buttons to the inspector too.
-- Turn the old rule (approver must be a different person) back on:
--   update public.qc_settings set value = 'false' where key = 'self_approve';

begin;

do $$
begin
  if to_regprocedure('public.qc_pass(text)') is null or to_regprocedure('public.qc_ncr_plan_decide(uuid,boolean,text)') is null then
    raise exception 'ต้องรัน 04, 05 และ 09 ก่อน';
  end if;
end $$;

insert into public.qc_settings (key, value, note) values
  ('self_approve', 'true'::jsonb, 'true = Head QC อนุมัติใบ QC / แผน NCR ที่ตัวเองตรวจ สร้าง หรือเสนอได้')
  on conflict (key) do nothing;

create or replace function public.qc_self_approve()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.qc_setting('self_approve'), 'false'::jsonb) = 'true'::jsonb
$$;

create or replace function public.qc_decide(p_qc_id text, p_decision text, p_comment text default '')
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.qc_records; g jsonb;
  c text := trim(coalesce(p_comment, ''));
begin
  if not public.qc_is_head() then raise exception 'อนุมัติ QC ได้เฉพาะ Head QC' using errcode = '42501'; end if;
  if p_decision not in ('approve', 'return', 'reject') then raise exception 'การตัดสินต้องเป็น approve / return / reject'; end if;
  select * into r from public.qc_records where id = p_qc_id for update;
  if not found then raise exception 'ไม่พบใบ QC'; end if;
  if r.status <> 'Pending Approval' then
    raise exception 'ใบ QC % ไม่ได้รออนุมัติ (สถานะ "%")', r.qc_no, r.status;
  end if;
  if not public.qc_self_approve() and (auth.uid() = r.submitted_by or auth.uid() = r.created_by) then
    raise exception 'ผู้ตรวจหรือผู้ส่งใบนี้อนุมัติเองไม่ได้ ต้องเป็น Head QC คนอื่น' using errcode = '42501';
  end if;
  if p_decision <> 'approve' and c = '' then raise exception 'ต้องใส่เหตุผล'; end if;

  g := public.qc_gate(p_qc_id);
  if p_decision = 'approve' then
    if not (g->>'ok')::boolean then
      raise exception 'อนุมัติไม่ได้ ด่านยังไม่ผ่าน: %', (select string_agg(x, ' · ') from jsonb_array_elements_text(g->'problems') x);
    end if;
    insert into public.qc_approvals (qc_id, revision, decision, by_user, by_name, comment, gate_snapshot)
    values (p_qc_id, r.revision, 'approve', auth.uid(), coalesce(public.qc_my_name(), ''), c, g);
    update public.qc_records
       set status = 'Pass', approved_at = now(), approved_by = auth.uid(),
           approver_name = coalesce(public.qc_my_name(), ''), reviewer = coalesce(public.qc_my_name(), reviewer), status_note = c
     where id = p_qc_id;
  else
    insert into public.qc_approvals (qc_id, revision, decision, by_user, by_name, comment, gate_snapshot)
    values (p_qc_id, r.revision, p_decision, auth.uid(), coalesce(public.qc_my_name(), ''), c, g);
    update public.qc_records
       set status = case when p_decision = 'return' then 'Returned' else 'Fail' end, status_note = c
     where id = p_qc_id;
  end if;
end $$;

create or replace function public.qc_pass(p_qc_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.qc_records; g jsonb;
  nm text := coalesce(public.qc_my_name(), '');
  self boolean;
begin
  if not public.qc_can_work() then raise exception 'ไม่มีสิทธิ์' using errcode = '42501'; end if;
  select * into r from public.qc_records where id = p_qc_id for update;
  if not found then raise exception 'ไม่พบใบ QC'; end if;
  if r.status not in ('Draft', 'In Progress', 'Returned') then
    raise exception 'ใบ QC % อยู่ในสถานะ "%" ตั้งผ่านไม่ได้', r.qc_no, r.status;
  end if;
  g := public.qc_gate(p_qc_id);
  if not (g->>'ok')::boolean then
    raise exception 'ยังผ่านไม่ได้: %', (select string_agg(x, ' · ') from jsonb_array_elements_text(g->'problems') x);
  end if;

  self := auth.uid() is not distinct from r.created_by
          or (nm <> '' and lower(trim(coalesce(r.inspector, ''))) = lower(trim(nm)));

  update public.qc_records
     set status = 'Pending Approval', submitted_at = now(), submitted_by = auth.uid(), status_note = ''
   where id = p_qc_id;
  insert into public.qc_approvals (qc_id, revision, decision, by_user, by_name, gate_snapshot)
  values (p_qc_id, r.revision, 'submit', auth.uid(), nm, g);

  if public.qc_is_head() and (not self or public.qc_self_approve()) then
    insert into public.qc_approvals (qc_id, revision, decision, by_user, by_name, comment, gate_snapshot)
    values (p_qc_id, r.revision, 'approve', auth.uid(), nm, 'ผ่านจากฟอร์มตรวจ', g);
    update public.qc_records
       set status = 'Pass', approved_at = now(), approved_by = auth.uid(),
           approver_name = nm, reviewer = coalesce(nullif(nm, ''), reviewer), status_note = ''
     where id = p_qc_id;
    return jsonb_build_object('passed', true, 'gate', g);
  end if;
  return jsonb_build_object('passed', false, 'gate', g);
end $$;

create or replace function public.qc_ncr_plan_decide(p_id uuid, p_approve boolean, p_comment text default '')
returns void language plpgsql security definer set search_path = public as $$
declare n public.qc_ncr; c text := trim(coalesce(p_comment, '')); t text;
begin
  if not public.qc_is_head() then raise exception 'อนุมัติแผนแก้ไขได้เฉพาะ Head QC' using errcode = '42501'; end if;
  select * into n from public.qc_ncr where id = p_id for update;
  if not found then raise exception 'ไม่พบ NCR'; end if;
  if n.status <> 'Plan Submitted' then raise exception 'NCR % ไม่ได้รออนุมัติแผน (สถานะ "%")', n.ncr_no, n.status; end if;
  if not public.qc_self_approve() and auth.uid() = n.plan_by then raise exception 'ผู้เสนอแผนอนุมัติแผนของตัวเองไม่ได้' using errcode = '42501'; end if;
  if not p_approve and c = '' then raise exception 'ต้องใส่เหตุผลที่ไม่อนุมัติ'; end if;
  t := case when p_approve then 'Plan Approved' else 'Open' end;
  update public.qc_ncr set status = t, plan_decided_by = auth.uid(), plan_decided_name = coalesce(public.qc_my_name(), ''),
         plan_decided_at = now(), plan_comment = c, updated_at = now()
   where id = p_id;
  perform public.qc_ncr_event(p_id, n.status, t, case when p_approve then 'อนุมัติแผน' else 'ไม่อนุมัติแผน' end || case when c <> '' then ': ' || c else '' end);
end $$;

revoke all on function public.qc_self_approve() from public, anon;
grant execute on function public.qc_self_approve() to authenticated;
grant execute on function public.qc_decide(text, text, text) to authenticated;
grant execute on function public.qc_pass(text) to authenticated;
grant execute on function public.qc_ncr_plan_decide(uuid, boolean, text) to authenticated;

commit;

-- check: every row should say ok
select 'self_approve setting' as item, case when public.qc_setting('self_approve') = 'true'::jsonb then 'ok' else 'OFF' end as result
union all select 'qc_decide relaxed', case when position('qc_self_approve' in pg_get_functiondef('public.qc_decide(text,text,text)'::regprocedure)) > 0 then 'ok' else 'MISSING' end
union all select 'qc_pass relaxed', case when position('qc_self_approve' in pg_get_functiondef('public.qc_pass(text)'::regprocedure)) > 0 then 'ok' else 'MISSING' end
union all select 'ncr plan relaxed', case when position('qc_self_approve' in pg_get_functiondef('public.qc_ncr_plan_decide(uuid,boolean,text)'::regprocedure)) > 0 then 'ok' else 'MISSING' end;
