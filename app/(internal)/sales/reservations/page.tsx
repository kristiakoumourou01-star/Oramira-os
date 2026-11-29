import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { WorkspaceHeader } from '@/components/ui/WorkspaceHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { formatCurrency } from '@/lib/format';
import { DATE_TAG } from '@/lib/locale-shared';
import { requestLocale } from '@/lib/locale-server';

export const dynamic = 'force-dynamic';

/**
 * Ενεργές κρατήσεις μονάδων — από εδώ ανοίγει η μονάδα για «Συμβόλαιο»,
 * «Παράταση» ή «Ακύρωση». Ο Πίνακας στέλνει εδώ από το «κρατήσεις λήγουν».
 */
export default async function ReservationsPage() {
  await requirePermission('leads');
  const supabase = await createSupabaseServerClient();
  const { data } = await (supabase as any).from('reservations')
    .select('id, status, reserved_at, expires_at, deposit_amount, deposit_paid, unit_id, units(unit_number, project_id, projects(name)), contacts:buyer_contact_id(id, full_name)')
    .eq('status', 'active').order('expires_at', { ascending: true });
  const rows = (data ?? []) as any[];
  const tag = DATE_TAG[requestLocale().lang];
  const now = Date.now();
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(tag, { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
  return (
    <div className="space-y-5">
      <WorkspaceHeader eyebrow="Sales" title="Κρατήσεις" description="Οι ενεργές κρατήσεις μονάδων. Ανοίξτε μια μονάδα για συμβόλαιο, παράταση ή ακύρωση." />
      <div className="panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="o-table">
            <thead><tr><th>Μονάδα</th><th>Έργο</th><th>Πελάτης</th><th>Προκαταβολή</th><th>Λήγει</th><th></th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-sm text-charcoal-600">Δεν υπάρχουν ενεργές κρατήσεις.</td></tr>}
              {rows.map((r) => {
                const left = r.expires_at ? Date.parse(r.expires_at) - now : null;
                const soon = left != null && left < 7 * 86400000;
                return (
                  <tr key={r.id}>
                    <td className="font-medium" data-no-tr>{r.units?.unit_number ?? '—'}</td>
                    <td data-no-tr>{r.units?.projects?.name ?? '—'}</td>
                    <td>{r.contacts?.id ? <Link href={`/crm/${r.contacts.id}`} className="hover:text-forest" data-no-tr>{r.contacts.full_name}</Link> : '—'}</td>
                    <td>{r.deposit_amount ? <span className="flex items-center gap-2"><span className="tabular-nums" data-no-tr>{formatCurrency(Number(r.deposit_amount))}</span>{r.deposit_paid ? <StatusPill tone="green">Πληρώθηκε</StatusPill> : <StatusPill tone="amber">Εκκρεμεί</StatusPill>}</span> : '—'}</td>
                    <td>{soon ? <StatusPill tone="red">{when(r.expires_at)}</StatusPill> : <span className="tabular-nums">{when(r.expires_at)}</span>}</td>
                    <td className="text-right">{r.units?.project_id && <Link href={`/projects/${r.units.project_id}/units/${r.unit_id}`} className="btn-secondary whitespace-nowrap">Άνοιγμα μονάδας</Link>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
