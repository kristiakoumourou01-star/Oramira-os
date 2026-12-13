-- 0127 — Κρατήσεις: ακεραιότητα.
-- (1) Μία μόνο ενεργή κράτηση ανά μονάδα (δεν γίνεται διπλή κράτηση ούτε σε ταυτόχρονα κλικ).
-- (2) Η αυτόματη λήξη κρατήσεων:
--     • ελευθερώνει μόνο μονάδες που είναι ακόμα κρατημένες για τον ΙΔΙΟ αγοραστή,
--     • ακυρώνει τις εκκρεμείς προμήθειες των κρατήσεων που έληξαν (και όσες είναι σε
--       ΠΡΟΧΕΙΡΟ εκκαθαριστικό — αποδεσμεύονται· τα εγκεκριμένα/πληρωμένα δεν αγγίζονται),
--     • επιστρέφει τα σχετικά leads από «Κράτηση» σε «Διαπραγμάτευση».
--
-- ΠΡΙΝ την εφαρμογή: βεβαιωθείτε ότι δεν υπάρχουν ήδη δύο ενεργές κρατήσεις για την ίδια
-- μονάδα, αλλιώς το (1) αποτυγχάνει:
--   select unit_id, count(*) from reservations where status = 'active' group by unit_id having count(*) > 1;

-- (1)
create unique index if not exists reservations_one_active_per_unit
  on reservations (unit_id) where status = 'active';

-- (2)
create or replace function public.expire_stale_reservations() returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_released int := 0;
  v_ids uuid[];
  v_units uuid[];
  v_buyers uuid[];
begin
  with lapsed as (
    update reservations r
      set status = 'expired', expired_at = now()
      where r.status = 'active'
        and r.deposit_paid = false
        and r.expires_at is not null
        and r.expires_at < now()
      returning r.id, r.unit_id, r.buyer_contact_id
  )
  select array_agg(id), array_agg(unit_id), array_agg(buyer_contact_id)
    into v_ids, v_units, v_buyers
    from lapsed;

  if v_ids is null then
    return 0;
  end if;

  -- Μονάδες: μόνο αν είναι ακόμα κρατημένες για τον ίδιο αγοραστή.
  update units u
    set status = 'available', buyer_contact_id = null, updated_at = now()
    from unnest(v_ids, v_units, v_buyers) as l(id, unit_id, buyer_contact_id)
    where u.id = l.unit_id
      and u.status = 'reserved'
      and u.buyer_contact_id = l.buyer_contact_id;
  get diagnostics v_released = row_count;

  -- Leads: πρώτα αυτά που είναι δεμένα με την προμήθεια της κράτησης, αλλιώς τα
  -- 'reserved' leads του αγοραστή — και μόνο αν ο αγοραστής δεν έχει άλλη ενεργή κράτηση.
  -- (Διαβάζονται πριν ακυρωθούν οι προμήθειες.)
  update leads ld
    set status = 'negotiating', stage_entered_at = now(), updated_at = now()
    from unnest(v_ids, v_units, v_buyers) as l(id, unit_id, buyer_contact_id)
    where ld.status = 'reserved'
      and not exists (
        select 1 from reservations r2
        where r2.buyer_contact_id = l.buyer_contact_id and r2.status = 'active'
      )
      and (
        ld.id in (
          select c.lead_id from commissions c
          where c.reservation_id = l.id and c.lead_id is not null and c.status = 'pending'
        )
        or (
          ld.contact_id = l.buyer_contact_id
          and not exists (
            select 1 from commissions c
            where c.reservation_id = l.id and c.lead_id is not null and c.status = 'pending'
          )
        )
      );

  -- Προμήθειες: εκκρεμείς, χωρίς εκκαθαριστικό ή σε πρόχειρο εκκαθαριστικό.
  -- (Το πρόχειρο εκκαθαριστικό πρέπει μετά να ξαναϋπολογιστεί από τη Μισθοδοσία.)
  update commissions c
    set status = 'cancelled', payslip_id = null
    from unnest(v_ids, v_units, v_buyers) as l(id, unit_id, buyer_contact_id)
    where c.reservation_id = l.id
      and c.status = 'pending'
      and (
        c.payslip_id is null
        or exists (select 1 from payslips p where p.id = c.payslip_id and p.status = 'draft')
      );

  return v_released;
end;
$$;

revoke execute on function public.expire_stale_reservations() from public, anon, authenticated;
grant execute on function public.expire_stale_reservations() to service_role;
