import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { intakeInboundLead } from '@/lib/intake';
import { readConsent, recordConsent } from '@/lib/gdpr';
import { missingPublicFields } from '@/lib/public-form';
import { isOfferedSlot } from '@/lib/availability';
import { getBookableAgent, loadAgentAvailability } from '@/lib/booking-availability';
import { isOnLeave } from '@/lib/leave-availability';
import { rateLimit } from '@/lib/public-guard';

/**
 * Public self-service booking — the native Calendly replacement. A prospect
 * picks a slot on an agent's public booking page (/book/[agentId]) and POSTs
 * here. We dedupe them into ONE contact + lead through the intake chokepoint,
 * guard against double-booking, create the viewing, then best-effort mirror to
 * the agent's calendar and fire confirmations (never blocking the booking).
 * Only slots the booking page itself would offer (office time, Europe/Nicosia)
 * are accepted; the viewing length is fixed server-side.
 */
const CORS = {
  'Access-Control-Allow-Origin': process.env.WEBSITE_ALLOWED_ORIGIN ?? '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: NextRequest) {
  if (!(await rateLimit(request, 'book'))) {
    return NextResponse.json({ error: 'Too many requests — please try again later.' }, { status: 429, headers: CORS });
  }
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400, headers: CORS }); }

  // Honeypot: a hidden field real visitors never fill. Bots get a fake success and nothing is saved.
  if (typeof body?.hp_website === 'string' && body.hp_website.trim() !== '') {
    return NextResponse.json({ ok: true }, { headers: CORS });
  }

  const { agentId, slotISO, name, email, phone, message } = body ?? {};
  const projectId: string | null = typeof body?.projectId === 'string' && body.projectId ? body.projectId : null;
  const meetingType = body?.meetingType === 'video' ? 'video' : 'in_person';
  // Duration is fixed on the server (BOOKING_DURATION_MIN, same as the booking page) — any
  // client-sent durationMin is ignored; the slot check below uses the server duration.
  const startMs = Date.parse(slotISO);
  if (!agentId || typeof slotISO !== 'string' || Number.isNaN(startMs)) return NextResponse.json({ error: 'agentId and a valid slotISO are required' }, { status: 400, headers: CORS });
  if (!email && !phone) return NextResponse.json({ error: 'email or phone is required' }, { status: 400, headers: CORS });
  if (startMs < Date.now()) return NextResponse.json({ error: 'That time is in the past' }, { status: 400, headers: CORS });

  const missing = await missingPublicFields(body);
  if (missing) return NextResponse.json({ error: missing }, { status: 400, headers: CORS });
  const consent = await readConsent(body);
  if (!consent.ok) return NextResponse.json({ error: consent.error }, { status: 400, headers: CORS });

  const supabase = createSupabaseServiceRoleClient();

  // Agent must be an active internal staff member (not a customer / contractor / inactive user).
  const agent = await getBookableAgent(agentId);
  if (!agent) return NextResponse.json({ error: 'Unknown agent' }, { status: 404, headers: CORS });

  // Project (if given) must exist — checked BEFORE any contact / lead is created.
  if (projectId) {
    const { data: project } = UUID.test(projectId)
      ? await supabase.from('projects').select('id').eq('id', projectId).maybeSingle()
      : { data: null };
    if (!project) return NextResponse.json({ error: 'Unknown project' }, { status: 400, headers: CORS });
  }

  // The requested start must be one of the slots the booking page offers right now:
  // office hours (Europe/Nicosia), lead time, existing viewings, calendar events and leave.
  const offered = await loadAgentAvailability(agent.id);
  if (!isOfferedSlot(offered, new Date(startMs).toISOString())) {
    return NextResponse.json({ error: 'That time is no longer available — please pick another slot.' }, { status: 409, headers: CORS });
  }

  // Belt and braces: approved leave on that day.
  if (await isOnLeave(agent.id, new Date(startMs).toISOString())) {
    return NextResponse.json({ error: 'That day is unavailable — please pick another slot.' }, { status: 409, headers: CORS });
  }

  // One contact + lead through the dedup chokepoint (also fires the welcome automation).
  const { contactId, leadId } = await intakeInboundLead({
    channel: 'website', source: 'website', name, email, phone,
    message: message ? `Viewing request: ${message}` : 'Requested a viewing via the booking page',
    projectInterestId: projectId ?? undefined,
  });
  await recordConsent(contactId, { ...consent, source: 'Σελίδα κράτησης προβολής' });

  const { error } = await supabase
    .from('viewings')
    .insert({
      lead_id: leadId, contact_id: contactId, project_id: projectId,
      agent_id: agent.id, scheduled_at: new Date(startMs).toISOString(),
      status: 'scheduled', created_by: agent.id,
      notes: [meetingType === 'video' ? '[Video call]' : '[In person]', message].filter(Boolean).join(' ') || null,
    })
    .select('id')
    .single();
  if (error) {
    console.error('[book] viewing insert failed', error.message);
    return NextResponse.json({ error: 'Could not save the booking' }, { status: 500, headers: CORS });
  }

  // NOTE: agent notification, WhatsApp/email confirmation, and Google Calendar
  // mirror are handled by the existing viewing-reminder cron + scheduleViewing
  // path; wiring them into this public route is a follow-up (both currently gated
  // on the message_templates.audience column — see schema-drift repair 0049/0027).

  return NextResponse.json({ ok: true, at: new Date(startMs).toISOString() }, { headers: CORS });
}
