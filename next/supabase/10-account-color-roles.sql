-- I-MODE System (ระบบใหม่) · 10 ใครเปลี่ยนสีประจำบัญชีได้ (2026-12-15)
-- ต้องรัน 05-account-color.sql มาก่อน · รันซ้ำได้ ไม่กระทบข้อมูลเดิม
-- เปลี่ยนสีได้เฉพาะ 5 บทบาท: Dev, CEO, Admin, Service Manager, Technical Lead (บทบาทหลักหรือบทบาทเพิ่มเติม)
-- p_tech รับได้ทั้ง technician_id (หน้าปฏิทิน/ทีมงานเดิม) และ id ของบัญชี (หน้า ตั้งค่า > บัญชีและสิทธิ์)
create or replace function public.account_set_color(p_tech text, p_color text)
returns void language plpgsql security definer set search_path = public, pg_catalog as $$
begin
  if not (coalesce(public.app_my_roles(), '{}') && array['Dev','CEO','Admin','Service Manager','Technical Lead']::text[]) then
    raise exception 'เปลี่ยนสีได้เฉพาะ Dev / CEO / Admin / Service Manager / Technical Lead';
  end if;
  if p_color is null or p_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'รูปแบบสีไม่ถูกต้อง'; end if;
  update public.profiles set color = lower(p_color), updated_at = now()
   where technician_id = p_tech or id::text = p_tech;
  if not found then raise exception 'ไม่พบบัญชีนี้ (ช่างคนนี้ยังไม่มีบัญชีผูกอยู่)'; end if;
end $$;
revoke all on function public.account_set_color(text, text) from public, anon;
grant execute on function public.account_set_color(text, text) to authenticated;
