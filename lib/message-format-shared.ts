/**
 * Μορφή κάθε εξερχόμενου μηνύματος προς πελάτες (client-safe):
 *  - γλώσσα: ο πελάτης παίρνει την ελληνική ή την αγγλική εκδοχή
 *  - υπογραφή στο τέλος (Ρυθμίσεις → Επικοινωνία, π.χ. «Oramira Ltd»)
 */

export type MsgLang = 'el' | 'en';

/** contacts.preferred_language: 'el' → ελληνικά, οτιδήποτε άλλο (en, ru, …) → αγγλικά. */
export const langOf = (pref: string | null | undefined): MsgLang => (String(pref ?? '').toLowerCase().startsWith('el') ? 'el' : 'en');

/** Η εκδοχή της γλώσσας· αν είναι κενή, η άλλη. */
export function pickText(el: string | null | undefined, en: string | null | undefined, lang: MsgLang): string {
  const a = (el ?? '').trim(), b = (en ?? '').trim();
  return lang === 'en' ? (b ? en! : el ?? '') : (a ? el! : en ?? '');
}

export interface SignatureInfo {
  /** «Υπογραφή μηνυμάτων», π.χ. «Oramira Ltd». Κενό = χωρίς υπογραφή. */
  signature: string;
  phone: string; email: string; website: string;
  /** Χρώμα εταιρείας για τα κουμπιά της υπογραφής (hex). */
  color?: string;
  /** Η διεύθυνση της εφαρμογής (για τα εικονίδια / το logo της υπογραφής). */
  baseUrl?: string;
  /** Η εταιρεία έχει logo. */
  hasLogo?: boolean;
}
export const DEFAULT_SIGNATURE = 'Oramira Ltd';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const MARK = 'data-oramira-signature';

const UNSUB: Record<MsgLang, string> = {
  el: 'Λαμβάνετε αυτό το μήνυμα επειδή είστε πελάτης ή έχετε δηλώσει ενδιαφέρον. Για να μη λαμβάνετε άλλα μηνύματα, απαντήστε «STOP».',
  en: 'You are receiving this message as a customer or because you expressed interest. To stop receiving messages, reply "STOP".',
};

/** Το κείμενο της υπογραφής για SMS / WhatsApp: τελευταία γραμμή «— Oramira Ltd» (όχι διπλή). */
export function textWithSignature(text: string, sig: string): string {
  const s = sig.trim();
  const t = text.trimEnd();
  if (!s || t.endsWith(s)) return text;
  return `${t}\n— ${s}`;
}

const CARD_LABELS: Record<MsgLang, { call: string; site: string; mail: string; wa: string }> = {
  el: { call: 'Τηλέφωνο', site: 'Ιστοσελίδα', mail: 'Email', wa: 'WhatsApp' },
  en: { call: 'Call', site: 'Website', mail: 'Email', wa: 'WhatsApp' },
};

/**
 * Υποσέλιδο email: «κάρτα» της εταιρείας με κουμπιά που πατιούνται
 * (τηλέφωνο, WhatsApp, ιστοσελίδα, email) και, στα marketing, γραμμή διαγραφής.
 * Απλό HTML με πίνακα, ώστε να φαίνεται σωστά σε Gmail / Outlook / κινητό.
 */
