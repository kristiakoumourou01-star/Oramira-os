import { createSupabaseServerClient } from '@/lib/supabase/server';
import { EMPTY_HR, type EmployeeDoc, type EmployeeHr, type StaffStats } from '@/lib/staff-shared';
import { INTERNAL_ROLES } from '@/lib/permissions';
import { getCurrentProfile } from '@/lib/auth';
import type { RolePerson } from '@/lib/roles-shared';

/** Φορτώνει τα στοιχεία HR, τα έγγραφα και τις άδειες για τους υπαλλήλους. Δεν σπάει ποτέ: ό,τι λείπει απλώς δεν εμφανίζεται. */
export async function loadEmployeeHr(ids: string[]): Promise<Map<string, EmployeeHr>> {
  const out = new Map<string, EmployeeHr>();
  if (!ids.length) return out;
  const db = (await createSupabaseServerClient()) as any;
  const today = new Date().toISOString().slice(0, 10);
  const [prof, docs, contracts, leave] = await Promise.all([
    db.from('profiles').select('id, created_at, job_title, department, phone, personal_email, employment_type, employment_start_date, employment_end_date, termination_reason, date_of_birth, nationality, id_passport, social_insurance_no, address, emergency_contact, agreed_salary, salary_frequency, hr_notes').in('id', ids),
    db.from('documents').select('id, entity_id, title, description, category, bucket, storage_path, created_at').eq('entity_type', 'profile').in('entity_id', ids).order('created_at', { ascending: false }),
    db.from('employee_contracts').select('profile_id, expiry_date, status').eq('status', 'active').in('profile_id', ids),
    db.from('leave_requests').select('profile_id').eq('status', 'approved').lte('start_date', today).gte('end_date', today).in('profile_id', ids),
  ]);
  let rows: any[] = prof.data ?? [];
  if (prof.error) {
    // Χωρίς το migration 0085: φέρνουμε ό,τι υπάρχει.
    const { data } = await db.from('profiles').select('id, created_at, job_title, department, phone, employment_start_date, id_passport, address, emergency_contact, agreed_salary, salary_frequency').in('id', ids);
    rows = data ?? [];
  }
  const docsBy = new Map<string, EmployeeDoc[]>();
  for (const d of (docs.data ?? []) as any[]) {
    const desc = String(d.description ?? '');
    const kind = desc.split('|')[0] || (d.category === 'contract' ? 'contract' : 'other');
    const expires = /λήξη:(\d{4}-\d{2}-\d{2})/.exec(desc)?.[1] ?? null;
    const list = docsBy.get(d.entity_id) ?? [];
    list.push({ id: d.id, title: d.title ?? 'Έγγραφο', kind: d.category === 'contract' && kind === 'other' ? 'contract' : kind, bucket: d.bucket, path: d.storage_path, createdAt: d.created_at, expires });
    docsBy.set(d.entity_id, list);
  }
  const expiry = new Map<string, string>();
  for (const c of (contracts.data ?? []) as any[]) if (c.expiry_date && (!expiry.get(c.profile_id) || c.expiry_date > expiry.get(c.profile_id)!)) expiry.set(c.profile_id, c.expiry_date);
  const onLeave = new Set(((leave.data ?? []) as any[]).map((l) => l.profile_id));
  for (const r of rows) {
    const list = docsBy.get(r.id) ?? [];
    out.set(r.id, {
      ...EMPTY_HR,
      jobTitle: r.job_title ?? null, department: r.department ?? null, phone: r.phone ?? null, personalEmail: r.personal_email ?? null,
      employmentType: r.employment_type ?? null, startDate: r.employment_start_date ?? null, endDate: r.employment_end_date ?? null, terminationReason: r.termination_reason ?? null,
      dateOfBirth: r.date_of_birth ?? null, nationality: r.nationality ?? null, idPassport: r.id_passport ?? null, socialInsuranceNo: r.social_insurance_no ?? null,
      address: r.address ?? null, emergencyContact: r.emergency_contact ?? null, agreedSalary: r.agreed_salary != null ? Number(r.agreed_salary) : null,
      salaryFrequency: r.salary_frequency ?? null, hrNotes: r.hr_notes ?? null, createdAt: r.created_at ?? null,
      docs: list, contract: list.find((d) => d.kind === 'contract') ?? null, contractExpiry: expiry.get(r.id) ?? null, onLeaveToday: onLeave.has(r.id),
    });
  }
  return out;
}

