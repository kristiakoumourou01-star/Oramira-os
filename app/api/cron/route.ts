import { NextResponse, type NextRequest } from 'next/server';
import { runAllJobs, runJob, JOB_KEYS } from '@/lib/automations';
import { safeEqual } from '@/lib/public-guard';

/**
 * Automation Center cron entrypoint. Called by Supabase pg_cron (migration 0070,
 * public.call_app_cron) — or Vercel Cron on a paid plan. Self-guards
 * with CRON_SECRET — accepted ONLY as `Authorization: Bearer <secret>` (Vercel
 * Cron, pg_cron's call_app_cron and the Edge Function all send it that way; the
 * old `?key=` query form is gone so the secret never lands in access logs).
 * Pass `?job=<key>` to run a single automation, otherwise all scheduled jobs
 * run. Every run is logged to automation_runs; a job already running elsewhere
 * is skipped (lock in runJob, migration 0132).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  // Χωρίς CRON_SECRET: ανοιχτό μόνο τοπικά (npm run dev). Σε Vercel κλειστό,
  // αλλιώς οποιοσδήποτε θα μπορούσε να τρέχει τις εργασίες.
  if (!secret) return process.env.NODE_ENV !== 'production';
  return safeEqual(request.headers.get('authorization'), `Bearer ${secret}`);
}

async function handle(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const job = new URL(request.url).searchParams.get('job');
  try {
    if (job) {
      if (!JOB_KEYS.includes(job)) return NextResponse.json({ error: `Unknown job: ${job}` }, { status: 400 });
      const result = await runJob(job, 'cron');
      return NextResponse.json({ ok: true, job, result });
    }
    const results = await runAllJobs('cron');
    return NextResponse.json({ ok: true, results });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? 'Cron failed' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  return handle(request);
}
export async function POST(request: NextRequest) {
  return handle(request);
}
