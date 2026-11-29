/**
 * Provider abstraction for outbound messaging — deliberately provider-agnostic.
 *
 * A channel adapter implements `send(to, payload)`. `getChannelAdapter(channel)`
 * is the registry: it picks an adapter from configured env credentials, falling
 * back to the LogAdapter (which captures the message without a live provider).
 * Adding a provider is a new adapter + a registry branch — no caller changes.
 * Server-only (reads secrets, never imported into the client).
 *
 * WhatsApp: Meta Cloud API or Twilio. Email: Resend or Postmark. SMS: Twilio.
 */

export type Channel = 'whatsapp' | 'email' | 'sms';

export interface SendResult {
  status: 'queued' | 'sent' | 'failed';
  provider: string;
  providerMessageId?: string | null;
  error?: string;
}

export interface ChannelAdapter {
  provider: string;
  /** `from`: όνομα αποστολέα (email: εμφανιζόμενο όνομα· SMS: alphanumeric sender ID έως 11 λατινικούς χαρακτήρες). */
  send(to: string, payload: { subject?: string | null; body: string; from?: string | null }): Promise<SendResult>;
}

/** Default adapter — captures the message but performs no live send. */
const logAdapter: ChannelAdapter = {
  provider: 'log',
  async send() {
    // No external provider configured — the message is recorded by the comms
    // service with status 'queued' so it's visible and re-sendable once a real
    // provider is connected.
    return { status: 'queued', provider: 'log' };
  },
};

// ── WhatsApp: Meta Cloud API ──
const metaWhatsAppAdapter: ChannelAdapter = {
  provider: 'meta',
  async send(to, payload) {
    try {
      const phoneId = process.env.META_WHATSAPP_PHONE_ID!;
      const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.META_WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace(/[^\d+]/g, ''), type: 'text', text: { body: payload.body } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { status: 'failed', provider: 'meta', error: data?.error?.message ?? `HTTP ${res.status}` };
      return { status: 'sent', provider: 'meta', providerMessageId: data?.messages?.[0]?.id ?? null };
    } catch (err: any) {
      return { status: 'failed', provider: 'meta', error: err?.message ?? 'send failed' };
    }
  },
};

// ── WhatsApp: Twilio ──
const twilioWhatsAppAdapter: ChannelAdapter = {
  provider: 'twilio',
  async send(to, payload) {
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID!;
      const from = process.env.TWILIO_WHATSAPP_FROM ?? 'whatsapp:+14155238886';
      const form = new URLSearchParams({ From: from, To: `whatsapp:${to.replace(/[^\d+]/g, '')}`, Body: payload.body });
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { status: 'failed', provider: 'twilio', error: data?.message ?? `HTTP ${res.status}` };
      return { status: 'sent', provider: 'twilio', providerMessageId: data?.sid ?? null };
    } catch (err: any) {
      return { status: 'failed', provider: 'twilio', error: err?.message ?? 'send failed' };
    }
  },
};

// ── SMS: Twilio (TWILIO_SMS_FROM = αριθμός ή alphanumeric sender, ή TWILIO_MESSAGING_SERVICE_SID) ──
const twilioSmsAdapter: ChannelAdapter = {
  provider: 'twilio',
  async send(to, payload) {
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID!;
      const form = new URLSearchParams({ To: to.replace(/[^\d+]/g, ''), Body: payload.body });
      const alpha = smsSenderId(payload.from);
      if (alpha) form.set('From', alpha);
      else if (process.env.TWILIO_MESSAGING_SERVICE_SID) form.set('MessagingServiceSid', process.env.TWILIO_MESSAGING_SERVICE_SID);
      else form.set('From', process.env.TWILIO_SMS_FROM ?? 'Oramira');
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { status: 'failed', provider: 'twilio', error: data?.message ?? `HTTP ${res.status}` };
      return { status: 'sent', provider: 'twilio', providerMessageId: data?.sid ?? null };
    } catch (err: any) {
      return { status: 'failed', provider: 'twilio', error: err?.message ?? 'send failed' };
    }
  },
};

