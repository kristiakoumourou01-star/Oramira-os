-- Oramira OS — Migration 0131: ανάγνωση ≠ εγγραφή ανά ρόλο (RLS).
--
-- Μέχρι τώρα σχεδόν κάθε πίνακας είχε «<πίνακας>_staff_all FOR ALL USING (is_staff())»,
-- άρα Viewer / Finance / Construction μπορούσαν να γράψουν οτιδήποτε μέσω REST.
-- Εδώ:
--   1. public.can_write(module): ο πίνακας δικαιωμάτων της εφαρμογής (lib/permissions.ts
--      + lib/roles-shared.ts) μέσα στη βάση. Κάθε πίνακας παίρνει
--      <t>_staff_read (SELECT, όλο το προσωπικό) + <t>_staff_insert/update/delete
--      μόνο για όσους «Δημιουργούν & αλλάζουν» το αντίστοιχο module.
--      Ο Viewer δεν γράφει ποτέ (εκτός από τις δικές του Εργασίες).
--   2. activity_log: insert μόνο από προσωπικό, κανείς δεν αλλάζει / σβήνει (μόνο service role).
--   3. Leads ανά πωλητή: ο Sales βλέπει/αλλάζει μόνο τα δικά του + τα χωρίς υπεύθυνο
--      (ανάληψη, ίδια σημασία με το 0090). Admin / Manager όλα.
--   4. Μεταπώληση: homeowners.ended_at — ο παλιός ιδιοκτήτης κλείνει, ο νέος παίρνει νέα
--      γραμμή. Οι πολιτικές της πύλης ιδιοκτητών κοιτούν μόνο την τρέχουσα γραμμή.
--      owns_unit_as_buyer αγνοεί ακυρωμένα συμβόλαια και μεταβιβάσεις.
--      Μηνύματα πελατών: SELECT + INSERT, όχι UPDATE / DELETE.
--      Αιτήματα συντήρησης: ιδιοκτήτης / εργολάβος δεν αλλάζουν ιδιοκτήτη, μονάδα, εργολάβο.
--
-- Οι server actions με service-role client παρακάμπτουν το RLS· αυτό αφορά μόνο εγγραφές
-- με το session του χρήστη (createSupabaseServerClient).
-- Idempotent: κάθε policy γίνεται drop if exists πριν δημιουργηθεί.

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. can_write(module)
-- ═════════════════════════════════════════════════════════════════════════════
-- Σειρά (όπως στο lib/roles-shared resolveRole + lib/permissions effectiveCan):
--   admin → όλα · ο δικός του πίνακας (profiles.permissions) · ο πίνακας του custom
--   ρόλου · η προσαρμογή του βασικού ρόλου (org_settings.data.roles) · τα προεπιλεγμένα
--   + module_access (χειροκίνητη πρόσβαση από HR, δίνει view+edit).
-- Ειδικά "modules":
--   'any'     → οποιοσδήποτε εσωτερικός ρόλος εκτός Viewer (σημειώσεις, μηνύματα, έγγραφα)
--   'reports' → όποιος ΒΛΕΠΕΙ αναφορές (αποθηκευμένα πρότυπα αναφορών)
--   'deals'   → + Manager: οι ενέργειες του Deal Analyzer επιτρέπουν admin/sales/management.
create or replace function public.can_write(p_module text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_role   text;
  v_perm   jsonb;
  v_access jsonb;
  v_custom text;
  v_roles  jsonb;
  v_matrix jsonb;
  v_acts   jsonb;
  v_legacy boolean := false;
  v_need   text := case when p_module = 'reports' then 'view' else 'edit' end;
begin
  select p.role::text, p.permissions, p.module_access, p.custom_role
    into v_role, v_perm, v_access, v_custom
    from profiles p where p.id = auth.uid() and coalesce(p.is_active, true);

  if v_role is null then return false; end if;
  if v_role = 'admin' then return true; end if;
  if v_role not in ('sales', 'management', 'finance', 'construction', 'viewer') then return false; end if;
  -- Staff, ρόλοι, ρυθμίσεις: μόνο ο κάτοχος (admin).
  if p_module in ('users', 'settings') then return false; end if;
  -- Viewer: μόνο ανάγνωση (εκτός από τις προσωπικές του εργασίες).
  if v_role = 'viewer' then return p_module = 'tasks'; end if;
  if p_module = 'any' then return true; end if;
  -- Ενέργειες της εφαρμογής με λίστα ρόλων (requireRole) πέρα από τον πίνακα.
  if p_module = 'deals' and v_role = 'management' then return true; end if;

  if v_perm is not null and jsonb_typeof(v_perm) = 'object' then
    v_matrix := v_perm;
    v_legacy := coalesce(v_perm->>'_v', '') <> '2';
  else
    select s.data->'roles' into v_roles from org_settings s where s.id = 'org';
    if v_custom is not null and v_roles is not null then
      select c->'permissions' into v_matrix
        from jsonb_array_elements(case when jsonb_typeof(v_roles->'custom') = 'array' then v_roles->'custom' else '[]'::jsonb end) c
       where c->>'id' = v_custom and c->>'base' = v_role
       limit 1;
    end if;
    if v_matrix is null and v_roles is not null then
      v_matrix := v_roles->'system'->v_role->'permissions';
    end if;
    if v_matrix is not null then v_legacy := coalesce(v_roles->>'v', '') <> '2'; end if;
  end if;

  if v_matrix is not null and jsonb_typeof(v_matrix) = 'object' then
    v_acts := v_matrix->p_module;
    if p_module = 'reports' and v_acts is null then v_acts := v_matrix->'financials'; end if;
    -- Πίνακες πριν τον κατάλογο v2: οι νέες περιοχές συμπληρώνονται όπως πριν.
    if v_acts is null and v_legacy then
      if p_module in ('calendar', 'tasks') then return true; end if;
      if p_module = 'followups' then v_acts := v_matrix->'leads'; end if;
      if p_module = 'invoices' then v_acts := v_matrix->'financials'; end if;
    end if;
    return v_acts is not null and jsonb_typeof(v_acts) = 'array' and v_acts ? v_need;
  end if;

  -- Προεπιλογές (lib/permissions ROLE_PERMISSIONS: ό,τι έχει 'edit').
  return (case v_role
      when 'sales'        then p_module in ('calendar', 'tasks', 'leads', 'followups')
      when 'management'   then p_module in ('calendar', 'tasks', 'leads', 'followups', 'marketing', 'projects',
                                            'operations', 'hr', 'property', 'acquisitions', 'reports')
      when 'finance'      then p_module in ('calendar', 'tasks', 'financials', 'invoices', 'reports')
      when 'construction' then p_module in ('calendar', 'tasks', 'projects', 'maintenance', 'property')
      else false end)
    or (v_need = 'edit' and v_access is not null and jsonb_typeof(v_access) = 'array' and v_access ? p_module);
end $$;
revoke execute on function public.can_write(text) from public, anon;
grant execute on function public.can_write(text) to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- Βοηθός μόνο για αυτό το migration: χωρίζει «_staff_all» σε read + write.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function pg_temp.r3_split(p_table text, p_write text, p_update_extra text default null)
returns void language plpgsql as $$
declare
  r record;
  v_upd text := case when p_update_extra is null then p_write else '(' || p_write || ') or (' || p_update_extra || ')' end;
begin
  if to_regclass('public.' || quote_ident(p_table)) is null then
    raise notice '0131: ο πίνακας % δεν υπάρχει — παραλείπεται', p_table;
    return;
  end if;
  for r in select policyname from pg_policies
            where schemaname = 'public' and tablename = p_table and policyname like '%staff_all' loop
    execute format('drop policy if exists %I on public.%I', r.policyname, p_table);
  end loop;
  execute format('drop policy if exists %I on public.%I', p_table || '_staff_read', p_table);
  execute format('drop policy if exists %I on public.%I', p_table || '_staff_insert', p_table);
  execute format('drop policy if exists %I on public.%I', p_table || '_staff_update', p_table);
  execute format('drop policy if exists %I on public.%I', p_table || '_staff_delete', p_table);
  execute format('create policy %I on public.%I for select using (is_staff())', p_table || '_staff_read', p_table);
  execute format('create policy %I on public.%I for insert with check (%s)', p_table || '_staff_insert', p_table, p_write);
  execute format('create policy %I on public.%I for update using (%s) with check (%s)', p_table || '_staff_update', p_table, v_upd, v_upd);
  execute format('create policy %I on public.%I for delete using (%s)', p_table || '_staff_delete', p_table, p_write);
end $$;

-- ── Πελάτες / CRM ─────────────────────────────────────────────────────────────
select pg_temp.r3_split('contacts',               $w$can_write('leads') or can_write('property') or can_write('acquisitions') or can_write('marketing')$w$);
select pg_temp.r3_split('buyers',                 $w$can_write('leads') or can_write('projects') or can_write('property') or can_write('financials')$w$);
select pg_temp.r3_split('investors',              $w$can_write('leads') or can_write('financials')$w$);
select pg_temp.r3_split('contact_communications', $w$can_write('leads') or can_write('followups') or can_write('acquisitions')$w$);
-- Follow-ups: και ο υπεύθυνος (συγχρονισμός ημερολογίου Google → lib/calendar-feed).
select pg_temp.r3_split('follow_up_tasks',        $w$can_write('leads') or can_write('followups')$w$, $w$is_staff() and assigned_to = auth.uid()$w$);
select pg_temp.r3_split('website_submissions',    $w$can_write('leads') or can_write('marketing')$w$);
select pg_temp.r3_split('newsletter_subscribers', $w$can_write('marketing') or can_write('leads')$w$);
select pg_temp.r3_split('contact_relations',      $w$can_write('leads')$w$);
select pg_temp.r3_split('contact_kyc',            $w$can_write('leads') or can_write('financials')$w$);
select pg_temp.r3_split('contact_groups',         $w$can_write('leads') or can_write('marketing')$w$);
-- Προβολές: και ο agent της προβολής (συγχρονισμός ημερολογίου).
select pg_temp.r3_split('viewings',               $w$can_write('leads') or can_write('projects')$w$, $w$is_staff() and agent_id = auth.uid()$w$);
select pg_temp.r3_split('negotiations',           $w$can_write('leads')$w$);
select pg_temp.r3_split('property_selections',    $w$can_write('leads')$w$);
select pg_temp.r3_split('agencies',               $w$can_write('projects') or can_write('marketing')$w$);
select pg_temp.r3_split('agency_listings',        $w$can_write('projects') or can_write('marketing')$w$);
select pg_temp.r3_split('notes',                  $w$can_write('any')$w$);

drop policy if exists dup_dismiss_staff on public.contact_duplicate_dismissals;
select pg_temp.r3_split('contact_duplicate_dismissals', $w$can_write('leads')$w$);

do $$ begin
  if to_regclass('public.contact_events') is not null then
    drop policy if exists contact_events_staff_insert on public.contact_events;
    create policy contact_events_staff_insert on public.contact_events for insert with check (can_write('any'));
  end if;
  if to_regclass('public.institutional_memory') is not null then
    drop policy if exists institutional_memory_staff_write on public.institutional_memory;
    drop policy if exists institutional_memory_staff_update on public.institutional_memory;
    create policy institutional_memory_staff_write on public.institutional_memory for insert with check (can_write('any'));
    create policy institutional_memory_staff_update on public.institutional_memory for update using (can_write('any')) with check (can_write('any'));
  end if;
end $$;

-- ── Deal Analyzer / αγορές γης ───────────────────────────────────────────────
select pg_temp.r3_split('deals',            $w$can_write('deals') or can_write('acquisitions') or can_write('projects')$w$);
select pg_temp.r3_split('deal_scenarios',   $w$can_write('deals') or can_write('acquisitions')$w$);
select pg_temp.r3_split('land_parcels',     $w$can_write('acquisitions') or can_write('projects') or can_write('deals')$w$);
select pg_temp.r3_split('parcel_documents', $w$can_write('acquisitions')$w$);

-- ── Έργα / μονάδες ───────────────────────────────────────────────────────────
select pg_temp.r3_split('projects',              $w$can_write('projects') or can_write('property')$w$);
select pg_temp.r3_split('buildings',             $w$can_write('projects')$w$);
select pg_temp.r3_split('project_phases',        $w$can_write('projects')$w$);
select pg_temp.r3_split('project_milestones',    $w$can_write('projects')$w$);
select pg_temp.r3_split('project_team_contacts', $w$can_write('projects')$w$);
select pg_temp.r3_split('project_media',         $w$can_write('projects') or can_write('property')$w$);
select pg_temp.r3_split('unit_media',            $w$can_write('projects')$w$);
select pg_temp.r3_split('unit_import_batches',   $w$can_write('projects')$w$);
select pg_temp.r3_split('unit_price_history',    $w$can_write('projects')$w$);
select pg_temp.r3_split('price_lists',           $w$can_write('projects')$w$);
select pg_temp.r3_split('construction_updates',  $w$can_write('projects')$w$);
-- Μονάδες: και οι πωλήσεις (κράτηση / ακύρωση / συμβόλαιο αλλάζουν την κατάσταση της μονάδας).
select pg_temp.r3_split('units',                 $w$can_write('projects') or can_write('property') or can_write('leads')$w$);
select pg_temp.r3_split('announcements',         $w$can_write('marketing') or can_write('mobileapp') or can_write('projects')$w$);
select pg_temp.r3_split('handover_checklist_items', $w$can_write('projects') or can_write('property')$w$);

-- ── Πωλήσεις → συμβόλαια → πληρωμές ─────────────────────────────────────────
select pg_temp.r3_split('reservations',      $w$can_write('leads') or can_write('projects') or can_write('financials')$w$);
select pg_temp.r3_split('contracts',         $w$can_write('leads') or can_write('financials')$w$);
select pg_temp.r3_split('payment_schedules', $w$can_write('leads') or can_write('financials') or can_write('projects')$w$);
select pg_temp.r3_split('payments',          $w$can_write('leads') or can_write('financials')$w$);
select pg_temp.r3_split('investor_holdings', $w$can_write('financials') or can_write('leads')$w$);
select pg_temp.r3_split('investor_projections', $w$can_write('financials')$w$);
select pg_temp.r3_split('report_templates',  $w$can_write('reports') or can_write('financials')$w$);

-- ── Εργολάβοι / κατασκευή / συντήρηση ───────────────────────────────────────
select pg_temp.r3_split('contractors',                    $w$can_write('projects') or can_write('maintenance') or can_write('property')$w$);
select pg_temp.r3_split('contractor_project_assignments', $w$can_write('projects')$w$);
select pg_temp.r3_split('construction_tasks',             $w$can_write('projects') or can_write('maintenance')$w$);
select pg_temp.r3_split('contractor_performance_notes',   $w$can_write('projects') or can_write('maintenance')$w$);
select pg_temp.r3_split('contractor_invoices',            $w$can_write('invoices') or can_write('financials')$w$);
select pg_temp.r3_split('maintenance_tickets',            $w$can_write('maintenance') or can_write('property')$w$);
select pg_temp.r3_split('ticket_photos',                  $w$can_write('maintenance') or can_write('property')$w$);
select pg_temp.r3_split('ticket_updates',                 $w$can_write('maintenance') or can_write('property')$w$);
select pg_temp.r3_split('warranties',                     $w$can_write('maintenance') or can_write('property') or can_write('projects')$w$);
select pg_temp.r3_split('contractor_visits',              $w$can_write('maintenance') or can_write('property')$w$);
select pg_temp.r3_split('material_requests',              $w$can_write('maintenance') or can_write('property') or can_write('projects')$w$);
select pg_temp.r3_split('contractor_job_notes',           $w$can_write('maintenance') or can_write('property')$w$);

-- ── Property management ─────────────────────────────────────────────────────
select pg_temp.r3_split('homeowners',             $w$can_write('property') or can_write('projects')$w$);
select pg_temp.r3_split('unit_ownership_history', $w$can_write('property') or can_write('projects')$w$);
select pg_temp.r3_split('unit_tenancies',         $w$can_write('property')$w$);
select pg_temp.r3_split('unit_charges',           $w$can_write('property') or can_write('financials')$w$);

-- ── Marketing / αυτοματισμοί ────────────────────────────────────────────────
select pg_temp.r3_split('marketing_campaigns',        $w$can_write('marketing')$w$);
select pg_temp.r3_split('marketing_automations',      $w$can_write('marketing')$w$);
select pg_temp.r3_split('marketing_automation_sends', $w$can_write('marketing')$w$);
select pg_temp.r3_split('referral_codes',             $w$can_write('marketing')$w$);
select pg_temp.r3_split('referral_redemptions',       $w$can_write('marketing')$w$);
select pg_temp.r3_split('partner_benefits',           $w$can_write('marketing') or can_write('mobileapp')$w$);
select pg_temp.r3_split('message_templates',          $w$can_write('automation') or can_write('marketing')$w$);
select pg_temp.r3_split('automation_runs',            $w$can_write('automation')$w$);

-- ── Εργασίες / γενικά / ρυθμίσεις ───────────────────────────────────────────
select pg_temp.r3_split('tasks',               $w$can_write('tasks')$w$);
select pg_temp.r3_split('call_lists',          $w$can_write('tasks')$w$);
select pg_temp.r3_split('call_list_items',     $w$can_write('tasks')$w$);
select pg_temp.r3_split('notification_events', $w$can_write('any')$w$);
select pg_temp.r3_split('organizations',       $w$can_write('settings')$w$);
select pg_temp.r3_split('integrations',        $w$can_write('settings')$w$);

-- ── Έγγραφα (κρατά τον φράχτη HR του 0126) ──────────────────────────────────
drop policy if exists documents_staff_all on public.documents;
drop policy if exists documents_staff_read on public.documents;
drop policy if exists documents_staff_insert on public.documents;
drop policy if exists documents_staff_update on public.documents;
drop policy if exists documents_staff_delete on public.documents;
create policy documents_staff_read on public.documents for select
  using (is_staff() and (entity_type is distinct from 'profile' or is_hr_manager()));
create policy documents_staff_insert on public.documents for insert
  with check (can_write('any') and (entity_type is distinct from 'profile' or is_hr_manager()));
create policy documents_staff_update on public.documents for update
  using (can_write('any') and (entity_type is distinct from 'profile' or is_hr_manager()))
  with check (can_write('any') and (entity_type is distinct from 'profile' or is_hr_manager()));
create policy documents_staff_delete on public.documents for delete
  using (can_write('any') and (entity_type is distinct from 'profile' or is_hr_manager()));

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. activity_log: insert από προσωπικό, κανένα update / delete (μόνο service role)
-- ═════════════════════════════════════════════════════════════════════════════
drop policy if exists activity_staff_all on public.activity_log;
drop policy if exists activity_log_staff_read on public.activity_log;
drop policy if exists activity_log_staff_insert on public.activity_log;
create policy activity_log_staff_read on public.activity_log for select using (is_staff());
-- actor_id κενό: triggers της βάσης (on_lead_created κ.λπ.) που γράφουν χωρίς actor.
create policy activity_log_staff_insert on public.activity_log for insert
  with check (is_staff() and (actor_id is null or actor_id = auth.uid()));

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Leads ανά πωλητή
-- ═════════════════════════════════════════════════════════════════════════════
-- Το 0022 δεν εφαρμόστηκε ποτέ (current_role()), οπότε στη βάση έμεινε το leads_staff_all.
drop policy if exists leads_staff_all on public.leads;
drop policy if exists leads_managers_all on public.leads;
drop policy if exists leads_sales_own on public.leads;
drop policy if exists leads_viewer_read on public.leads;
drop policy if exists leads_staff_read on public.leads;
drop policy if exists leads_staff_insert on public.leads;
drop policy if exists leads_staff_update on public.leads;
drop policy if exists leads_staff_delete on public.leads;
drop policy if exists leads_sales_read_own on public.leads;
drop policy if exists leads_sales_insert on public.leads;
drop policy if exists leads_sales_update_own on public.leads;

-- Ανάγνωση: όλο το προσωπικό εκτός Sales (αναφορές Finance / Construction διαβάζουν leads).
create policy leads_staff_read on public.leads for select
  using (is_staff() and current_app_role() is distinct from 'sales');
-- Εγγραφή όλων: όποιος αλλάζει leads και ΔΕΝ είναι Sales (Admin, Manager, ή με ρητό δικαίωμα).
create policy leads_staff_insert on public.leads for insert
  with check (current_app_role() is distinct from 'sales' and can_write('leads'));
create policy leads_staff_update on public.leads for update
  using (current_app_role() is distinct from 'sales' and can_write('leads'))
  with check (current_app_role() is distinct from 'sales' and can_write('leads'));
create policy leads_staff_delete on public.leads for delete
  using (current_app_role() in ('admin', 'management'));
-- Sales: τα δικά του (+ τα χωρίς υπεύθυνο: leads_sales_unassigned_read / leads_sales_claim του 0090).
create policy leads_sales_read_own on public.leads for select
  using (current_app_role() = 'sales' and assigned_to = auth.uid());
create policy leads_sales_insert on public.leads for insert
  with check (current_app_role() = 'sales' and can_write('leads'));
-- Δεν δίνει lead σε άλλον: η νέα γραμμή πρέπει να μένει δική του.
create policy leads_sales_update_own on public.leads for update
  using (current_app_role() = 'sales' and assigned_to = auth.uid() and can_write('leads'))
  with check (current_app_role() = 'sales' and assigned_to = auth.uid());
-- Ίδια με το 0090 (επαναλαμβάνονται για να είναι σίγουρα στη βάση).
drop policy if exists leads_sales_unassigned_read on public.leads;
create policy leads_sales_unassigned_read on public.leads for select
  using (current_app_role() = 'sales' and assigned_to is null);
drop policy if exists leads_sales_claim on public.leads;
create policy leads_sales_claim on public.leads for update
  using (current_app_role() = 'sales' and assigned_to is null)
  with check (current_app_role() = 'sales' and assigned_to = auth.uid());

-- Ιστορικό ανάθεσης: το 0063 ξανάνοιξε το lead_assignments_staff_all.
drop policy if exists lead_assignments_staff_all on public.lead_assignments;
drop policy if exists lead_assignments_managers_all on public.lead_assignments;
drop policy if exists lead_assignments_sales_read on public.lead_assignments;
drop policy if exists lead_assignments_staff_read on public.lead_assignments;
drop policy if exists lead_assignments_managers_write on public.lead_assignments;
drop policy if exists lead_assignments_managers_update on public.lead_assignments;
drop policy if exists lead_assignments_managers_delete on public.lead_assignments;
create policy lead_assignments_staff_read on public.lead_assignments for select
  using (is_staff() and current_app_role() is distinct from 'sales');
create policy lead_assignments_sales_read on public.lead_assignments for select
  using (current_app_role() = 'sales' and exists (select 1 from leads l where l.id = lead_assignments.lead_id and l.assigned_to = auth.uid()));
create policy lead_assignments_managers_write on public.lead_assignments for insert
  with check (current_app_role() is distinct from 'sales' and can_write('leads'));
create policy lead_assignments_managers_update on public.lead_assignments for update
  using (current_app_role() in ('admin', 'management')) with check (current_app_role() in ('admin', 'management'));
create policy lead_assignments_managers_delete on public.lead_assignments for delete
  using (current_app_role() in ('admin', 'management'));
-- lead_assignments_sales_claim (0090) μένει: insert με assigned_to = assigned_by = ο ίδιος.

-- Triggers που γράφουν ιστορικό με τα δικαιώματα του χρήστη: γίνονται definer, ώστε
-- να μη μπλοκάρει την κύρια εγγραφή ένας πίνακας που ο χρήστης δεν γράφει.
do $$
declare f text;
begin
  foreach f in array array['log_initial_lead_assignment', 'on_lead_created', 'on_milestone_status_changed', 'recompute_buyer_portal_eligibility'] loop
    if exists (select 1 from pg_proc where proname = f and pronamespace = 'public'::regnamespace and pronargs = 0) then
      execute format('alter function public.%I() security definer set search_path = public', f);
    end if;
  end loop;
end $$;

-- Διαγραφή έργου από Construction: τα leads που το προτιμούσαν αποσυνδέονται αυτόματα
-- (ο χρήστης δεν γράφει leads, άρα το update του κώδικα δεν τα πιάνει).
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'fk_leads_preferred_project') then
    alter table public.leads drop constraint fk_leads_preferred_project;
  end if;
  alter table public.leads add constraint fk_leads_preferred_project
    foreign key (preferred_project_id) references public.projects(id) on delete set null;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Ιδιοκτήτες: μεταπώληση = κλείσιμο παλιάς γραμμής + νέα γραμμή
