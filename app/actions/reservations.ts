'use server';

import { accrueCommission, cancelCommission, rebaseCommission } from '@/lib/commissions';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { onReservationCreated } from '@/lib/automation-events';
import { revalidatePath } from 'next/cache';
import { getOrgSettingsRaw } from '@/lib/org-settings';
import { buildSchedule } from '@/lib/pricing';

/**
 * Projects & Units module — reservation lifecycle. This is the seam between
 * the CRM (a contact) and the inventory (a unit): reserve → hold window →
 * deposit → convert to contract. Confirming the deposit and signing the
 * contract together flip buyers.portal_eligible via the triggers in
 * migration 0006, which is what later unlocks Buyer Portal activation — so
 * this module is what prepares the Buyer Portal without ever activating it
 * directly (staff still press the button on the CRM record).
 */

const STAFF: ['admin', 'sales', 'management'] = ['admin', 'sales', 'management'];

const NOT_AVAILABLE = 'Η μονάδα δεν είναι διαθέσιμη — έχει ήδη κρατηθεί, πουληθεί ή παραδοθεί.';
const NOT_ACTIVE = 'Η κράτηση δεν είναι πλέον ενεργή (ακυρώθηκε, έληξε ή έγινε συμβόλαιο).';

/** Reserve a unit for an existing CRM contact and place it on hold. */
export async function createReservation(params: {
  unitId: string;
  buyerContactId: string;
  depositAmount?: number;
  holdDays?: number;
  leadId?: string;
}) {
  const profile = await requireRole(STAFF);
  const supabase = await createSupabaseServerClient();

  const { data: unit, error: unitError } = await supabase
    .from('units')
    .select('id, project_id, status')
    .eq('id', params.unitId)
    .single();
  if (unitError || !unit) throw new Error('Η μονάδα δεν βρέθηκε.');
  if (unit.status !== 'available') throw new Error(NOT_AVAILABLE);

  // Default hold comes from Settings → Pipelines → Κρατήσεις.
  const { reservations: rs } = await getOrgSettingsRaw();
  // holdDays 0 (ή κενό στη φόρμα) = κράτηση χωρίς λήξη.
  const days = params.holdDays ?? rs.holdDays;
  const expiresAt = days && days > 0 ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString() : null;

  // Atomic hold: only one request can move the unit from 'available' to 'reserved'.
  const { data: held, error: holdError } = await supabase
    .from('units')
    .update({ status: 'reserved', buyer_contact_id: params.buyerContactId, updated_at: new Date().toISOString() })
    .eq('id', params.unitId)
    .eq('status', 'available')
    .select('id');
  if (holdError) throw holdError;
  if (!held?.length) throw new Error(NOT_AVAILABLE);

  const { data: reservation, error } = await supabase
    .from('reservations')
    .insert({
      unit_id: params.unitId,
      buyer_contact_id: params.buyerContactId,
      deposit_amount: params.depositAmount ?? null,
      status: 'active',
      expires_at: expiresAt,
      created_by: profile.id,
    })
    .select()
    .single();
  if (error || !reservation) {
    // Roll the hold back so the unit doesn't stay reserved without a reservation.
    await supabase
      .from('units')
      .update({ status: 'available', buyer_contact_id: null, updated_at: new Date().toISOString() })
      .eq('id', params.unitId)
      .eq('status', 'reserved')
      .eq('buyer_contact_id', params.buyerContactId);
    if (error?.code === '23505') throw new Error(NOT_AVAILABLE); // another active reservation exists
    throw error ?? new Error('Η κράτηση δεν αποθηκεύτηκε.');
  }

  // Promote the contact to a buyer and ensure a buyers row exists so the
  // CRM record and eventual portal activation have something to hang off.
  await supabase.from('contacts').update({ is_buyer: true }).eq('id', params.buyerContactId);
  const { data: existingBuyer } = await supabase
    .from('buyers')
    .select('id')
    .eq('contact_id', params.buyerContactId)
    .maybeSingle();
  if (!existingBuyer) {
    await supabase.from('buyers').insert({ contact_id: params.buyerContactId });
  }

  await logActivity({ entityType: 'unit', entityId: params.unitId, action: 'reserved', metadata: { reservationId: reservation.id } });
  await logActivity({ entityType: 'contact', entityId: params.buyerContactId, action: 'unit_reserved', metadata: { unitId: params.unitId } });
  await onReservationCreated(params.buyerContactId, params.unitId);
  // Προμήθεια πωλητή (ποσοστό της μονάδας / του πωλητή) — μπαίνει στη μισθοδοσία του μήνα.
  await accrueCommission(supabase, { reservationId: reservation.id, unitId: params.unitId, contactId: params.buyerContactId, leadId: params.leadId ?? null });

  revalidatePath(`/projects/${unit.project_id}/units/${params.unitId}`);
  revalidatePath(`/crm/${params.buyerContactId}`);
  return reservation;
}

