-- 0133_money_fixes.sql — Τιμολόγια σε ώρα Κύπρου + χρονολογική αρίθμηση.
--
-- 1. issue_document: όταν δεν δίνεται ημερομηνία, «σήμερα» είναι η ημερομηνία
--    Κύπρου (Europe/Nicosia), όχι η UTC current_date του server (00:00–02:59
--    ώρα Κύπρου έβγαινε η χθεσινή μέρα).
-- 2. issue_document: απορρίπτει ημερομηνία έκδοσης πριν από το τελευταίο
--    εκδοθέν παραστατικό της ίδιας σειράς (τιμολόγια / αποδείξεις / πιστωτικά),
--    ώστε οι αριθμοί να είναι πάντα σε χρονολογική σειρά.
-- 3. Προεπιλογή invoices.issue_date = ημερομηνία Κύπρου.
--
-- Η συνάρτηση είναι αντίγραφο της 0056 με αλλαγές ΜΟΝΟ στα σημεία «0133».
-- Ασφαλές να τρέξει ξανά.

alter table public.invoices alter column issue_date set default ((now() at time zone 'Europe/Nicosia')::date);

create or replace function public.issue_document(p_kind text, p_doc jsonb, p_actor uuid)
returns public.invoices as $$
declare
  s public.document_series;
  orig public.invoices;
  -- 0133: «σήμερα» = ημερομηνία Κύπρου (ο server της βάσης τρέχει σε UTC).
  v_date date := coalesce(nullif(p_doc->>'issue_date', '')::date, (now() at time zone 'Europe/Nicosia')::date);
  v_last date;
  v_lines jsonb := coalesce(p_doc->'lines', '[]'::jsonb);
  v_clean jsonb := '[]'::jsonb;
  ln jsonb;
  v_qty numeric; v_price numeric; v_rate numeric; v_net numeric; v_vat numeric;
  v_net_total numeric := 0; v_vat_total numeric := 0;
  v_breakdown jsonb;
  v_related uuid := nullif(p_doc->>'related_id', '')::uuid;
  v_already numeric; v_paid numeric;
  v_number text;
  r public.invoices;
