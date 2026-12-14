import Link from 'next/link';
import { Plus, FileText, Info } from 'lucide-react';
import { requirePermission } from '@/lib/auth';
import { effectiveCan } from '@/lib/permissions';
import { listDocuments, KIND_PLURAL, STATUS_LABEL, money, refundDue, type DocKind, type InvoiceDoc } from '@/lib/invoices';
import { nicosiaToday } from '@/lib/nicosia-time-shared';
import { WorkspaceHeader } from '@/components/ui/WorkspaceHeader';
import { HubLinks } from '@/components/ui/HubTabs';
import { InvoicesTable } from '@/components/financials/InvoicesTable';

export const dynamic = 'force-dynamic';

/** Οικονομικά → Τιμολόγια: every invoice, receipt and credit note, with what is still open. */
export default async function InvoicesPage({ searchParams }: { searchParams: { kind?: string; status?: string; q?: string; from?: string; to?: string } }) {
  const profile = await requirePermission('financials');
  const canIssue = effectiveCan(profile.role, profile.moduleAccess, 'financials', 'edit', profile.permissions);
  const kind = (['invoice', 'receipt', 'credit_note'] as const).find((k) => k === searchParams.kind) ?? '';

  // Everything in range (for balances), then the view filter.
  const { rows: all, missing } = await listDocuments({ q: searchParams.q, from: searchParams.from, to: searchParams.to });
  const rows = all.filter((d) => (!kind || d.kind === kind) && (!searchParams.status || (d.kind === 'invoice' && d.status === searchParams.status)));

  // Σύνολο σχετικών παραστατικών (αποδείξεις / πιστωτικά) ανά τιμολόγιο — μία φορά, όχι ανά γραμμή.
  const relatedTotal = new Map<string, number>();
  const creditedOf = new Map<string, number>();
  for (const d of all) if (d.related_id) {
    relatedTotal.set(d.related_id, (relatedTotal.get(d.related_id) ?? 0) + Number(d.total));
    if (d.kind === 'credit_note') creditedOf.set(d.related_id, (creditedOf.get(d.related_id) ?? 0) + Number(d.total));
  }
  // Πιστωτικό μετά την εξόφληση → οφείλεται επιστροφή στον πελάτη (όχι «υπόλοιπο 0»).
  const refundOf = (inv: InvoiceDoc) => { const c = creditedOf.get(inv.id) ?? 0; return refundDue(Number(inv.total), c, (relatedTotal.get(inv.id) ?? 0) - c); };
  const openOf = (inv: InvoiceDoc) => Math.max(0, Math.round((Number(inv.total) - (relatedTotal.get(inv.id) ?? 0)) * 100) / 100);
  const invoices = all.filter((d) => d.kind === 'invoice');
  const today = nicosiaToday();
  const open = invoices.reduce((s, d) => s + openOf(d), 0);
  const overdue = invoices.filter((d) => d.due_date && d.due_date < today && openOf(d) > 0);
  const month = today.slice(0, 7);
  const issuedMonth = invoices.filter((d) => d.issue_date.startsWith(month)).reduce((s, d) => s + Number(d.total), 0);
  const vatMonth = all.filter((d) => d.issue_date.startsWith(month)).reduce((s, d) => s + (d.kind === 'credit_note' ? -1 : d.kind === 'invoice' ? 1 : 0) * Number(d.vat_total), 0);

  const qs = (p: Record<string, string>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: searchParams.q ?? '', from: searchParams.from ?? '', to: searchParams.to ?? '', ...p })) if (v) u.set(k, v);
    const s = u.toString();
    return s ? `?${s}` : '';
  };

  return (
    <div className="space-y-5">
      <WorkspaceHeader
        title="Τιμολόγια"
        description="Τιμολόγια, αποδείξεις και πιστωτικά με αρίθμηση χωρίς κενά. Ένα εκδοθέν παραστατικό δεν αλλάζει — διορθώνεται με πιστωτικό."
        action={canIssue && !missing ? <Link href="/financials/invoices/new" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-forest px-3 text-[14px] font-medium text-white hover:bg-forest/90"><Plus size={15} /> Νέο τιμολόγιο</Link> : undefined}
      />
      <HubLinks cols={3} active="invoices" cards={[
        { key: 'overview', icon: 'Wallet', title: 'Επισκόπηση', sub: 'Εισπράξεις, ταμειακή ροή, έργα', href: '/financials' },
        { key: 'invoices', icon: 'Receipt', title: 'Τιμολόγια', value: invoices.length, sub: `${money(open)} προς είσπραξη`, href: '/financials/invoices' },
        { key: 'reports', icon: 'BarChart3', title: 'Αναφορές', sub: 'Εισπράξεις & δόσεις, πωλήσεις', href: '/reports?tab=collections' },
      ]} />

      {missing && (
        <p className="flex items-start gap-2 rounded-md bg-champagne-50 px-4 py-3 text-sm text-champagne-600">
          <Info size={15} className="mt-0.5 shrink-0" />
          Για να ενεργοποιηθούν τα τιμολόγια, τρέξτε μία φορά το αρχείο supabase/ΕΚΚΡΕΜΕΙ_ΣΤΗ_ΒΑΣΗ.sql στο Supabase → SQL Editor → Run.
        </p>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ['Προς είσπραξη', money(open), `${invoices.filter((d) => openOf(d) > 0).length} ανοιχτά τιμολόγια`],
          ['Ληξιπρόθεσμα', money(overdue.reduce((s, d) => s + openOf(d), 0)), `${overdue.length} τιμολόγια`],
          ['Τιμολογήθηκαν τον μήνα', money(issuedMonth), 'με ΦΠΑ'],
          ['ΦΠΑ μήνα', money(vatMonth), 'τιμολόγια μείον πιστωτικά'],
        ].map(([l, v, h]) => (
          <div key={l} className="rounded-[14px] border border-stone-line bg-white p-4 shadow-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal-600">{l}</p>
            <p className="mt-1 text-[22px] font-semibold tabular-nums leading-tight text-charcoal">{v}</p>
            <p className="mt-1 text-[12px] text-charcoal-600">{h}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Link href={`/financials/invoices${qs({})}`} className={`inline-flex h-8 items-center rounded-full border px-3 text-[13px] ${!kind ? 'border-forest bg-forest text-white' : 'border-stone-line text-charcoal hover:border-forest/30'}`}>Όλα</Link>
        {(['invoice', 'receipt', 'credit_note'] as DocKind[]).map((k) => (
          <Link key={k} href={`/financials/invoices${qs({ kind: k })}`} className={`inline-flex h-8 items-center rounded-full border px-3 text-[13px] ${kind === k ? 'border-forest bg-forest text-white' : 'border-stone-line text-charcoal hover:border-forest/30'}`}>{KIND_PLURAL[k]}</Link>
        ))}
      </div>

      <form className="grid rounded-2xl border border-stone-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end" method="get">
        {kind && <input type="hidden" name="kind" value={kind} />}
        <label className="block"><span className="eyebrow mb-1 block">Αναζήτηση</span><input className="input" name="q" defaultValue={searchParams.q ?? ''} placeholder="Αριθμός, πελάτης, email" /></label>
        <label className="block"><span className="eyebrow mb-1 block">Κατάσταση</span>
          <select className="input" name="status" defaultValue={searchParams.status ?? ''}>
            <option value="">Όλες</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="block"><span className="eyebrow mb-1 block">Από</span><input className="input" type="date" name="from" defaultValue={searchParams.from ?? ''} /></label>
        <label className="block"><span className="eyebrow mb-1 block">Έως</span><input className="input" type="date" name="to" defaultValue={searchParams.to ?? ''} /></label>
        <button className="inline-flex h-9 items-center justify-center rounded-[10px] bg-forest px-4 text-[14px] font-medium text-white hover:bg-forest/90">Φίλτρο</button>
      </form>

      <div className="overflow-x-auto rounded-2xl border border-stone-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        {rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <FileText size={22} className="mx-auto mb-2 text-charcoal-600/40" />
            <p className="text-sm text-charcoal-600/70">{missing ? 'Δεν υπάρχουν ακόμη παραστατικά.' : 'Δεν βρέθηκαν παραστατικά με αυτά τα φίλτρα.'}</p>
          </div>
        ) : (
          <InvoicesTable rows={rows} balances={Object.fromEntries(invoices.map((d) => [d.id, openOf(d)]))} refunds={Object.fromEntries(invoices.map((d) => [d.id, refundOf(d)]).filter(([, r]) => Number(r) > 0))} today={today} />
        )}
      </div>
    </div>
  );
}