-- ═════════════════════════════════════════════════════════════════════════════
alter table public.homeowners add column if not exists ended_at timestamptz;
create index if not exists idx_homeowners_unit_current on public.homeowners (unit_id) where ended_at is null;
create index if not exists idx_homeowners_contact_current on public.homeowners (contact_id) where ended_at is null;

create or replace function public.owns_unit_as_homeowner(target_unit_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from homeowners h
    where h.unit_id = target_unit_id and h.contact_id = current_contact_id() and h.ended_at is null
  );
$$;

-- Αγοραστής: ο τρέχων αγοραστής της μονάδας, ή ενεργό (όχι ακυρωμένο) συμβόλαιό του
-- όταν η μονάδα δεν έχει άλλον αγοραστή και δεν την έχει μεταβιβάσει από τότε.
create or replace function public.owns_unit_as_buyer(target_unit_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select current_contact_id() is not null and (
    exists (select 1 from units u where u.id = target_unit_id and u.buyer_contact_id = current_contact_id())
    or exists (
      select 1 from contracts c join units u on u.id = c.unit_id
      where c.unit_id = target_unit_id
        and c.buyer_contact_id = current_contact_id()
        and c.status is distinct from 'cancelled'
        and u.buyer_contact_id is null
        and not exists (
          select 1 from unit_ownership_history oh
          where oh.unit_id = c.unit_id and oh.previous_contact_id = current_contact_id()
            and oh.created_at >= c.created_at)
    )
  );
$$;

-- Η δική του (τρέχουσα) γραμμή ιδιοκτήτη.
drop policy if exists homeowners_self_read on public.homeowners;
create policy homeowners_self_read on public.homeowners for select
  using (contact_id = current_contact_id() and ended_at is null);

-- Αιτήματα συντήρησης του ιδιοκτήτη: μόνο της τρέχουσας ιδιοκτησίας, χωρίς διαγραφή.
drop policy if exists tickets_homeowner_all on public.maintenance_tickets;
drop policy if exists tickets_homeowner_read on public.maintenance_tickets;
drop policy if exists tickets_homeowner_insert on public.maintenance_tickets;
drop policy if exists tickets_homeowner_update on public.maintenance_tickets;
create policy tickets_homeowner_read on public.maintenance_tickets for select using (
  exists (select 1 from homeowners h where h.id = maintenance_tickets.homeowner_id
          and h.contact_id = current_contact_id() and h.ended_at is null)
);
create policy tickets_homeowner_insert on public.maintenance_tickets for insert with check (
  contractor_id is null
  and exists (select 1 from homeowners h join units u on u.id = h.unit_id
              where h.id = maintenance_tickets.homeowner_id
                and h.contact_id = current_contact_id() and h.ended_at is null
                and h.unit_id = maintenance_tickets.unit_id
                and u.project_id = maintenance_tickets.project_id)
);
create policy tickets_homeowner_update on public.maintenance_tickets for update using (
  exists (select 1 from homeowners h where h.id = maintenance_tickets.homeowner_id
          and h.contact_id = current_contact_id() and h.ended_at is null)
) with check (
  exists (select 1 from homeowners h where h.id = maintenance_tickets.homeowner_id
          and h.contact_id = current_contact_id() and h.ended_at is null)
);

-- Φύλακας: ιδιοκτήτης / εργολάβος αλλάζουν μόνο κατάσταση (+ περιγραφή ο ιδιοκτήτης).
create or replace function public.maintenance_tickets_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_allowed text[];
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if public.is_staff() then return new; end if;
  v_role := public.current_app_role()::text;
  if v_role = 'homeowner' then
    v_allowed := array['status', 'resolved_at', 'updated_at', 'title', 'description', 'category'];
    if new.status is distinct from old.status and new.status::text not in ('closed', 'reopened') then
      raise exception 'Ο ιδιοκτήτης μπορεί μόνο να κλείσει ή να ξανανοίξει το αίτημα.';
    end if;
  elsif v_role = 'contractor' then
    v_allowed := array['status', 'resolved_at', 'updated_at'];
    if new.status is distinct from old.status and new.status::text not in ('acknowledged', 'in_progress', 'awaiting_parts', 'resolved') then
      raise exception 'Μη επιτρεπτή κατάσταση για τον εργολάβο.';
    end if;
  else
    raise exception 'Δεν επιτρέπεται αλλαγή αιτήματος συντήρησης.';
  end if;
  if (to_jsonb(new) - v_allowed) is distinct from (to_jsonb(old) - v_allowed) then
    raise exception 'Επιτρέπεται μόνο αλλαγή κατάστασης / περιγραφής του αιτήματος.';
  end if;
  return new;
end $$;
drop trigger if exists maintenance_tickets_guard on public.maintenance_tickets;
create trigger maintenance_tickets_guard before update on public.maintenance_tickets
  for each row execute function public.maintenance_tickets_guard();

-- Φωτογραφίες αιτήματος από τον ιδιοκτήτη: βλέπει και προσθέτει.
drop policy if exists ticket_photos_homeowner_all on public.ticket_photos;
drop policy if exists ticket_photos_homeowner_read on public.ticket_photos;
drop policy if exists ticket_photos_homeowner_insert on public.ticket_photos;
create policy ticket_photos_homeowner_read on public.ticket_photos for select using (
  exists (select 1 from maintenance_tickets t join homeowners h on h.id = t.homeowner_id
          where t.id = ticket_photos.ticket_id and h.contact_id = current_contact_id() and h.ended_at is null)
);
create policy ticket_photos_homeowner_insert on public.ticket_photos for insert with check (
  exists (select 1 from maintenance_tickets t join homeowners h on h.id = t.homeowner_id
          where t.id = ticket_photos.ticket_id and h.contact_id = current_contact_id() and h.ended_at is null)
);

drop policy if exists ticket_updates_homeowner_read on public.ticket_updates;
create policy ticket_updates_homeowner_read on public.ticket_updates for select using (
  exists (select 1 from maintenance_tickets t join homeowners h on h.id = t.homeowner_id
          where t.id = ticket_updates.ticket_id and h.contact_id = current_contact_id() and h.ended_at is null)
);

-- Χρεώσεις: ο τρέχων ιδιοκτήτης, μόνο οι δικές του (ή χωρίς πελάτη).
drop policy if exists unit_charges_owner_read on public.unit_charges;
create policy unit_charges_owner_read on public.unit_charges for select
  using (owns_unit_as_homeowner(unit_id) and (contact_id is null or contact_id = current_contact_id()));

-- Φωτογραφίες έργου / ενημερώσεις κατασκευής: μέσω των βοηθών (τρέχουσα ιδιοκτησία).
drop policy if exists project_media_owner_read on public.project_media;
create policy project_media_owner_read on public.project_media for select using (
  exists (select 1 from units u where u.project_id = project_media.project_id
          and (owns_unit_as_buyer(u.id) or owns_unit_as_homeowner(u.id)))
);
drop policy if exists construction_updates_owner_read on public.construction_updates;
create policy construction_updates_owner_read on public.construction_updates for select using (
  visible_to_buyers and exists (
    select 1 from units u
    where u.project_id = construction_updates.project_id
      and (construction_updates.unit_id is null or construction_updates.unit_id = u.id)
      and (construction_updates.building_id is null or construction_updates.building_id = u.building_id)
      and (owns_unit_as_buyer(u.id) or owns_unit_as_homeowner(u.id))
  )
);

-- Έγγραφα πελατών (ίδια με το 0129, με την τρέχουσα ιδιοκτησία στα αιτήματα).
drop policy if exists documents_external_read on public.documents;
create policy documents_external_read on public.documents for select using (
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
     exists (select 1 from maintenance_tickets t join homeowners h on h.id = t.homeowner_id
             where t.id = documents.entity_id and h.contact_id = current_contact_id() and h.ended_at is null)
     or contractor_assigned_to_ticket(entity_id)))
  or (entity_type = 'investor' and exists (select 1 from investors i where i.id = documents.entity_id and i.contact_id = current_contact_id()))
);
drop policy if exists documents_homeowner_write on public.documents;
create policy documents_homeowner_write on public.documents for insert with check (
  uploaded_by = auth.uid() and entity_type = 'ticket' and exists (
    select 1 from maintenance_tickets t join homeowners h on h.id = t.homeowner_id
    where t.id = entity_id and h.contact_id = current_contact_id() and h.ended_at is null
  )
);

