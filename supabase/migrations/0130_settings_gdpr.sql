-- 0130_settings_gdpr.sql — ασφαλής αποθήκευση ρυθμίσεων + πληρέστερη διαγραφή GDPR
--
-- 1. Ρυθμίσεις: κάθε αποθήκευση αλλάζει ΜΟΝΟ το δικό της κομμάτι (slice) μέσα
--    στη βάση, ατομικά. Πριν, ο server διάβαζε όλο το JSON και το ξανάγραφε:
--    ένα σφάλμα ανάγνωσης έσβηνε όλες τις ρυθμίσεις και δύο ταυτόχρονες
--    αποθηκεύσεις έχαναν η μία την αλλαγή της άλλης. Το ίδιο για την «Αναίρεση».
--    Καλούνται μόνο από τον server (service role), μετά τον έλεγχο δικαιωμάτων.
-- 2. org_settings: ανάγνωση μόνο για το προσωπικό (is_staff()). Οι πελάτες
--    (portal) παίρνουν ό,τι χρειάζονται μέσω του server (service role).
-- 3. GDPR: η ανωνυμοποίηση σβήνει και τα πεδία που προστέθηκαν αργότερα
--    (όνομα/επώνυμο, ταυτότητα, διεύθυνση, φωτογραφία, σημειώσεις…), τον
--    φάκελο KYC, τα στιγμιότυπα ενοποίησης, σημειώσεις και ιστορικό με
--    προσωπικά στοιχεία, και το περιεχόμενο των email που στάλθηκαν.
-- Ασφαλές να τρέξει ξανά.

-- ── 1. Ατομική αποθήκευση ενός slice ─────────────────────────────────────────
-- data->p_slice := p_value, και data->'_prev'->p_slice := { value: <παλιά τιμή ή null>, at }
-- (ίδια μορφή με την «Αναίρεση» του app: undoOrgSlice / org_settings_undo_slice).
create or replace function public.org_settings_set_slice(p_slice text, p_value jsonb, p_actor uuid default null)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if p_slice is null or p_slice !~ '^[A-Za-z][A-Za-z0-9_]{0,40}$' then
    raise exception 'Άκυρη ενότητα ρυθμίσεων.';
  end if;
  insert into public.org_settings (id) values ('org') on conflict (id) do nothing;
  update public.org_settings s
     set data = coalesce(s.data, '{}'::jsonb)
              || jsonb_build_object(
                   p_slice, coalesce(p_value, 'null'::jsonb),
                   '_prev', (case when jsonb_typeof(s.data -> '_prev') = 'object' then s.data -> '_prev' else '{}'::jsonb end)
                            || jsonb_build_object(p_slice, jsonb_build_object(
                                 'value', coalesce(s.data -> p_slice, 'null'::jsonb),
                                 'at', to_jsonb(now()))) ),
         updated_at = now(),
         updated_by = coalesce(p_actor, s.updated_by)
   where s.id = 'org';
end;
$$;

-- «Αναίρεση»: βάζει πίσω την τιμή που αντικατέστησε η τελευταία αποθήκευση
-- (null = ήταν στις προεπιλογές → το slice αφαιρείται). Επιστρέφει false αν δεν
-- υπάρχει τίποτα για αναίρεση.
create or replace function public.org_settings_undo_slice(p_slice text, p_actor uuid default null)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare
  v_data jsonb;
  v_prev jsonb;
begin
  if p_slice is null or p_slice !~ '^[A-Za-z][A-Za-z0-9_]{0,40}$' then
    raise exception 'Άκυρη ενότητα ρυθμίσεων.';
  end if;
  select coalesce(data, '{}'::jsonb) into v_data from public.org_settings where id = 'org' for update;
  if not found or jsonb_typeof(v_data -> '_prev') is distinct from 'object' or not (v_data -> '_prev') ? p_slice then
    return false;
  end if;
  v_prev := v_data -> '_prev' -> p_slice -> 'value';
  v_data := jsonb_set(v_data, array['_prev'], (v_data -> '_prev') - p_slice);
  if v_prev is null or jsonb_typeof(v_prev) = 'null' then
    v_data := v_data - p_slice;
  else
    v_data := jsonb_set(v_data, array[p_slice], v_prev, true);
  end if;
  update public.org_settings set data = v_data, updated_at = now(), updated_by = coalesce(p_actor, updated_by) where id = 'org';
  return true;
end;
$$;

