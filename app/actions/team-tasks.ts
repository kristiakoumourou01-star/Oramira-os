'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { notifyUser } from '@/lib/notifications';
import { DATE_TAG, currentLocale } from '@/lib/locale-shared';
import { INTERNAL_ROLES } from '@/lib/permissions';

type R<T = {}> = ({ ok: true } & T) | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const refresh = () => { revalidatePath('/tasks'); revalidatePath('/dashboard'); };
const isLead = (role: string) => role === 'admin' || role === 'management';
const NOT_YOURS = 'Μπορείτε να αλλάξετε μόνο εργασίες που δημιουργήσατε ή σας ανατέθηκαν.';

/**
 * May `me` change this task? The creator, the assignee, or admin/management.
 * For a whole group (all copies) only the creator or admin/management.
 */
async function canTouch(db: any, me: { id: string; role: string }, id: string, wholeGroup: boolean): Promise<{ ok: boolean; groupId: string | null }> {
  const { data: t } = await db.from('tasks').select('assigned_to, created_by, group_id').eq('id', id).maybeSingle();
  if (!t) return { ok: false, groupId: null };
  if (isLead(me.role)) return { ok: true, groupId: t.group_id ?? null };
  const ok = wholeGroup && t.group_id ? t.created_by === me.id : t.created_by === me.id || t.assigned_to === me.id;
  return { ok, groupId: t.group_id ?? null };
}

export interface TaskInput { title: string; description?: string; dueAt?: string | null; priority?: string; list?: string; assignees: string[] | 'all' }

/** Νέα εργασία σε συγκεκριμένα άτομα ή σε όλη την ομάδα (ένα αντίγραφο ανά άτομο, κοινό group_id). */
export async function createTeamTask(input: TaskInput): Promise<R<{ count: number }>> {
  const me = await requirePermission('tasks', 'edit');
  const title = (input.title ?? '').trim().slice(0, 200);
  if (!title) return { ok: false, error: 'Γράψτε τίτλο εργασίας.' };
  const db = (await createSupabaseServerClient()) as any;
  let ids: string[];
  if (input.assignees === 'all') {
    // Μόνο ενεργά μέλη της ομάδας.
    const { data } = await db.from('profiles').select('id').in('role', INTERNAL_ROLES as unknown as string[]).eq('is_active', true);
    ids = ((data ?? []) as any[]).map((p) => p.id);
  } else ids = (input.assignees ?? []).filter((x) => UUID.test(x));
  ids = Array.from(new Set(ids));
  if (!ids.length) return { ok: false, error: 'Διαλέξτε σε ποιον ανατίθεται.' };
  const group = ids.length > 1 ? crypto.randomUUID() : null;
  const due = input.dueAt ? new Date(input.dueAt).toISOString() : null;
  const rows = ids.map((id) => ({
    title, description: (input.description ?? '').trim().slice(0, 4000) || null, assigned_to: id, due_at: due,
    priority: PRIORITIES.includes(input.priority ?? '') ? input.priority : 'normal', created_by: me.id, group_id: group,
    list: (input.list ?? '').trim().slice(0, 60) || null, is_done: false,
  }));
  const { error } = await db.from('tasks').insert(rows);
  if (error) return { ok: false, error: /column/i.test(error.message) ? 'Λείπει το migration 0082 στη βάση.' : error.message };
  const when = due ? ` · προθεσμία ${new Date(due).toLocaleString(DATE_TAG[currentLocale().lang], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Nicosia' })}` : '';
  for (const id of ids) if (id !== me.id) await notifyUser({ userId: id, title: 'Νέα εργασία', body: `${title}${when}`, link: '/tasks', event: 'task_assigned' }).catch(() => {});
  refresh();
  return { ok: true, count: ids.length };
}

/** Αλλαγή εργασίας. Με wholeGroup, τίτλος / περιγραφή / προθεσμία / προτεραιότητα / λίστα αλλάζουν σε όλα τα άτομα της ίδιας εργασίας. */
export async function updateTeamTask(id: string, patch: { title?: string; description?: string; dueAt?: string | null; priority?: string; list?: string; assignedTo?: string }, wholeGroup = false): Promise<R> {
  const me = await requirePermission('tasks', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άκυρη εργασία.' };
  const db = (await createSupabaseServerClient()) as any;
  const access = await canTouch(db, me, id, wholeGroup);
  if (!access.ok) return { ok: false, error: NOT_YOURS };
  const row: Record<string, unknown> = {};
  if (patch.title !== undefined) { const t = patch.title.trim().slice(0, 200); if (!t) return { ok: false, error: 'Γράψτε τίτλο.' }; row.title = t; }
  if (patch.description !== undefined) row.description = patch.description.trim().slice(0, 4000) || null;
  if (patch.dueAt !== undefined) row.due_at = patch.dueAt ? new Date(patch.dueAt).toISOString() : null;
  if (patch.priority !== undefined && PRIORITIES.includes(patch.priority)) row.priority = patch.priority;
  if (patch.list !== undefined) row.list = patch.list.trim().slice(0, 60) || null;
  if (patch.assignedTo !== undefined && UUID.test(patch.assignedTo)) row.assigned_to = patch.assignedTo;
  if (wholeGroup) {
    if (access.groupId) {
      const shared = { ...row };
      delete shared.assigned_to;
      const { error } = await db.from('tasks').update(shared).eq('group_id', access.groupId);
      if (error) return { ok: false, error: error.message };
      refresh();
      return { ok: true };
    }
  }
  const { error } = await db.from('tasks').update(row).eq('id', id);
  if (error) return { ok: false, error: error.message };
  if (row.assigned_to) await notifyUser({ userId: row.assigned_to as string, title: 'Σας ανατέθηκε εργασία', body: String(row.title ?? ''), link: '/tasks', event: 'task_assigned' }).catch(() => {});
  refresh();
  return { ok: true };
}

/** Ολοκλήρωση (με προαιρετικό αποτέλεσμα, π.χ. «Απάντησε — θέλει viewing»). Ειδοποιεί όποιον την ανέθεσε. */
export async function completeTeamTask(id: string, done: boolean, outcome?: string): Promise<R> {
  const me = await requirePermission('tasks', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άκυρη εργασία.' };
  const db = (await createSupabaseServerClient()) as any;
  if (!(await canTouch(db, me, id, false)).ok) return { ok: false, error: NOT_YOURS };
  const { data: t, error } = await db.from('tasks').update({ is_done: done, completed_at: done ? new Date().toISOString() : null, outcome: done ? (outcome ?? '').trim().slice(0, 300) || null : null }).eq('id', id).select('title, created_by').single();
  if (error) return { ok: false, error: error.message };
  if (done && t?.created_by && t.created_by !== me.id) await notifyUser({ userId: t.created_by, title: 'Εργασία ολοκληρώθηκε', body: `${me.fullName ?? 'Κάποιος'}: ${t.title}${outcome ? ` — ${outcome}` : ''}`, link: '/tasks', event: 'task_done' }).catch(() => {});
  refresh();
  return { ok: true };
}

export async function deleteTeamTask(id: string, wholeGroup = false): Promise<R> {
  const me = await requirePermission('tasks', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άκυρη εργασία.' };
  const db = (await createSupabaseServerClient()) as any;
  const access = await canTouch(db, me, id, wholeGroup);
  if (!access.ok) return { ok: false, error: NOT_YOURS };
  if (wholeGroup && access.groupId) { await db.from('tasks').delete().eq('group_id', access.groupId); refresh(); return { ok: true }; }
  const { error } = await db.from('tasks').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };
  refresh();
  return { ok: true };
}
