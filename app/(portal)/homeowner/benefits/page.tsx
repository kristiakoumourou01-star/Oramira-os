import { requireRole } from '@/lib/auth';
import { loadBenefitsFor } from '@/lib/benefits';
import { BenefitsWallet } from '@/components/marketing/BenefitsWallet';

export const dynamic = 'force-dynamic';

/** Benefits: εκπτώσεις συνεργατών για τους πελάτες μας, με χάρτη. */
export default async function BenefitsPage() {
  const profile = await requireRole(['homeowner', 'admin', 'sales', 'management']);
  const rows = await loadBenefitsFor(profile.role === 'homeowner' ? 'homeowner' : 'staff');
  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl text-charcoal">Benefits</h1>
        <p className="mt-1 text-sm text-charcoal-600">Αποκλειστικές εκπτώσεις από τους συνεργάτες μας για εσάς.</p>
      </div>
      <BenefitsWallet rows={rows} />
    </div>
  );
}
