-- Έλεγχος ασφαλείας (agents, 13/12/2026): η βάση έβλεπε όλους τους εσωτερικούς
-- ρόλους ως ισότιμο «προσωπικό». Κλείνουμε τα κρίσιμα:
--   1. ανενεργός χρήστης = κανένας ρόλος (χάνει πρόσβαση στη βάση αμέσως)
--   2. ρόλος / δικαιώματα / ενεργός μόνο από admin (όχι «γίνομαι admin μόνος μου»)
--   3. προσκλήσεις μόνο για admin (μαζί με τα στοιχεία onboarding)
--   4. έγγραφα και αρχεία HR μόνο για HR (admin, management) και τον ίδιο τον υπάλληλο

-- 1 ---------------------------------------------------------------------------
create or replace function public.current_app_role()
returns user_role language sql stable security definer set search_path = public, extensions as $$
  select role from profiles where id = auth.uid() and coalesce(is_active, true);
$$;

-- 2 ---------------------------------------------------------------------------
drop policy if exists profiles_staff_all on profiles;
drop policy if exists profiles_staff_read on profiles;
drop policy if exists profiles_admin_write on profiles;
drop policy if exists profiles_hr_update on profiles;
create policy profiles_staff_read on profiles for select using (is_staff());
create policy profiles_admin_write on profiles for all
  using (current_app_role() = 'admin') with check (current_app_role() = 'admin');
-- HR (management) ενημερώνει στοιχεία εργασίας/μισθοδοσίας· ο φύλακας πιο κάτω
-- απαγορεύει ρόλο, δικαιώματα και ενεργοποίηση.
create policy profiles_hr_update on profiles for update
  using (is_hr_manager()) with check (is_hr_manager());

create or replace function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Server (service role) και εργασίες της βάσης (χωρίς χρήστη) περνούν.
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if current_app_role() = 'admin' then return new; end if;
  if new.role is distinct from old.role
     or new.custom_role is distinct from old.custom_role
     or new.permissions is distinct from old.permissions
     or new.module_access is distinct from old.module_access
     or new.is_active is distinct from old.is_active
     or new.must_change_password is distinct from old.must_change_password
     or new.contact_id is distinct from old.contact_id
     or new.contractor_id is distinct from old.contractor_id then
    raise exception 'Μόνο ο διαχειριστής αλλάζει ρόλο, δικαιώματα ή ενεργοποίηση χρήστη.';
  end if;
  -- Κανείς (εκτός admin) δεν αλλάζει τον δικό του μισθό.
  if new.id = auth.uid() and (new.agreed_salary is distinct from old.agreed_salary
     or new.commission_pct is distinct from old.commission_pct
     or new.bonus_structure is distinct from old.bonus_structure) then
    raise exception 'Δεν μπορείτε να αλλάξετε τον δικό σας μισθό.';
  end if;
  return new;
end; $$;
drop trigger if exists profiles_guard on profiles;
create trigger profiles_guard before update on profiles for each row execute function public.profiles_guard();

-- 3 ---------------------------------------------------------------------------
drop policy if exists invites_staff_all on invites;
drop policy if exists invites_admin_all on invites;
create policy invites_admin_all on invites for all
  using (current_app_role() = 'admin') with check (current_app_role() = 'admin');

-- 4 ---------------------------------------------------------------------------
drop policy if exists documents_staff_all on documents;
create policy documents_staff_all on documents for all
  using (is_staff() and (entity_type is distinct from 'profile' or is_hr_manager()))
  with check (is_staff() and (entity_type is distinct from 'profile' or is_hr_manager()));

-- Αρχεία στο bucket «contracts» που ανήκουν σε υπαλλήλους: hr/…, invites/…
-- και συμβάσεις εργασίας (<profile id>/…).
create or replace function public.is_hr_object(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_bucket = 'contracts' and (
    p_name like 'hr/%' or p_name like 'invites/%'
    or exists (select 1 from profiles p where p.id::text = split_part(p_name, '/', 1))
  );
$$;
revoke execute on function public.is_hr_object(text, text) from public, anon;

drop policy if exists storage_staff_all on storage.objects;
create policy storage_staff_all on storage.objects for all
  using (bucket_id in ('project-media', 'contracts', 'defect-reports', 'investor-documents', 'contractor-invoices')
         and is_staff() and (not public.is_hr_object(bucket_id, name) or is_hr_manager()))
  with check (bucket_id in ('project-media', 'contracts', 'defect-reports', 'investor-documents', 'contractor-invoices')
         and is_staff() and (not public.is_hr_object(bucket_id, name) or is_hr_manager()));