revoke all on function public.org_settings_set_slice(text, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.org_settings_undo_slice(text, uuid) from public, anon, authenticated;
grant execute on function public.org_settings_set_slice(text, jsonb, uuid) to service_role;
grant execute on function public.org_settings_undo_slice(text, uuid) to service_role;

-- ── 2. org_settings: ανάγνωση μόνο για το προσωπικό ──────────────────────────
drop policy if exists org_settings_read on public.org_settings;
create policy org_settings_read on public.org_settings
  for select to authenticated using (public.is_staff());

-- ── 3. GDPR: ανωνυμοποίηση μίας επαφής (ίδια υπογραφή με το 0057) ────────────
create or replace function public.anonymize_contact(p_contact uuid, p_actor uuid, p_mode text, p_reason text, p_years int)
returns void as $$
declare
  v_hold text;
  v_done timestamptz;
  v_set text := '';
  v_tag text := '[διαγράφηκε — GDPR]';
  v_leads uuid[];
  c record;
begin
  if p_mode not in ('request', 'retention') then raise exception 'Άγνωστος τρόπος διαγραφής.'; end if;
  select anonymized_at into v_done from public.contacts where id = p_contact for update;
  if not found then raise exception 'Η επαφή δεν βρέθηκε.'; end if;
  if v_done is not null then raise exception 'Η επαφή έχει ήδη διαγραφεί.'; end if;
  -- Νόμιμη υποχρέωση διατήρησης (συμβόλαιο / τιμολόγιο / επαληθευμένο AML μέσα
  -- στα χρόνια, ενεργή κράτηση, ιδιοκτήτης, λογαριασμός) → καμία διαγραφή.
  v_hold := public.gdpr_legal_hold(p_contact, p_years);
  if v_hold is not null then raise exception '%', v_hold; end if;

  select coalesce(array_agg(id), '{}') into v_leads from public.leads where contact_id = p_contact;

  -- contacts: μόνο οι στήλες που υπάρχουν
  for c in select * from (values
      ('email', format('%L', 'deleted-' || p_contact || '@anonymized.invalid')),
      ('full_name', quote_literal('Διαγραμμένη επαφή')),
      ('first_name', 'null'), ('last_name', 'null'), ('gender', 'null'), ('date_of_birth', 'null'),
      ('id_number', 'null'), ('phone', 'null'), ('phone2', 'null'), ('fax', 'null'),
      ('address', 'null'), ('city', 'null'), ('postcode', 'null'), ('country', 'null'),
      ('profession', 'null'), ('company', 'null'), ('photo_path', 'null'), ('notes', 'null'),
      ('nationality', 'null'), ('buyer_type', 'null'), ('preferred_language', 'null'),
      ('best_time', 'null'), ('best_time_note', 'null'),
      ('communication_preference', 'null'), ('nurture_style', 'null'),
      ('tags', '''{}'''), ('groups', '''{}'''), ('custom_fields', '''{}''::jsonb'),
      ('is_newsletter_subscriber', 'false'), ('marketing_opt_in', 'false'), ('marketing_opt_in_at', 'null'),
      ('receive_sms', 'false'), ('receive_email', 'false'), ('receive_push', 'false'),
      ('consent_text', 'null'), ('anonymized_at', 'now()'), ('updated_at', 'now()')
    ) as t(col, expr) loop
    if public._gdpr_has('contacts', c.col) then
      v_set := v_set || case when v_set = '' then '' else ', ' end || format('%I = %s', c.col, c.expr);
    end if;
  end loop;
  execute format('update public.contacts set %s where id = $1', v_set) using p_contact;

  -- Ελεύθερα κείμενα που μπορεί να περιέχουν προσωπικά στοιχεία
  for c in select * from (values
      ('leads', 'contact_id', 'message'), ('leads', 'contact_id', 'ai_summary'),
      ('leads', 'contact_id', 'ai_score_reasoning'), ('leads', 'contact_id', 'ai_next_steps'),
      ('leads', 'contact_id', 'timeline_to_buy'), ('leads', 'contact_id', 'lost_note'),
      ('buyers', 'contact_id', 'notes'), ('investors', 'contact_id', 'notes'),
      ('follow_up_tasks', 'contact_id', 'note'), ('viewings', 'contact_id', 'notes'),
      ('contact_communications', 'contact_id', 'body'), ('contact_communications', 'contact_id', 'error')
    ) as t(tbl, key, col) loop
    if public._gdpr_has(c.tbl, c.col) and public._gdpr_has(c.tbl, c.key) then
      execute format('update public.%I set %I = null where %I = $1', c.tbl, c.col, c.key) using p_contact;
    end if;
  end loop;
  -- Καμία αυτόματη επικοινωνία πια: κλείνουν τα ανοιχτά leads και οι εργασίες.
  update public.leads set status = 'lost' where contact_id = p_contact and status::text not in ('won', 'lost');
  if public._gdpr_has('follow_up_tasks', 'is_done') then
    update public.follow_up_tasks set is_done = true where contact_id = p_contact and is_done is not true;
  end if;
  if public._gdpr_has('contact_communications', 'summary') then
    update public.contact_communications set summary = v_tag where contact_id = p_contact;
  end if;
  if public._gdpr_has('website_submissions') then
    update public.website_submissions
       set name = null, phone = null, message = null, budget = null, email = 'deleted@anonymized.invalid'
     where contact_id = p_contact;
  end if;
  if public._gdpr_has('newsletter_subscribers') then
    delete from public.newsletter_subscribers where contact_id = p_contact;
  end if;
  if public._gdpr_has('calendar_events', 'related_client_id') then
    update public.calendar_events set related_client_id = null where related_client_id = p_contact;
  end if;
  if public._gdpr_has('land_parcels', 'contact_id') then
    update public.land_parcels set contact_id = null where contact_id = p_contact;
  end if;

  -- Οικογένεια / συνεργάτες (όπως το gdpr_cleanup_contact_extras).
  if public._gdpr_has('contact_relations') then
    delete from public.contact_relations where contact_id = p_contact;
    update public.contact_relations
       set related_contact_id = null, related_name = 'Διαγραμμένη επαφή', related_phone = null, related_email = null
     where related_contact_id = p_contact;
    if public._gdpr_has('contact_relations', 'first_name') then
      update public.contact_relations set first_name = null, last_name = null
       where related_contact_id is null and related_name = 'Διαγραμμένη επαφή';
    end if;
  end if;

  -- KYC / AML: κρατείται μόνο όσο ισχύει νόμιμη διατήρηση (συμβόλαιο, τιμολόγιο,
  -- επαληθευμένος φάκελος μέσα στα χρόνια). Τότε όμως το gdpr_legal_hold πιο
  -- πάνω έχει ήδη σταματήσει τη διαγραφή — άρα εδώ ο φάκελος σβήνεται.
  if public._gdpr_has('contact_kyc') then
    delete from public.contact_kyc where contact_id = p_contact;
  end if;

  -- Στιγμιότυπα ενοποίησης (merge) με στοιχεία της επαφής.
  if public._gdpr_has('contact_merges') then
    delete from public.contact_merges where kept_id = p_contact;
    update public.contact_merges set dropped_snapshot = jsonb_build_object('erased', 'gdpr')
     where dropped_id = p_contact or dropped_snapshot::text like '%' || p_contact::text || '%';
  end if;
  if public._gdpr_has('contact_duplicate_dismissals') then
    delete from public.contact_duplicate_dismissals where a = p_contact or b = p_contact;
  end if;

  -- Σημειώσεις της επαφής και των leads της.
  if public._gdpr_has('notes', 'entity_id') then
    delete from public.notes
     where (entity_type = 'contact' and entity_id = p_contact)
        or (entity_type = 'lead' and entity_id = any(v_leads));
  end if;

  -- Ιστορικό ενεργειών: κρατάμε ότι έγινε κάτι, όχι τα στοιχεία.
  if public._gdpr_has('activity_log', 'metadata') then
    update public.activity_log set metadata = jsonb_build_object('erased', 'gdpr')
     where ((entity_type = 'contact' and entity_id = p_contact)
         or (entity_type = 'lead' and entity_id = any(v_leads))
         or metadata::text like '%' || p_contact::text || '%')
       and metadata is distinct from jsonb_build_object('erased', 'gdpr');
  end if;

  -- Email / μηνύματα που στάλθηκαν (παραλήπτης + κείμενο).
  if public._gdpr_has('notification_events', 'payload') then
    update public.notification_events set payload = jsonb_build_object('erased', 'gdpr'), recipient = 'deleted@anonymized.invalid'
     where (entity_type = 'contact' and entity_id = p_contact)
        or (entity_type = 'lead' and entity_id = any(v_leads))
        or payload::text like '%' || p_contact::text || '%';
  end if;

  insert into public.gdpr_erasures (contact_id, mode, reason, erased_by)
  values (p_contact, p_mode, left(nullif(trim(coalesce(p_reason, '')), ''), 500), p_actor);
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.anonymize_contact(uuid, uuid, text, text, int) from public, anon, authenticated;
grant execute on function public.anonymize_contact(uuid, uuid, text, text, int) to service_role;

notify pgrst, 'reload schema';
