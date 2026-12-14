-- =====================================================================
-- next/supabase/09-pm.sql  (2026-12-14)  PM เฟสแรก: บอร์ด PM + บันทึกการแจ้งลูกค้า + รอบ PM ที่ใบประกัน
--   * machine_warranties: เพิ่ม pm_kind (annual=รอบประจำปี / on_call=เรียกรายครั้ง) และ pm_per_year (0-12)
--   * pm_rounds: 1 แถว = PM 1 รอบของ 1 เครื่อง มีขั้น due→informed→booked→visiting→report→done / cancelled
--   * pm_contacts: ประวัติการแจ้งลูกค้า (ใคร ช่องทาง ผลตอบ)
--   * rpc: pm_generate, pm_move_stage, pm_log_contact
-- สิทธิ์: ดู = warranty.view · แก้ = warranty.edit · ไม่แตะ/ลบข้อมูลเดิม · รันซ้ำได้
-- =====================================================================
begin;

alter table public.machine_warranties add column if not exists pm_kind text not null default 'annual';
alter table public.machine_warranties add column if not exists pm_per_year int not null default 0;
alter table public.machine_warranties drop constraint if exists machine_warranties_pm_kind_chk;
alter table public.machine_warranties add constraint machine_warranties_pm_kind_chk check (pm_kind in ('annual', 'on_call'));
alter table public.machine_warranties drop constraint if exists machine_warranties_pm_per_year_chk;
alter table public.machine_warranties add constraint machine_warranties_pm_per_year_chk check (pm_per_year between 0 and 12);

create table if not exists public.pm_rounds (
  id uuid primary key default gen_random_uuid(),
  warranty_id text not null,
  machine_id text,
  customer_id text,
  round_no int not null default 1,
  rounds_total int not null default 1,
  due_date date not null,
  stage text not null default 'due' check (stage in ('due', 'informed', 'booked', 'visiting', 'report', 'done', 'cancelled')),
  appt_at timestamptz,
  assignee text,
  cancel_reason text,
  note text,
  stage_log jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (warranty_id, round_no)
);
create index if not exists pm_rounds_due_idx on public.pm_rounds (due_date) where deleted_at is null;

create table if not exists public.pm_contacts (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.pm_rounds(id) on delete cascade,
  at timestamptz not null default now(),
  by_role text not null default 'admin' check (by_role in ('admin', 'sale')),
  by_name text,
  channel text not null check (channel in ('โทร', 'LINE', 'อีเมล', 'อื่นๆ')),
  result text not null check (result in ('accept', 'postpone', 'unreachable')),
  new_date date,
  note text
);
create index if not exists pm_contacts_round_idx on public.pm_contacts (round_id, at);

alter table public.pm_rounds enable row level security;
alter table public.pm_contacts enable row level security;
revoke all on public.pm_rounds, public.pm_contacts from anon;
grant select on public.pm_rounds, public.pm_contacts to authenticated;
drop policy if exists pm_rounds_read on public.pm_rounds;
create policy pm_rounds_read on public.pm_rounds for select to authenticated using (public.app_can('warranty.view'));
drop policy if exists pm_contacts_read on public.pm_contacts;
create policy pm_contacts_read on public.pm_contacts for select to authenticated using (public.app_can('warranty.view'));
-- เขียนผ่าน rpc เท่านั้น (ไม่ให้ insert/update ตรง)

-- สร้างรอบ PM จากใบประกัน (เฉพาะรอบที่ยังไม่มี · ไม่เกินวันหมดประกัน)
create or replace function public.pm_generate(p_warranty text)
returns int language plpgsql security definer set search_path = public as $$
declare w record; n int; i int; d date; made int := 0;
begin
  if not public.app_can('warranty.edit') then raise exception 'ไม่มีสิทธิ์' using errcode = '42501'; end if;
  select * into w from public.machine_warranties where id::text = p_warranty;
  if not found then raise exception 'ไม่พบใบประกัน'; end if;
  n := coalesce(w.pm_per_year, 0);
  if w.pm_kind <> 'annual' or n < 1 then return 0; end if;
  -- ปีละ n รอบ: รอบที่ i = วันเริ่ม + (i*12/n) เดือน ตลอดอายุประกัน
  for i in 1 .. ((greatest(coalesce(w.months, 12), 1) * n + 11) / 12) loop
    d := (w.start_date::date + make_interval(months => (i * 12) / n))::date;
    exit when d > w.end_date::date;
    insert into public.pm_rounds (warranty_id, machine_id, customer_id, round_no, rounds_total, due_date)
    values (p_warranty, w.machine_id, w.customer_id, i, (greatest(coalesce(w.months, 12), 1) * n + 11) / 12, d)
    on conflict (warranty_id, round_no) do nothing;
    if found then made := made + 1; end if;
  end loop;
  return made;