/** Confirm the deposit — this is one half of the portal-eligibility trigger. */
export async function confirmDeposit(reservationId: string) {
  await requireRole(STAFF);
  const supabase = await createSupabaseServerClient();

  const { data: reservation } = await supabase
    .from('reservations')
    .select('id, unit_id, buyer_contact_id, units(project_id)')
    .eq('id', reservationId)
    .single();

  if (!reservation) throw new Error('Η κράτηση δεν βρέθηκε.');

  // Only an active hold can take a deposit.
  const { data: changed, error } = await supabase
    .from('reservations')
    .update({ deposit_paid: true })
    .eq('id', reservationId)
    .eq('status', 'active')
    .select('id');
  if (error) throw error;
  if (!changed?.length) throw new Error(NOT_ACTIVE);
  await logActivity({ entityType: 'reservation', entityId: reservationId, action: 'deposit_confirmed' });

  const projectId = (reservation as any)?.units?.project_id;
  if (projectId) {
    revalidatePath(`/projects/${projectId}/units/${reservation.unit_id}`);
    revalidatePath(`/crm/${reservation.buyer_contact_id}`);
  }
}

/** Extend an active hold's expiry window. */
export async function extendReservation(reservationId: string, days: number) {
  await requireRole(STAFF);
  const supabase = await createSupabaseServerClient();
  const d = Math.min(180, Math.max(1, Math.round(Number(days) || 0)));
  const { data: r } = await supabase.from('reservations').select('expires_at, unit_id, units(project_id)').eq('id', reservationId).maybeSingle();
  // Extend from the current expiry (or from now, if it has already passed).
  const base = Math.max(Date.now(), r?.expires_at ? Date.parse(r.expires_at) : 0);
  const expiresAt = new Date(base + d * 24 * 60 * 60 * 1000).toISOString();
  await supabase.from('reservations').update({ expires_at: expiresAt }).eq('id', reservationId);
  await logActivity({ entityType: 'reservation', entityId: reservationId, action: 'extended', metadata: { days: d, until: expiresAt } });
  const pid = (r as any)?.units?.project_id;
  if (pid) { revalidatePath(`/projects/${pid}/units/${r!.unit_id}`); revalidatePath(`/projects/${pid}/prices`); revalidatePath(`/projects/${pid}`); }
  revalidatePath('/projects');
}

/**
 * Cancel a hold and return the unit to inventory. Only an active reservation can
 * be cancelled. The unit is released only if it is still reserved for this same
 * buyer, the pending commission is cancelled (also when it sits on a draft
 * payslip), and the buyer's lead goes back from «Κράτηση» to «Διαπραγμάτευση».
 * Returns the draft payslips that need regenerating (if any).
 */
export async function cancelReservation(reservationId: string): Promise<{ draftPayslipsToRefresh: number }> {
  await requireRole(STAFF);
  const supabase = await createSupabaseServerClient();

  const { data: reservation } = await supabase
    .from('reservations')
    .select('id, unit_id, buyer_contact_id, status, units(project_id)')
    .eq('id', reservationId)
    .single();
  if (!reservation) throw new Error('Η κράτηση δεν βρέθηκε.');

  const { data: changed, error } = await supabase
    .from('reservations')
    .update({ status: 'cancelled' })
    .eq('id', reservationId)
    .eq('status', 'active')
    .select('id');
  if (error) throw error;
  if (!changed?.length) throw new Error(NOT_ACTIVE);

  const com = await cancelCommission(supabase, reservationId);

  // Release the unit only if it is still merely reserved — and for this buyer.
  await supabase
    .from('units')
    .update({ status: 'available', buyer_contact_id: null, updated_at: new Date().toISOString() })
    .eq('id', reservation.unit_id)
    .eq('status', 'reserved')
    .eq('buyer_contact_id', reservation.buyer_contact_id);

  await revertReservedLeads(supabase, reservation.buyer_contact_id, com.leadIds);

  await logActivity({ entityType: 'unit', entityId: reservation.unit_id, action: 'reservation_cancelled', metadata: com.draftPayslipIds.length ? { draftPayslipsToRefresh: com.draftPayslipIds } : undefined });
  const projectId = (reservation as any).units?.project_id;
  if (projectId) revalidatePath(`/projects/${projectId}/units/${reservation.unit_id}`);
  revalidatePath(`/crm/${reservation.buyer_contact_id}`);
  revalidatePath('/crm/leads');
  return { draftPayslipsToRefresh: com.draftPayslipIds.length };
}

/**
 * Lead back from 'reserved' to 'negotiating' after a cancelled hold — the lead(s)
 * tied to the commission, else the buyer's 'reserved' leads. Skipped when the
 * buyer still has another active reservation.
 */