export function emailFooterHtml(info: SignatureInfo, lang: MsgLang, marketing: boolean): string {
  const s = info.signature.trim();
  if (!s && !marketing) return '';
  const color = /^#[0-9a-f]{6}$/i.test(info.color ?? '') ? info.color! : '#2F6F6A';
  const L = CARD_LABELS[lang];
  const phone = info.phone.trim(), email = info.email.trim(), web = info.website.trim();
  const digits = phone.replace(/[^\d+]/g, '');
  const webHref = web ? (/^https?:\/\//i.test(web) ? web : `https://${web}`) : '';
  const webText = web.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const base = (info.baseUrl ?? '').replace(/\/$/, '');
  const FALLBACK: Record<string, string> = { phone: '&#128222;', whatsapp: '&#128172;', web: '&#127760;', mail: '&#9993;' };
  // Εικονίδιο σε κύκλο στο χρώμα της εταιρείας (PNG από την εφαρμογή· αλλιώς απλό σύμβολο).
  const icon = (k: string) => base
    ? `<img src="${esc(`${base}/api/public/email-icon?i=${k}&c=${color.slice(1)}`)}" width="22" height="22" alt="" style="display:block;border:0;width:22px;height:22px">`
    : `<span style="font-size:15px">${FALLBACK[k]}</span>`;
  const font = 'font-family:Arial,Helvetica,sans-serif';
  const row = (k: string, href: string, text: string) =>
    `<tr><td style="padding:3px 10px 3px 0;vertical-align:middle"><a href="${esc(href)}" style="text-decoration:none">${icon(k)}</a></td>`
    + `<td style="padding:3px 0;vertical-align:middle;${font};font-size:13px"><a href="${esc(href)}" style="color:#333333;text-decoration:none">${esc(text)}</a></td></tr>`;
  const rows = [
    phone && row('phone', `tel:${digits}`, phone),
    phone && row('whatsapp', `https://wa.me/${digits.replace(/^\+/, '')}`, L.wa),
    web && row('web', webHref, webText),
    email && row('mail', `mailto:${email}`, email),
  ].filter(Boolean).join('');
  // Το logo της εταιρείας είναι για σκούρο φόντο· στο λευκό email μπαίνει μόνο το όνομα.
  const logo = '';
  // Απαλή απόχρωση του κύριου χρώματος για το φόντο της κάρτας (ξεχωρίζει, ταιριάζει με την παλέτα).
  const tint = (t: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) + (255 - parseInt(color.slice(i, i + 2), 16)) * t).toString(16).padStart(2, '0')).join('');
  void logo;
  return `<div ${MARK} style="margin-top:26px">`
    + (s ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate;width:100%;max-width:520px;background:${tint(0.92)};border:1px solid ${tint(0.75)};border-left:4px solid ${color};border-radius:10px"><tr><td style="padding:16px 18px">`
      + `<div style="${font};font-size:17px;font-weight:700;color:${color};letter-spacing:.3px">${esc(s)}</div>`
      + `<div style="width:36px;height:2px;background:${color};margin:8px 0 10px;line-height:2px;font-size:0">&nbsp;</div>`
      + (rows ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows}</table>` : '')
      + `</td></tr></table>` : '')
    + (marketing ? `<div style="margin-top:14px;${font};font-size:11px;line-height:1.5;color:#9a9a9a">${esc(UNSUB[lang])}</div>` : '')
    + '</div>';
}

/**
 * Επαγγελματική μορφή email: λευκή κάρτα στο κέντρο (έως 600px), λεπτή γραμμή
 * στο χρώμα της εταιρείας επάνω, ευανάγνωστη γραμματοσειρά. Πίνακες + inline
 * styles για Gmail / Outlook / κινητό.
 */
export function emailLayout(inner: string, info: SignatureInfo | null): string {
  if (inner.includes('data-oramira-layout')) return inner;
  const color = /^#[0-9a-f]{6}$/i.test(info?.color ?? '') ? info!.color! : '#2F6F6A';
  // Κείμενο πριν την πρώτη παράγραφο (π.χ. «Αγαπητέ/ή …,») γίνεται κι αυτό παράγραφος.
  const lead = /^([^<]+)(<p>)/.exec(inner);
  if (lead) inner = `<p>${lead[1].trim()}</p>${inner.slice(lead[1].length)}`;
  const body = inner.replace(/<p>/g, '<p style="margin:0 0 14px">').replace(/<ul>/g, '<ul style="margin:0 0 14px;padding-left:20px">').replace(/<li>/g, '<li style="margin:0 0 6px">');
  return `<div data-oramira-layout style="background:#f4f5f4;padding:24px 12px;margin:0">`
    + `<table role="presentation" align="center" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:separate;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e6e8e6;border-radius:12px;overflow:hidden">`
    + `<tr><td style="height:4px;line-height:4px;font-size:0;background:${color}">&nbsp;</td></tr>`
    + `<tr><td style="padding:28px 32px 26px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#2b2b2b">${body}</td></tr>`
    + `</table></div>`;
}

/** Βάζει την υπογραφή στο σώμα, ανάλογα με το κανάλι. Το push μένει ως έχει. */
export function withSignature(body: string, channel: string, info: SignatureInfo | null, opts: { lang?: MsgLang; marketing?: boolean } = {}): string {
  if (!info || channel === 'push') return body;
  if (channel === 'email') {
    if (body.includes(MARK)) return body;
    // Απλό κείμενο → HTML, ώστε οι αλλαγές γραμμής να μη χαθούν μαζί με το υποσέλιδο.
    if (!/<[a-z][\s\S]*>/i.test(body)) body = esc(body).replace(/\n/g, '<br>');
    const plain = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const sig = info.signature.trim();
    // Αν το κείμενο τελειώνει ήδη με την υπογραφή, μπαίνουν μόνο τα στοιχεία επικοινωνίας.
    const footer = emailFooterHtml(sig && plain.endsWith(sig) ? { ...info, signature: '' } : info, opts.lang ?? 'el', !!opts.marketing);
    return emailLayout(footer ? `${body}${footer}` : body, info);
  }
  return textWithSignature(body, info.signature);
}

/** Για τις προεπισκοπήσεις: οι γραμμές της υπογραφής σε απλό κείμενο. */
export function previewFooter(channel: string, info: SignatureInfo | null, lang: MsgLang, marketing: boolean): string[] {
  if (!info || channel === 'push') return [];
  if (channel !== 'email') return info.signature.trim() ? [`— ${info.signature.trim()}`] : [];
  return [info.signature.trim(), [info.phone, info.email, info.website].filter((x) => x.trim()).join(' · '), marketing ? UNSUB[lang] : ''].filter(Boolean);
}