-- Μηνύματα: πελάτες / εργολάβοι διαβάζουν και στέλνουν, δεν αλλάζουν ούτε σβήνουν.
drop policy if exists messages_staff_all on public.messages;
drop policy if exists messages_homeowner_rw on public.messages;
drop policy if exists messages_buyer_rw on public.messages;
drop policy if exists messages_contractor_rw on public.messages;
drop policy if exists messages_staff_read on public.messages;
drop policy if exists messages_staff_insert on public.messages;
drop policy if exists messages_staff_update on public.messages;
drop policy if exists messages_staff_delete on public.messages;
drop policy if exists messages_homeowner_read on public.messages;
drop policy if exists messages_homeowner_insert on public.messages;
drop policy if exists messages_buyer_read on public.messages;
drop policy if exists messages_buyer_insert on public.messages;
drop policy if exists messages_contractor_read on public.messages;
drop policy if exists messages_contractor_insert on public.messages;

create policy messages_staff_read on public.messages for select using (is_staff());
create policy messages_staff_insert on public.messages for insert
  with check (can_write('any') and sender_id = auth.uid());
create policy messages_staff_update on public.messages for update
  using (can_write('settings')) with check (can_write('settings'));
create policy messages_staff_delete on public.messages for delete using (can_write('settings'));

