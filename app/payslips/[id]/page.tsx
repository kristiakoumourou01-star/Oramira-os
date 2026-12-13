import { requireProfile } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PrintButton } from '@/components/hr/PrintButton';
import { DownloadPayslipButton } from '@/components/hr/DownloadPayslipButton';
import { PayslipDocument } from '@/components/hr/PayslipDocument';
import { loadPayslipData } from '@/lib/payslip-data';

export const dynamic = 'force-dynamic';

/**
 * Εκκαθαριστικό σε δική του σελίδα (χωρίς μενού, για καθαρή εκτύπωση / PDF).
 * Το RLS επιστρέφει τη γραμμή μόνο στον ίδιο τον υπάλληλο (όταν έχει εγκριθεί) ή στο HR.
 */
export default async function PayslipPage({ params }: { params: { id: string } }) {
  const me = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const { data: slip } = await supabase.from('payslips').select('id, profile_id').eq('id', params.id).maybeSingle();
  if (!slip) notFound();
  const d = await loadPayslipData(slip.id);
  if (!d) notFound();
  const back = slip.profile_id === me.id ? '/account?tab=payslips' : '/hr?tab=salary';

  return (
    <div className="min-h-screen bg-stone p-3 sm:p-8">
      <div className="mx-auto mb-4 flex max-w-5xl items-center justify-between print:hidden">
        <Link href={back} className="inline-flex items-center gap-1 text-sm text-charcoal-600/70 hover:text-forest">
          <ArrowLeft size={14} strokeWidth={1.75} /> Πίσω
        </Link>
        <div className="flex items-center gap-2">
          <DownloadPayslipButton payslipId={slip.id} />
          <PrintButton />
        </div>
      </div>
      <div className="force-light mx-auto max-w-5xl overflow-x-auto rounded-md border border-stone-line bg-white shadow-soft print:border-0 print:shadow-none">
        <div className="min-w-[760px]"><PayslipDocument d={d} /></div>
      </div>
    </div>
  );
}
