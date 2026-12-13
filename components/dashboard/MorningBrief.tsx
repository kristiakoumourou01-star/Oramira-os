import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { buildMorningBrief } from '@/lib/morning-brief';
import { MorningBriefEmailButton } from './MorningBriefEmailButton';
import { formatWeekdayLongDate } from '@/lib/format';

const TONE: Record<string, string> = {
  urgent: 'text-signal-danger',
  info: 'text-forest',
  good: 'text-champagne-600',
};

/**
 * AI Morning Brief — the first card in My Workspace. A personal executive
 * digest of the day: meetings, overdue work, hot leads, approvals, deadlines.
 * Deterministic and RLS-scoped (each user sees only their own operational load).
 */
export async function MorningBrief({ supabase, profileId, name, action }: {
  supabase: SupabaseClient<Database>;
  profileId: string;
  name: string;
  action?: React.ReactNode;
}) {
  const brief = await buildMorningBrief(supabase, profileId);
  // Ο server τρέχει σε UTC: η ώρα του χαιρετισμού υπολογίζεται σε ώρα Κύπρου.
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Nicosia' }).format(new Date())) % 24;
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const first = name.split(' ')[0] || '';

  return (
    <div className="relative mb-4 overflow-hidden rounded-[20px] bg-white bg-gradient-to-br from-forest/[0.06] to-forest/[0.12] p-5 shadow-[0_2px_8px_rgb(var(--c-forest)/0.06),0_24px_60px_rgb(var(--c-forest)/0.12),inset_0_0_0_1px_rgb(var(--c-forest)/0.06)]">
      {/* Green hero wash */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-forest/[0.05] to-transparent" />
      <div className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-forest/[0.10] blur-3xl" />
      <div className="pointer-events-none absolute -left-16 -bottom-16 h-48 w-48 rounded-full bg-champagne/[0.16] blur-3xl" />

      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div>
            <p className="figure text-[11px] font-semibold uppercase tracking-[0.16em] text-forest/70">{formatWeekdayLongDate(new Date())}</p>
            <h3 className="font-display text-[30px] leading-[1.1] tracking-tight text-forest"><span>{greeting}</span>{first && <>, <span data-no-tr>{first}</span></>}</h3>
            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-charcoal-600/90">
              {brief.summaryParts.map((p, i) => (
                <span key={i}>{i > 0 && '; '}<span>{p}</span></span>
              ))}
              {'. '}<span>{brief.priority}</span>
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">{action}<MorningBriefEmailButton /></div>
      </div>

      {brief.stats.length > 0 && (
        <div className="relative mt-4 flex flex-wrap gap-2.5">
          {brief.stats.map((s) => (
            <Link key={s.key} href={s.href} className={`group flex items-center gap-2.5 rounded-2xl bg-white/70 px-3.5 py-2.5 shadow-[0_1px_3px_rgb(var(--c-forest)/0.05),inset_0_0_0_1px_rgb(var(--c-forest)/0.05)] backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:bg-white hover:shadow-[0_10px_26px_rgb(var(--c-forest)/0.14)] ${TONE[s.tone]}`}>
              <span className="figure text-[26px] font-semibold leading-none">{s.count}</span>
              <span className="text-[13px] font-medium leading-tight text-charcoal-600/85">{s.label}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