create policy messages_homeowner_read on public.messages for select using (
  entity_type = 'ticket' and exists (select 1 from maintenance_tickets t join homeowners h on h.id = t.homeowner_id
    where t.id = entity_id and h.contact_id = current_contact_id() and h.ended_at is null)
);
create policy messages_homeowner_insert on public.messages for insert with check (
  sender_id = auth.uid() and entity_type = 'ticket' and exists (select 1 from maintenance_tickets t join homeowners h on h.id = t.homeowner_id
    where t.id = entity_id and h.contact_id = current_contact_id() and h.ended_at is null)
);
create policy messages_buyer_read on public.messages for select using (
  entity_type = 'unit' and (owns_unit_as_buyer(entity_id) or owns_unit_as_homeowner(entity_id))
);
create policy messages_buyer_insert on public.messages for insert with check (
  sender_id = auth.uid() and entity_type = 'unit' and (owns_unit_as_buyer(entity_id) or owns_unit_as_homeowner(entity_id))
);
create policy messages_contractor_read on public.messages for select using (
  (entity_type = 'ticket' and contractor_assigned_to_ticket(entity_id))
  or (entity_type = 'construction_task' and contractor_assigned_to_task(entity_id))
);
create policy messages_contractor_insert on public.messages for insert with check (
  sender_id = auth.uid() and (
    (entity_type = 'ticket' and contractor_assigned_to_ticket(entity_id))
    or (entity_type = 'construction_task' and contractor_assigned_to_task(entity_id)))
);

notify pgrst, 'reload schema';
