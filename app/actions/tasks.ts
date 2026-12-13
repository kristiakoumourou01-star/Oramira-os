'use server';

import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireProfile, requirePermission } from '@/lib/auth';
import { isInternalRole } from '@/lib/permissions';

/** Μόνο συνδεδεμένα μέλη της ομάδας (όχι πελάτες/εργολάβοι). */
async function requireStaff() {
  const me = await requireProfile();
  if (!isInternalRole(me.role)) throw new Error('not allowed');
  return me;
}

/** Όσοι βλέπουν/αλλάζουν τις εργασίες όλων. */
const isLead = (role: string) => role === 'admin' || role === 'management';
import { logActivity } from '@/lib/activity';
import { pushEventToGoogle } from '@/lib/calendar-sync';
import { revalidatePath } from 'next/cache';

/** Source-aware task completion. The unified My Tasks feed spans three tables:
 *  `tasks` and `follow_up_tasks` track completion via `is_done`, while a planner
 *  task lives in `calendar_events` and tracks it via `status`. Route to the
 *  right column so completing always updates the correct source. */
export async function toggleTaskDone(taskId: string, done: boolean, table: 'tasks' | 'follow_up_tasks' | 'calendar_events' = 'tasks') {
  const me = await requireStaff();
  await requirePermission('tasks', 'edit');
  if (!['tasks', 'follow_up_tasks', 'calendar_events'].includes(table)) return;
  const supabase = await createSupabaseServerClient();
  // Μόνο δικές μου εργασίες (ανατεθειμένες σε μένα ή από μένα), εκτός αν είμαι admin / διοίκηση.
  if (!isLead(me.role)) {
    const db = supabase as any;
    const { data: row } = table === 'calendar_events'
      ? await db.from('calendar_events').select('profile_id').eq('id', taskId).maybeSingle()
      : table === 'tasks'
        ? await db.from('tasks').select('assigned_to, created_by').eq('id', taskId).maybeSingle()
        : await db.from('follow_up_tasks').select('assigned_to').eq('id', taskId).maybeSingle();
    if (!row || ![row.profile_id, row.assigned_to, row.created_by].includes(me.id)) return;
  }
  if (table === 'calendar_events') {
    await supabase.from('calendar_events').update({ status: done ? 'completed' : 'scheduled' }).eq('id', taskId);
    await logActivity({ entityType: 'calendar_event', entityId: taskId, action: done ? 'completed' : 'reopened' });
  } else {
    await supabase.from(table).update({ is_done: done }).eq('id', taskId);
    await logActivity({ entityType: table === 'tasks' ? 'task' : 'follow_up_task', entityId: taskId, action: done ? 'completed' : 'reopened' });
  }
  revalidatePath('/dashboard');
}

export async function createTask(params: {
  title: string;
  assignedTo: string;
  dueAt?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
}) {
  const me = await requireStaff();
  await requirePermission('tasks', 'edit');
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('tasks')
    .insert({
      created_by: me.id,
      title: params.title,
      assigned_to: params.assignedTo,
      due_at: params.dueAt ?? null,
      related_entity_type: params.relatedEntityType ?? null,
      related_entity_id: params.relatedEntityId ?? null,
    })
    .select()
    .single();
  if (error) throw error;

  // Auto-sync dated tasks to the assignee's Google Calendar (best-effort).
  if (data && params.dueAt) {
    const sync = await pushEventToGoogle(params.assignedTo, { summary: params.title, start: params.dueAt, durationMin: 30 });
    if (sync) await supabase.from('tasks').update({ google_event_id: sync.googleEventId, calendar_synced_at: new Date().toISOString() }).eq('id', data.id);
  }
  return data;
}
