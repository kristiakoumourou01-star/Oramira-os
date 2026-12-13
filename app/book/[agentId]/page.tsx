import { notFound } from 'next/navigation';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { countSlots } from '@/lib/availability';
import { getBookableAgent, loadAgentAvailability } from '@/lib/booking-availability';
import { BookingWidget } from '@/components/booking/BookingWidget';
import { mergeFieldRules } from '@/lib/org-settings-shared';
import { consentWording, getGdprSettingsPublic } from '@/lib/gdpr';

export const dynamic = 'force-dynamic';

/**
 * Public self-service booking page — the Calendly replacement. No auth: a
 * prospect opens /book/[agentId] (optionally ?project=<id>), sees the agent's
 * live availability (working hours minus real commitments) and books a viewing
 * in two taps. Availability is computed by the shared engine; the booking POSTs
 * to /api/public/book which dedupes them into one CRM lead + viewing.
 */
export default async function BookingPage({ params, searchParams }: { params: { agentId: string }; searchParams: { project?: string } }) {
  const agent = await getBookableAgent(params.agentId);
  if (!agent) notFound(); // only active internal staff can be booked

  // Live availability: office hours (Europe/Nicosia) minus viewings, calendar events and approved leave.
  const days = await loadAgentAvailability(agent.id, { maxDays: 7 });
  const supabase = createSupabaseServiceRoleClient();

  let project: { id: string; name: string } | null = null;
  if (searchParams.project) {
    const { data } = await supabase.from('projects').select('id, name').eq('id', searchParams.project).maybeSingle();
    project = data ?? null;
  }

  const wording = consentWording(await getGdprSettingsPublic(), 'en');
  const { data: org } = await (supabase as any).from('org_settings').select('data').eq('id', 'org').maybeSingle();
  const rules = mergeFieldRules(org?.data?.fields);
  return <BookingWidget agent={{ id: agent.id, name: agent.full_name, avatarUrl: agent.avatar_url }} days={days} totalSlots={countSlots(days)} project={project} consentWording={wording} fields={{ shown: rules.publicShown, required: rules.public }} />;
}
