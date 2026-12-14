-- Έγγραφα έργου: οι πελάτες (αγοραστές, ιδιοκτήτες, επενδυτές) βλέπουν μόνο όσα
-- έχουν σημειωθεί «Ορατό στους πελάτες». Συμβάσεις, τιμολόγια και νομικά του
-- έργου (π.χ. σύμβαση εργολάβου, αγορά οικοπέδου) μένουν εσωτερικά.
alter table documents add column if not exists visible_to_customers boolean not null default false;

-- Τα υπάρχοντα: ορατά όσα δεν είναι εμπιστευτικής κατηγορίας.
update documents set visible_to_customers = true
 where entity_type = 'project' and coalesce(category::text, 'other') not in ('contract', 'invoice', 'legal', 'other');

drop policy if exists documents_external_read on documents;
create policy documents_external_read on documents for select using (
  (entity_type = 'unit' and (
     exists (select 1 from units u where u.id = documents.entity_id and (owns_unit_as_buyer(u.id) or owns_unit_as_homeowner(u.id)))
     or exists (select 1 from units u where u.id = documents.entity_id and investor_holds_unit(u.id))))
  or (entity_type = 'project' and (
     (visible_to_customers and (
        exists (select 1 from units u where u.project_id = documents.entity_id and (owns_unit_as_buyer(u.id) or owns_unit_as_homeowner(u.id)))
        or investor_holds_project(entity_id)))
     or contractor_assigned_to_project(entity_id)))
  or (entity_type = 'contract' and exists (select 1 from contracts c where c.id = documents.entity_id and c.buyer_contact_id = current_contact_id()))
  or (entity_type = 'ticket' and (
     exists (select 1 from maintenance_tickets t join homeowners h on h.id = t.homeowner_id where t.id = documents.entity_id and h.contact_id = current_contact_id())
     or contractor_assigned_to_ticket(entity_id)))
  or (entity_type = 'investor' and exists (select 1 from investors i where i.id = documents.entity_id and i.contact_id = current_contact_id()))
);
