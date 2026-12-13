-- I-MODE System — QC & R&D module
-- 11-qc-everyone-approves-delete.sql — run AFTER 02a..10 and next/01-foundation. SAFE TO RE-RUN.
--
-- 2026-12-07 owner:
--  1) everyone who can open the QC page may approve QC (no more Head QC gate)
--  2) QC sheets get a delete button; only the account "apichat" and the Dev role may delete.
--     Delete = move to the trash (restorable, auto-purged after 30 days), any QC status, incl. Pass.
-- Turn (1) back off:  update public.qc_settings set value='false' where key='everyone_approves';
-- Change who may delete:  update public.qc_settings set value='["apichat","arm"]' where key='delete_users';

begin;

do $$
begin
  if to_regprocedure('public.qc_my_roles()') is null or to_regprocedure('public.app_soft_delete(text,text,text)') is null then
    raise exception 'ต้องรัน QC 02a..10 และ next/01-foundation ก่อน';
  end if;
end $$;

insert into public.qc_settings (key, value, note) values
  ('everyone_approves', 'true'::jsonb, 'true = ทุกคนที่เข้าหน้า QC ได้ (สิทธิ์ qc.view) อนุมัติ QC ได้'),
  ('delete_users', '["apichat"]'::jsonb, 'username ที่ลบ QC ได้ (นอกจากบทบาท Dev)')
  on conflict (key) do nothing;

-- (1) everyone with QC access counts as "head qc" for approving
create or replace function public.qc_my_roles()
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  p   public.profiles;
  out text[];
begin
  select * into p from public.profiles where id = auth.uid() and is_active;
  if not found then return '{}'::text[]; end if;
  out := public.qc_roles_of(p);
  if not ('head qc' = any(out)) and (
       (coalesce(public.qc_setting('everyone_approves'), 'false'::jsonb) = 'true'::jsonb and public.app_can('qc.view'))
    or (coalesce(public.qc_setting('admins_are_head'), 'false'::jsonb) = 'true'::jsonb
        and (out && array['dev', 'ceo', 'service manager', 'admin', 'admin / coordinator'] or public.is_admin()))
  ) then
    out := out || array['head qc'];
  end if;
  return out;
end $$;

-- (2) who may delete QC
create or replace function public.qc_can_delete()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.is_active
       and (lower(coalesce(p.role, '')) = 'dev'
            or lower(coalesce(p.username, '')) in (
                 select lower(x) from jsonb_array_elements_text(
                   case when jsonb_typeof(public.qc_setting('delete_users')) = 'array' then public.qc_setting('delete_users') else '[]'::jsonb end) x))
  )
$$;
revoke all on function public.qc_can_delete() from public, anon;
grant execute on function public.qc_can_delete() to authenticated;

-- trash functions: QC follows qc_can_delete(); other modules unchanged
create or replace function public.app_soft_delete(p_table text, p_id text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare m text := public.app_trash_module(p_table); n int;
begin
  if m is null then raise exception 'ตารางนี้ใช้ถังขยะไม่ได้: %', p_table; end if;
  if not (case when m = 'qc' then public.qc_can_delete() else public.app_can(m || '.delete') end) then
    raise exception 'ไม่มีสิทธิ์ลบ (%)', m || '.delete' using errcode = '42501'; end if;
  if trim(coalesce(p_reason, '')) = '' then raise exception 'ต้องใส่เหตุผลที่ลบ'; end if;
  execute format('update public.%I set deleted_at = now(), deleted_by = auth.uid(), deleted_by_name = $1, deleted_reason = $2
                   where id = $3 and deleted_at is null', p_table)
    using public.app_my_name(), trim(p_reason), p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'ไม่พบรายการ หรืออยู่ในถังขยะแล้ว'; end if;
end $$;

create or replace function public.app_restore(p_table text, p_id text)
returns void language plpgsql security definer set search_path = public as $$
declare m text := public.app_trash_module(p_table); n int;
begin
  if m is null then raise exception 'ตารางนี้ใช้ถังขยะไม่ได้: %', p_table; end if;
  if not (case when m = 'qc' then public.qc_can_delete() else public.app_can(m || '.delete') end) then
    raise exception 'ไม่มีสิทธิ์กู้คืน (%)', m || '.delete' using errcode = '42501'; end if;
  execute format('update public.%I set deleted_at = null, deleted_by = null, deleted_by_name = null, deleted_reason = null
                   where id = $1 and deleted_at is not null', p_table) using p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'ไม่พบรายการในถังขยะ'; end if;
end $$;

create or replace function public.app_trash()
returns table(tbl text, module text, id text, title text, deleted_at timestamptz, deleted_by_name text, deleted_reason text, purge_at timestamptz)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'service_cases', 'service', c.id, coalesce(c.ticket,'') || ' ' || coalesce(c.customer,''), c.deleted_at, c.deleted_by_name, c.deleted_reason, null::timestamptz
      from public.service_cases c where c.deleted_at is not null
    union all
    select 'quotations', 'quote', q.id, coalesce(q.id,'') || ' ' || coalesce(q.customer,''), q.deleted_at, q.deleted_by_name, q.deleted_reason, q.deleted_at + interval '30 days'
      from public.quotations q where q.deleted_at is not null
    union all
    select 'qc_records', 'qc', r.id, 'QC ' || coalesce(r.qc_no, r.id) || ' · ' || coalesce(r.status, ''), r.deleted_at, r.deleted_by_name, r.deleted_reason, r.deleted_at + interval '30 days'
      from public.qc_records r where r.deleted_at is not null
    union all
    select 'machines', 'machine', m.id, coalesce(m.name,'') || ' ' || coalesce(m."imodeSn", m.serial, ''), m.deleted_at, m.deleted_by_name, m.deleted_reason, m.deleted_at + interval '30 days'
      from public.machines m where m.deleted_at is not null
    union all
    select 'customers', 'customer', cu.id, cu.name, cu.deleted_at, cu.deleted_by_name, cu.deleted_reason, cu.deleted_at + interval '30 days'
      from public.customers cu where cu.deleted_at is not null
  ) x(tbl, module, id, title, deleted_at, deleted_by_name, deleted_reason, purge_at)
  where case when x.module = 'qc' then public.qc_can_delete() else public.app_can(x.module || '.delete') end
  order by x.deleted_at desc
$$;

commit;

-- Check: expect  true | true | 1 | ["apichat"]
select (select value::text from public.qc_settings where key = 'everyone_approves') as everyone_approves,
       to_regprocedure('public.qc_can_delete()') is not null as can_delete_fn,
       (select count(*) from public.qc_settings where key = 'delete_users') as delete_users_row,
       (select value::text from public.qc_settings where key = 'delete_users') as delete_users;