end $$;

create or replace function public.pm_move_stage(p_round uuid, p_stage text, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare r public.pm_rounds;
begin
  if not public.app_can('warranty.edit') then raise exception 'ไม่มีสิทธิ์' using errcode = '42501'; end if;
  if p_stage not in ('due', 'informed', 'booked', 'visiting', 'report', 'done', 'cancelled') then raise exception 'ไม่รู้จักขั้น'; end if;
  if p_stage = 'cancelled' and nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'ต้องใส่เหตุผลที่ยกเลิก'; end if;
  select * into r from public.pm_rounds where id = p_round and deleted_at is null for update;
  if not found then raise exception 'ไม่พบรอบ PM'; end if;
  if r.stage = p_stage then return; end if;
  update public.pm_rounds set stage = p_stage,
    cancel_reason = case when p_stage = 'cancelled' then trim(p_note) else null end,
    stage_log = stage_log || jsonb_build_object('at', now(), 'from', r.stage, 'to', p_stage, 'by', auth.uid(), 'by_name', public.app_my_name(), 'note', coalesce(p_note, '')),
    updated_at = now()
  where id = p_round;
end $$;

-- บันทึกการแจ้งลูกค้า: accept = ลูกค้ารับทราบ (ใส่วันนัดได้) → booked / postpone = เลื่อน (วันใหม่) / unreachable = ติดต่อไม่ได้
create or replace function public.pm_log_contact(p_round uuid, p_role text, p_channel text, p_result text, p_new_date date default null, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare r public.pm_rounds; ns text;
begin
  if not public.app_can('warranty.edit') then raise exception 'ไม่มีสิทธิ์' using errcode = '42501'; end if;
  select * into r from public.pm_rounds where id = p_round and deleted_at is null for update;
  if not found then raise exception 'ไม่พบรอบ PM'; end if;
  if p_result = 'postpone' and p_new_date is null then raise exception 'เลื่อน ต้องใส่วันใหม่'; end if;
  insert into public.pm_contacts (round_id, by_role, by_name, channel, result, new_date, note)
  values (p_round, case when p_role = 'sale' then 'sale' else 'admin' end, public.app_my_name(), p_channel, p_result, p_new_date, nullif(trim(coalesce(p_note, '')), ''));
  ns := case when p_result = 'accept' then 'booked' when r.stage = 'due' then 'informed' else r.stage end;
  update public.pm_rounds set
    stage = ns,
    due_date = case when p_result = 'postpone' then p_new_date else due_date end,
    appt_at = case when p_result = 'accept' and p_new_date is not null then p_new_date::timestamptz else appt_at end,
    stage_log = stage_log || jsonb_build_object('at', now(), 'from', r.stage, 'to', ns, 'by', auth.uid(), 'by_name', public.app_my_name(), 'note', 'แจ้งลูกค้า: ' || p_result),
    updated_at = now()
  where id = p_round;
end $$;

revoke all on function public.pm_generate(text), public.pm_move_stage(uuid, text, text), public.pm_log_contact(uuid, text, text, text, date, text) from public, anon;
grant execute on function public.pm_generate(text), public.pm_move_stage(uuid, text, text), public.pm_log_contact(uuid, text, text, text, date, text) to authenticated;

commit;

-- ตรวจผล: ควรได้ 2 ตารางใหม่ + 3 ฟังก์ชัน และใบประกันเดิมครบ
select count(*) as warranties_now from public.machine_warranties;
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pm\_%' order by 1;