async function revertReservedLeads(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, contactId: string | null, leadIds: string[]) {
  if (!contactId) return;
  const { data: other } = await supabase.from('reservations').select('id').eq('buyer_contact_id', contactId).eq('status', 'active').limit(1);
  if (other?.length) return;
  let q = supabase.from('leads').update({ status: 'negotiating', stage_entered_at: new Date().toISOString() } as any).eq('status', 'reserved');
  q = leadIds.length ? q.in('id', leadIds) : q.eq('contact_id', contactId);
  const { data: moved } = await q.select('id');
  for (const l of (moved ?? []) as { id: string }[]) {
    await logActivity({ entityType: 'lead', entityId: l.id, action: 'reservation_cancelled', metadata: { status: 'negotiating' } });
  }
}

/**
 * Convert a reservation into a contract. Creates a draft contract linked to
 * the same unit + buyer, carries the unit price across as the contract total,
 * and stamps the reservation as converted. The contract stays a draft — the
 * Sales module drives it to 'signed', at which point the migration-0006
 * trigger (with a confirmed deposit) flips portal eligibility.
 */
export async function convertReservationToContract(reservationId: string) {
  await requireRole(STAFF);
  const supabase = await createSupabaseServerClient();

  const { data: reservation, error: resError } = await supabase
    .from('reservations')
    .select('id, unit_id, buyer_contact_id, status, converted_contract_id, deposit_amount, deposit_paid, reserved_at, units(project_id, price)')
    .eq('id', reservationId)
    .single();
  if (resError || !reservation) throw new Error('Η κράτηση δεν βρέθηκε.');
  if (reservation.converted_contract_id) throw new Error('Η κράτηση έχει ήδη γίνει συμβόλαιο.');
  if (reservation.status !== 'active') throw new Error(NOT_ACTIVE);

  // The unit must still be held for this buyer.
  const { data: unitNow } = await supabase.from('units').select('status, buyer_contact_id').eq('id', reservation.unit_id).maybeSingle();
  if (!unitNow || unitNow.buyer_contact_id !== reservation.buyer_contact_id || unitNow.status !== 'reserved') {
    throw new Error('Η μονάδα δεν είναι πλέον κρατημένη για αυτόν τον αγοραστή.');
  }

  // Claim the reservation first (active → converted) so two clicks can't make two contracts.
  const { data: claimed, error: claimError } = await supabase
    .from('reservations')
    .update({ status: 'converted' })
    .eq('id', reservationId)
    .eq('status', 'active')
    .select('id');
  if (claimError) throw claimError;
  if (!claimed?.length) throw new Error(NOT_ACTIVE);

  const { data: contract, error } = await supabase
    .from('contracts')
    .insert({
      unit_id: reservation.unit_id,
      buyer_contact_id: reservation.buyer_contact_id,
      reservation_id: reservation.id,
      status: 'draft',
      total_price: (reservation as any).units?.price ?? null,
    })
    .select()
    .single();
  if (error || !contract) {
    // Give the reservation back so it can be retried.
    await supabase.from('reservations').update({ status: 'active' }).eq('id', reservationId).eq('status', 'converted').is('converted_contract_id', null);
    throw error ?? new Error('Το συμβόλαιο δεν δημιουργήθηκε.');
  }

  await supabase
    .from('reservations')
    .update({ converted_contract_id: contract.id })
    .eq('id', reservationId);

  // Commission follows the contract price (not the list price at reservation time).
  await rebaseCommission(reservation.id, Number((contract as any).total_price ?? 0));

  // Installments from the unit's / project's payment plan (Τιμοκατάλογος → Πρόγραμμα πληρωμών).
  await buildSchedule(supabase, contract.id).catch(() => null);

  // Η προκαταβολή που έχει ήδη πληρωθεί περνά ως πληρωμή του συμβολαίου (πρώτη δόση),
  // ώστε να μετρά στις εισπράξεις και να μειώνει το υπόλοιπο του αγοραστή.
  const dep = Number((reservation as any).deposit_amount ?? 0);
  if ((reservation as any).deposit_paid && dep > 0) {
    const { data: first } = await (supabase as any).from('payment_schedules').select('id').eq('contract_id', contract.id).order('due_date', { ascending: true }).limit(1).maybeSingle();
    await (supabase as any).from('payments').insert({
      contract_id: contract.id, payment_schedule_id: first?.id ?? null, amount_paid: dep,
      paid_at: (reservation as any).reserved_at ?? new Date().toISOString(), method: 'deposit', reference: 'Reservation deposit',
    });
  }

  await supabase
    .from('units')
    .update({ status: 'sold', updated_at: new Date().toISOString() })
    .eq('id', reservation.unit_id)
    .eq('buyer_contact_id', reservation.buyer_contact_id);

  await logActivity({ entityType: 'unit', entityId: reservation.unit_id, action: 'contract_drafted', metadata: { contractId: contract.id } });
  await logActivity({ entityType: 'contract', entityId: contract.id, action: 'created_from_reservation' });

  const projectId = (reservation as any).units?.project_id;
  if (projectId) revalidatePath(`/projects/${projectId}/units/${reservation.unit_id}`);
  revalidatePath(`/crm/${reservation.buyer_contact_id}`);
  return contract;
}
