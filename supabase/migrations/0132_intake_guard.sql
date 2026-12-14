-- 0132 · Προστασία δημόσιων σημείων εισόδου & αυτοματισμών.
--  1) Όριο αιτημάτων ανά IP για τις δημόσιες φόρμες (contact, newsletter, book, inbound, meta-leads).
--  2) Κλείδωμα εργασιών cron ώστε η ίδια εργασία να μην τρέχει δύο φορές ταυτόχρονα.
--  3) Εύρεση υπάρχουσας επαφής από τηλέφωνο (ίδιο κλειδί με contact_match_keys, 0069).
-- Όλα καλούνται μόνο από τον server (service_role). Ο κώδικας λειτουργεί και πριν
-- εφαρμοστεί αυτό το αρχείο (fail-open), οπότε η σειρά deploy δεν έχει σημασία.

-- ── 1) Rate limit ───────────────────────────────────────────────────────────
create table if not exists public.public_rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  count int not null default 0
);
alter table public.public_rate_limits enable row level security;
-- Καμία policy: κανείς εκτός από service_role / definer functions δεν τη βλέπει.
revoke all on table public.public_rate_limits from public, anon, authenticated;

-- Μετράει ένα αίτημα για το κλειδί (π.χ. 'contact:<hash IP>'). true = επιτρέπεται.
-- Ατομικό upsert: νέο παράθυρο όταν το παλιό έληξε, αλλιώς +1.
create or replace function public.hit_rate_limit(p_key text, p_max int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  if p_key is null or length(p_key) > 200 or p_max < 1 or p_window_seconds < 1 then
    return true;
  end if;
  insert into public_rate_limits as r (key, window_start, count)
  values (p_key, now(), 1)
  on conflict (key) do update set
    window_start = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then now() else r.window_start end,
    count        = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then 1 else r.count + 1 end
  returning r.count into v_count;

  -- Περιστασιακό καθάρισμα παλιών γραμμών (≈1% των κλήσεων).
  if random() < 0.01 then
    delete from public_rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_count <= p_max;
end $$;
revoke all on function public.hit_rate_limit(text, int, int) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, int, int) to service_role;

-- ── 2) Κλείδωμα εργασιών (lease) ───────────────────────────────────────────
-- Σημείωση: pg_try_advisory_lock κρατιέται ανά σύνδεση βάσης· μέσω PostgREST κάθε
-- κλήση RPC πάει σε (πιθανώς) διαφορετική σύνδεση της δεξαμενής, οπότε το unlock
-- δεν θα έβρισκε το lock και αυτό θα έμενε «κολλημένο». Γι' αυτό lease με λήξη:
-- η advisory xact-lock χρησιμοποιείται μόνο για να είναι ατομική η απόκτηση.
create table if not exists public.job_locks (
  job text primary key,
  holder text not null,
  locked_until timestamptz not null,
  locked_at timestamptz not null default now()
);
alter table public.job_locks enable row level security;
revoke all on table public.job_locks from public, anon, authenticated;

create or replace function public.try_job_lock(p_job text, p_holder text default null, p_ttl_seconds int default 240)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_ok boolean;
begin
  if p_job is null or p_job !~ '^[a-z_]{2,40}$' then raise exception 'bad job'; end if;
  perform pg_advisory_xact_lock(hashtext('oramira_job:' || p_job));
  insert into job_locks as l (job, holder, locked_until, locked_at)
  values (p_job, coalesce(p_holder, gen_random_uuid()::text), now() + make_interval(secs => greatest(p_ttl_seconds, 10)), now())
  on conflict (job) do update set
    holder = excluded.holder, locked_until = excluded.locked_until, locked_at = excluded.locked_at
    where l.locked_until < now()
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;
revoke all on function public.try_job_lock(text, text, int) from public, anon, authenticated;
grant execute on function public.try_job_lock(text, text, int) to service_role;

-- Απελευθέρωση: μόνο από αυτόν που το κράτησε (αν δοθεί holder).
create or replace function public.release_job_lock(p_job text, p_holder text default null)
returns void language sql security definer set search_path = public as $$
  delete from job_locks where job = p_job and (p_holder is null or holder = p_holder);
$$;
revoke all on function public.release_job_lock(text, text) from public, anon, authenticated;
grant execute on function public.release_job_lock(text, text) to service_role;

-- ── 3) Επαφή από τηλέφωνο ──────────────────────────────────────────────────
-- Ίδιο κλειδί με contact_match_keys (τα 8 τελευταία ψηφία), και όταν και τα δύο
-- νούμερα έχουν περισσότερα ψηφία, συγκρίνονται έως τα 10 τελευταία.
create index if not exists contacts_phone_tail8_idx
  on public.contacts (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 8));

create or replace function public.find_contact_by_phone(p_phone text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_d text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); v_id uuid;
begin
  if length(v_d) < 8 then return null; end if;
  select c.id into v_id
    from contacts c,
         lateral (select regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') d) x
   where right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = right(v_d, 8)
     and length(x.d) >= 8
     and right(x.d, least(length(x.d), length(v_d), 10)) = right(v_d, least(length(x.d), length(v_d), 10))
     and c.anonymized_at is null
     and ('p:' || right(v_d, 8)) = any (contact_match_keys(null, c.phone, null))
   order by (c.email is not null and c.email not like '%@inbound.oramira') desc, c.created_at asc
   limit 1;
  return v_id;
end $$;
revoke all on function public.find_contact_by_phone(text) from public, anon, authenticated;
grant execute on function public.find_contact_by_phone(text) to service_role;
