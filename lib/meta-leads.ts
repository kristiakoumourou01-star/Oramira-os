import { intakeInboundLead } from '@/lib/intake';

const BUDGET_KEYS = /budget|price|invest|spend|afford|finance|προϋπολογ|бюджет/i;
const TIMELINE_KEYS = /timeline|timeframe|when|move|ready|purchase|buy.*when|how soon|πότε|когда/i;
const META_KEYS = /^(campaign|campaign_name|adset|adset_name|ad|ad_name|form|form_name|page|page_name|platform|leadgen_id|lead_id|id|created_time|key|is_organic)$/i;

/** "€250,000", "300k", "1.2m" → 250000 / 300000 / 1200000. */
function parseAmount(token: string): number | null {
  const m = token.replace(/[, ]/g, '').match(/([\d.]+)\s*([km])?/i);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (m[2]?.toLowerCase() === 'k') n *= 1_000;
  if (m[2]?.toLowerCase() === 'm') n *= 1_000_000;
  return Number.isNaN(n) ? null : Math.round(n);
}

function parseBudget(s: string): { min?: number; max?: number } {
  const nums = (s.match(/[\d][\d.,]*\s*[km]?/gi) ?? []).map(parseAmount).filter((n): n is number => n != null && n >= 1000);
  if (nums.length >= 2) { const sorted = nums.sort((a, b) => a - b); return { min: sorted[0], max: sorted[sorted.length - 1] }; }
  if (nums.length === 1) return { max: nums[0] };
  return {};
}

/**
 * Lead από φόρμα διαφήμισης Facebook / Instagram (μέσω Make ή Zapier).
 * Δέχεται είτε τα πεδία «ίσια» (full_name, email, phone_number, …) είτε τη μορφή
 * του Meta (field_data: [{ name, values }]). Κρατά καμπάνια / διαφήμιση / φόρμα στο μήνυμα.
 */
export async function intakeMetaLead(body: Record<string, any>) {
  const fields: Record<string, string> = {};
  for (const f of Array.isArray(body.field_data) ? body.field_data : []) {
    const v = Array.isArray(f?.values) ? f.values[0] : f?.value;
    if (f?.name && v != null && String(v).trim()) fields[String(f.name)] = String(v);
  }
  for (const [k, v] of Object.entries(body)) {
    if (k === 'field_data' || v == null || typeof v === 'object') continue;
    if (String(v).trim()) fields[k] = String(v);
  }

  let name: string | undefined, first: string | undefined, last: string | undefined, email: string | undefined, phone: string | undefined;
  let budgetMin: number | undefined, budgetMax: number | undefined, timeline: string | undefined;
  const extras: string[] = [];
  for (const [k0, v] of Object.entries(fields)) {
    const k = k0.toLowerCase().trim().replace(/\s+/g, '_');
    if (META_KEYS.test(k)) continue;
    if (k === 'full_name' || k === 'name') name = v;
    else if (k === 'first_name') first = v;
    else if (k === 'last_name') last = v;
    else if (k === 'email') email = v.toLowerCase().trim();
    else if (k === 'phone_number' || k === 'phone' || k === 'mobile') phone = v;
    else if (BUDGET_KEYS.test(k)) { const b = parseBudget(v); budgetMin = b.min; budgetMax = b.max; extras.push(`Budget: ${v}`); }
    else if (TIMELINE_KEYS.test(k)) { timeline = v; extras.push(`Timeline: ${v}`); }
    else extras.push(`${k0.replace(/_/g, ' ')}: ${v.slice(0, 500)}`);
  }
  const pickAny = (...keys: string[]) => keys.map((k) => fields[k]).find((v) => v && v.trim());
  const campaign = pickAny('campaign_name', 'campaign');
  const ad = pickAny('ad_name', 'ad');
  const form = pickAny('form_name', 'form');
  const platform = (pickAny('platform') ?? '').toLowerCase();
  const head = [campaign && `Καμπάνια: ${campaign}`, ad && `Διαφήμιση: ${ad}`, form && `Φόρμα: ${form}`].filter(Boolean) as string[];

  if (!email && !phone) return { ok: false as const, error: 'email or phone required' };
  const res = await intakeInboundLead({
    channel: platform.startsWith('ig') || platform.includes('instagram') ? 'instagram' : 'facebook',
    source: 'meta',
    externalId: pickAny('leadgen_id', 'lead_id', 'id'),
    name: name ?? ([first, last].filter(Boolean).join(' ') || undefined),
    email, phone, budgetMin, budgetMax, timeline,
    message: [...head, ...extras].join('\n') || undefined,
  });
  return { ok: true as const, ...res };
}