begin
  if p_kind not in ('invoice', 'receipt', 'credit_note') then
    raise exception 'Άγνωστο είδος παραστατικού.';
  end if;

  if v_related is not null then
    if p_kind = 'invoice' then raise exception 'Ένα τιμολόγιο δεν αφορά άλλο τιμολόγιο.'; end if;
    select * into orig from public.invoices where id = v_related for update;
    if orig.id is null or orig.kind <> 'invoice' then
      raise exception 'Το σχετικό τιμολόγιο δεν βρέθηκε.';
    end if;
  elsif p_kind = 'credit_note' then
    raise exception 'Το πιστωτικό πρέπει να αφορά ένα τιμολόγιο.';
  end if;

  -- Πιστωτικό χωρίς γραμμές: ολική πίστωση (μόνο αν δεν υπάρχει άλλη πίστωση).
  if p_kind = 'credit_note' and jsonb_array_length(v_lines) = 0 then
    select coalesce(sum(total), 0) into v_already from public.invoices where related_id = orig.id and kind = 'credit_note';
    if v_already > 0 then
      raise exception 'Το τιμολόγιο έχει ήδη πιστωθεί (εν μέρει ή ολικά). Για νέο πιστωτικό δώστε τις γραμμές του.';
    end if;
    v_lines := orig.lines;
  end if;

  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    raise exception 'Προσθέστε τουλάχιστον μία γραμμή.';
  end if;
  if jsonb_array_length(v_lines) > 100 then
    raise exception 'Έως 100 γραμμές ανά παραστατικό.';
  end if;

  for ln in select * from jsonb_array_elements(v_lines) loop
    v_qty := coalesce(nullif(ln->>'qty', '')::numeric, 1);
    v_price := coalesce(nullif(ln->>'unit_price', '')::numeric, 0);
    v_rate := coalesce(nullif(ln->>'vat_rate', '')::numeric, 0);
    if coalesce(trim(ln->>'description'), '') = '' then raise exception 'Κάθε γραμμή χρειάζεται περιγραφή.'; end if;
    if v_qty <= 0 then raise exception 'Η ποσότητα πρέπει να είναι πάνω από 0.'; end if;
    if v_price < 0 then raise exception 'Η τιμή δεν μπορεί να είναι αρνητική. Για μείωση εκδώστε πιστωτικό.'; end if;
    if v_rate < 0 or v_rate > 100 then raise exception 'Μη έγκυρος συντελεστής ΦΠΑ.'; end if;
    v_net := round(v_qty * v_price, 2);
    v_vat := round(v_net * v_rate / 100, 2);
    v_net_total := v_net_total + v_net;
    v_vat_total := v_vat_total + v_vat;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'description', left(trim(ln->>'description'), 500), 'qty', v_qty, 'unit_price', v_price,
      'vat_rate', v_rate, 'net', v_net, 'vat', v_vat));
  end loop;

  if v_net_total + v_vat_total <= 0 then
    raise exception 'Το σύνολο πρέπει να είναι πάνω από 0.';
  end if;

  if p_kind = 'credit_note' then
    select coalesce(sum(total), 0) into v_already from public.invoices where related_id = orig.id and kind = 'credit_note';
    if v_already + v_net_total + v_vat_total > orig.total + 0.005 then
      raise exception 'Το πιστωτικό ξεπερνά το υπόλοιπο του τιμολογίου (€%).', orig.total - v_already;
    end if;
  elsif p_kind = 'receipt' and v_related is not null then
    select coalesce(sum(total) filter (where kind = 'credit_note'), 0), coalesce(sum(total) filter (where kind = 'receipt'), 0)
      into v_already, v_paid
      from public.invoices where related_id = orig.id;
    if v_paid + v_net_total + v_vat_total > orig.total - v_already + 0.005 then
      raise exception 'Η είσπραξη ξεπερνά το υπόλοιπο του τιμολογίου (€%).', orig.total - v_already - v_paid;
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('rate', rate, 'net', net, 'vat', vat) order by rate desc), '[]'::jsonb)
    into v_breakdown
    from (
      select (x->>'vat_rate')::numeric as rate, sum((x->>'net')::numeric) as net, sum((x->>'vat')::numeric) as vat
      from jsonb_array_elements(v_clean) x group by 1
    ) b;

  -- Κλείδωμα της σειράς: κανείς άλλος δεν παίρνει αριθμό μέχρι να τελειώσει
  -- αυτή η συναλλαγή. Αν αποτύχει, η αύξηση αναιρείται μαζί της.
  select * into s from public.document_series where key = p_kind for update;
  if s.key is null then raise exception 'Λείπει η σειρά αρίθμησης.'; end if;
  -- 0133: η αρίθμηση ακολουθεί τη χρονολογική σειρά — όχι ημερομηνία πριν από το
  -- τελευταίο εκδοθέν παραστατικό της ίδιας σειράς (ελέγχεται με τη σειρά κλειδωμένη).
  select max(issue_date) into v_last from public.invoices where kind = p_kind;
  if v_last is not null and v_date < v_last then
    raise exception 'Η ημερομηνία έκδοσης (%) δεν μπορεί να είναι πριν από το τελευταίο παραστατικό της σειράς (%).', to_char(v_date, 'DD/MM/YYYY'), to_char(v_last, 'DD/MM/YYYY');
  end if;
  v_number := replace(s.prefix, '{YYYY}', to_char(v_date, 'YYYY')) || lpad(s.next_number::text, 4, '0');

  if coalesce(nullif(trim(p_doc->>'customer_name'), ''), orig.customer_name, '') = '' then
    raise exception 'Συμπληρώστε το όνομα του πελάτη.';
  end if;

  insert into public.invoices (
    kind, number, seq, issue_date, due_date, contact_id, customer_name, customer_email,
    customer_address, customer_vat_no, project_id, unit_id, related_id, lines, vat_breakdown,
    net_total, vat_total, total, payment_method, notes, created_by
  ) values (
    p_kind, v_number, s.next_number, v_date, nullif(p_doc->>'due_date', '')::date,
    coalesce(nullif(p_doc->>'contact_id', '')::uuid, orig.contact_id),
    coalesce(nullif(trim(p_doc->>'customer_name'), ''), orig.customer_name),
    coalesce(nullif(trim(p_doc->>'customer_email'), ''), orig.customer_email),
    coalesce(nullif(trim(p_doc->>'customer_address'), ''), orig.customer_address),
    coalesce(nullif(trim(p_doc->>'customer_vat_no'), ''), orig.customer_vat_no),
    coalesce(nullif(p_doc->>'project_id', '')::uuid, orig.project_id),
    coalesce(nullif(p_doc->>'unit_id', '')::uuid, orig.unit_id),
    v_related, v_clean, v_breakdown, v_net_total, v_vat_total, v_net_total + v_vat_total,
    nullif(trim(p_doc->>'payment_method'), ''), nullif(trim(p_doc->>'notes'), ''), p_actor
  ) returning * into r;

  update public.document_series set next_number = next_number + 1, updated_at = now() where key = p_kind;

  if v_related is not null then perform public.refresh_invoice_status(v_related); end if;
  return r;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.issue_document(text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.issue_document(text, jsonb, uuid) to service_role;