/** «Όνομα <διεύθυνση>» με το όνομα αποστολέα που δόθηκε (η διεύθυνση μένει αυτή του παρόχου). */
function withName(configured: string, name?: string | null): string {
  const n = (name ?? '').replace(/[<>"\r\n]/g, '').trim();
  if (!n) return configured;
  const addr = configured.match(/<([^>]+)>/)?.[1] ?? configured.trim();
  return `"${n}" <${addr}>`;
}
/** Alphanumeric sender ID για SMS: 1–11 λατινικά γράμματα / ψηφία, με τουλάχιστον ένα γράμμα. */
export function smsSenderId(v?: string | null): string | null {
  const s = (v ?? '').trim();
  return /^[A-Za-z0-9 ]{1,11}$/.test(s) && /[A-Za-z]/.test(s) ? s : null;
}

// ── Email: Resend ──
const resendEmailAdapter: ChannelAdapter = {
  provider: 'resend',
  async send(to, payload) {
    try {
      const { Resend } = await import('resend');
      const resend = new Resend(process.env.RESEND_API_KEY);
      const res = await resend.emails.send({
        from: withName(process.env.RESEND_FROM_ADDRESS ?? 'Oramira <notifications@oramira.com>', payload.from),
        to,
        subject: payload.subject ?? 'Oramira',
        html: payload.body,
      });
      return { status: 'sent', provider: 'resend', providerMessageId: (res as any)?.data?.id ?? null };
    } catch (err: any) {
      return { status: 'failed', provider: 'resend', error: err?.message ?? 'send failed' };
    }
  },
};

// ── Email: Postmark ──
const postmarkEmailAdapter: ChannelAdapter = {
  provider: 'postmark',
  async send(to, payload) {
    try {
      const res = await fetch('https://api.postmarkapp.com/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'x-postmark-server-token': process.env.POSTMARK_SERVER_TOKEN!,
        },
        body: JSON.stringify({
          From: withName(process.env.POSTMARK_FROM_ADDRESS ?? 'notifications@oramira.com', payload.from),
          To: to,
          Subject: payload.subject ?? 'Oramira',
          HtmlBody: payload.body,
          MessageStream: process.env.POSTMARK_MESSAGE_STREAM ?? 'outbound',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { status: 'failed', provider: 'postmark', error: data?.Message ?? `HTTP ${res.status}` };
      return { status: 'sent', provider: 'postmark', providerMessageId: data?.MessageID ?? null };
    } catch (err: any) {
      return { status: 'failed', provider: 'postmark', error: err?.message ?? 'send failed' };
    }
  },
};

// ── Email: από το Gmail της εταιρείας (δωρεάν), όταν δεν υπάρχει Resend / Postmark ──
// Στέλνει από τον λογαριασμό Google ενός admin που έχει συνδέσει Google (π.χ. info@oramiraltd.com).
const gmailEmailAdapter: ChannelAdapter = {
  provider: 'gmail',
  async send(to, payload) {
    try {
      const { createSupabaseServiceRoleClient } = await import('@/lib/supabase/server');
      const svc = createSupabaseServiceRoleClient();
      const { data: conns } = await svc.from('calendar_connections').select('profile_id, updated_at, profiles!inner(role)').eq('provider', 'google').eq('profiles.role', 'admin').order('updated_at', { ascending: false }).limit(3);
      const { sendViaGmail } = await import('@/lib/gmail-send');
      const html = /<[a-z][\s\S]*>/i.test(payload.body) ? payload.body : payload.body.replace(/\n/g, '<br>');
      for (const c of (conns ?? []) as any[]) {
        if (await sendViaGmail(c.profile_id, to, payload.subject ?? 'Oramira', html, payload.from)) return { status: 'sent', provider: 'gmail' };
      }
      return { status: 'queued', provider: 'log' };
    } catch (err: any) {
      return { status: 'failed', provider: 'gmail', error: err?.message ?? 'send failed' };
    }
  },
};

/**
 * Registry. Env-driven: the first provider with credentials wins, else the log
 * adapter. The `integrations` table is the future home for admin-configured
 * credentials surfaced through the UI.
 */
/** Υπάρχει πραγματική υπηρεσία αποστολής για το κανάλι (όχι μόνο καταγραφή); */
export function channelConfigured(channel: Channel): boolean {
  return getChannelAdapter(channel) !== logAdapter;
}

export function getChannelAdapter(channel: Channel): ChannelAdapter {
  if (channel === 'whatsapp') {
    if (process.env.META_WHATSAPP_TOKEN && process.env.META_WHATSAPP_PHONE_ID) return metaWhatsAppAdapter;
    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) return twilioWhatsAppAdapter;
    return logAdapter;
  }
  if (channel === 'sms') {
    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_SMS_FROM || process.env.TWILIO_MESSAGING_SERVICE_SID)) return twilioSmsAdapter;
    return logAdapter;
  }
  if (channel === 'email') {
    if (process.env.RESEND_API_KEY) return resendEmailAdapter;
    if (process.env.POSTMARK_SERVER_TOKEN) return postmarkEmailAdapter;
    return gmailEmailAdapter;
  }
  return logAdapter;
}
