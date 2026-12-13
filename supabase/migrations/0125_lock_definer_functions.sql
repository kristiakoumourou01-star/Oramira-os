-- Έλεγχος ασφαλείας (Supabase advisors): λειτουργίες με δικαιώματα ιδιοκτήτη
-- που μπορούσε να καλέσει οποιοσδήποτε μέσω /rest/v1/rpc.

-- 1) find_or_create_contact: δημιουργούσε / έβρισκε επαφή με email χωρίς κανέναν
--    έλεγχο (ανώνυμα). Τώρα μόνο ο server (service role) ή μέλος της ομάδας.
create or replace function public.find_or_create_contact(p_email text, p_name text default null, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_staff() then
    raise exception 'not allowed';
  end if;
  select id into v_id from contacts where email = lower(trim(p_email));
  if v_id is null then
    insert into contacts (email, full_name, phone) values (lower(trim(p_email)), p_name, p_phone) returning id into v_id;
  else
    update contacts set full_name = coalesce(contacts.full_name, p_name), phone = coalesce(contacts.phone, p_phone), updated_at = now() where id = v_id;
  end if;
  return v_id;
end; $$;
revoke execute on function public.find_or_create_contact(text, text, text) from public, anon;
grant execute on function public.find_or_create_contact(text, text, text) to authenticated, service_role;

-- 2) Καλούνται μόνο από τον server (service role) ή από το χρονοπρογραμματισμένο job.
revoke execute on function public.accept_invite(text, uuid) from public, anon, authenticated;
grant execute on function public.accept_invite(text, uuid) to service_role;
revoke execute on function public.expire_stale_reservations() from public, anon, authenticated;
grant execute on function public.expire_stale_reservations() to service_role;

-- 3) Ενέργειες προσωπικού: όχι για ανώνυμους (έχουν ήδη έλεγχο ρόλου μέσα τους).
revoke execute on function public.merge_contacts(uuid, uuid) from public, anon;
revoke execute on function public.soft_delete_lead(uuid, text) from public, anon;
revoke execute on function public.restore_lead(uuid) from public, anon;
revoke execute on function public.set_contact_default_otp(uuid, text) from public, anon;
revoke execute on function public.contact_default_otp_status(uuid) from public, anon;
revoke execute on function public.benefit_track(uuid[], text) from public, anon;
revoke execute on function public.contractor_jobs() from public, anon;
revoke execute on function public.contractor_avg_rating() from public, anon;

-- 4) Σταθερό search_path σε όλες τις λειτουργίες που δεν είχαν (advisor 0011).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.prokind = 'f'
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set search_path = public, extensions', f.sig);
  end loop;
end $$;