/** Πόσα μέλη, ρόλοι και άδειες σε αναμονή (για τις κάρτες του Staff). */
export async function loadStaffCounts(customRoles: number): Promise<{ employees: number; roles: number; leave: number }> {
  const db = (await createSupabaseServerClient()) as any;
  const [team, pending] = await Promise.all([
    db.from('profiles').select('id', { count: 'exact', head: true }).in('role', INTERNAL_ROLES).eq('is_active', true),
    db.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ]);
  return { employees: team.count ?? 0, roles: INTERNAL_ROLES.length + customRoles, leave: pending.count ?? 0 };
}

/**
 * Ποιος έχει ποιον ρόλο ("sales" ή "custom:<id>"), για τη σελίδα Ρόλοι.
 * Το custom_role (migration 0054) διαβάζεται χωριστά: αν λείπει, όλοι μετρούν στον βασικό τους ρόλο.
 */
export async function loadRolePeople(): Promise<{ people: RolePerson[]; counts: Record<string, number>; migrationMissing: boolean }> {
  const db = (await createSupabaseServerClient()) as any;
  const me = await getCurrentProfile();
  const [{ data: base }, cr] = await Promise.all([
    db.from('profiles').select('id, full_name, role, is_active').in('role', INTERNAL_ROLES).order('full_name'),
    db.from('profiles').select('id, custom_role').not('custom_role', 'is', null),
  ]);
  const custom = new Map<string, string>();
  for (const row of (cr.data ?? []) as any[]) if (row.custom_role) custom.set(row.id, row.custom_role);
  const counts: Record<string, number> = {};
  const people: RolePerson[] = [];
  for (const p of (base ?? []) as any[]) {
    const choice = p.role !== 'admin' && custom.has(p.id) ? `custom:${custom.get(p.id)}` : p.role;
    counts[choice] = (counts[choice] ?? 0) + 1;
    if (p.is_active !== false) people.push({ id: p.id, name: p.full_name ?? '—', choice, self: p.id === me?.id });
  }
  return { people, counts, migrationMissing: !!cr.error };
}

/** Αριθμοί για τις κάρτες της ομάδας. Δεν σπάει ποτέ: ό,τι λείπει μετρά 0. */
export async function loadStaffStats(ids: string[]): Promise<Map<string, StaffStats>> {
  const out = new Map<string, StaffStats>();
  if (!ids.length) return out;
  for (const id of ids) out.set(id, { openLeads: 0, upcomingViewings: 0, wonMonth: 0, dueFollowUps: 0, nextViewing: null, nextLeave: null });
  const db = await createSupabaseServerClient();
  const now = new Date();
  const nowIso = now.toISOString();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const today = nowIso.slice(0, 10);
  const safe = async (p: PromiseLike<{ data: any }>) => { try { return ((await p).data ?? []) as any[]; } catch { return []; } };
  const [leads, views, fus, leave] = await Promise.all([
    safe((db as any).from('leads').select('assigned_to, status, updated_at').in('assigned_to', ids).limit(20000)),
    safe((db as any).from('viewings').select('agent_id, scheduled_at, status').in('agent_id', ids).gte('scheduled_at', nowIso).order('scheduled_at').limit(5000)),
    safe((db as any).from('follow_up_tasks').select('assigned_to').in('assigned_to', ids).eq('is_done', false).lte('due_at', nowIso).limit(20000)),
    safe((db as any).from('leave_requests').select('profile_id, start_date, end_date').in('profile_id', ids).eq('status', 'approved').gte('end_date', today).order('start_date').limit(2000)),
  ]);
  const CLOSED = ['won', 'lost', 'nurture', 'retargeting', 'reactivation'];
  for (const l of leads) {
    const s = out.get(l.assigned_to); if (!s) continue;
    if (!CLOSED.includes(l.status)) s.openLeads += 1;
    if (l.status === 'won' && l.updated_at >= monthStart) s.wonMonth += 1;
  }
  for (const v of views) {
    const s = out.get(v.agent_id); if (!s || ['cancelled', 'canceled', 'no_show'].includes(v.status)) continue;
    s.upcomingViewings += 1; if (!s.nextViewing) s.nextViewing = v.scheduled_at;
  }
  for (const f of fus) { const s = out.get(f.assigned_to); if (s) s.dueFollowUps += 1; }
  for (const r of leave) { const s = out.get(r.profile_id); if (s && !s.nextLeave) s.nextLeave = { start: r.start_date, end: r.end_date }; }
  return out;
}
