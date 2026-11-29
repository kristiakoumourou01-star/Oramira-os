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
  const color = /^#[0-9a-f]{3,8}$/i.test(info.color ?? '') ? info.color! : '#3C5855';
  const L = CARD_LABELS[lang];
  const phone = info.phone.trim(), email = info.email.trim(), web = info.website.trim();
  const digits = phone.replace(/[^\d+]/g, '');
  const webHref = web ? (/^https?:\/\//i.test(web) ? web : `https://${web}`) : '';
  const webText = web.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const btn = (href: string, icon: string, label: string, sub: string) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 6px 6px 0;padding:7px 12px;border:1px solid ${color};border-radius:999px;color:${color};text-decoration:none;font-size:12px;line-height:1.2;white-space:nowrap">`
    + `${icon}&nbsp;<strong>${esc(label)}</strong>${sub ? ` <span style="color:#6b6b6b">${esc(sub)}</span>` : ''}</a>`;
  const buttons = [
    phone && btn(`tel:${digits}`, '&#128222;', L.call, phone),
    phone && btn(`https://wa.me/${digits.replace(/^\+/, '')}`, '&#128172;', L.wa, ''),
    web && btn(webHref, '&#127760;', L.site, webText),
    email && btn(`mailto:${email}`, '&#9993;', L.mail, email),
  ].filter(Boolean).join('');
  return `<div ${MARK} style="margin-top:28px">`
    + (s ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate;border:1px solid #e7e5df;border-radius:14px;background:#fafaf8;width:100%;max-width:520px"><tr>`
      + `<td style="width:6px;background:${color};border-radius:14px 0 0 14px"></td>`
      + `<td style="padding:14px 16px;font-family:Arial,Helvetica,sans-serif">`
      + `<div style="font-size:15px;font-weight:700;color:#222;margin-bottom:${buttons ? '10px' : '0'}">${esc(s)}</div>`
      + (buttons ? `<div>${buttons}</div>` : '')
      + `</td></tr></table>` : '')
    + (marketing ? `<div style="margin-top:10px;font-size:11px;line-height:1.5;color:#9a9a9a">${esc(UNSUB[lang])}</div>` : '')
    + '</div>';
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
    return footer ? `${body}${footer}` : body;
  }
  return textWithSignature(body, info.signature);
}

/** Για τις προεπισκοπήσεις: οι γραμμές της υπογραφής σε απλό κείμενο. */
export function previewFooter(channel: string, info: SignatureInfo | null, lang: MsgLang, marketing: boolean): string[] {
  if (!info || channel === 'push') return [];
  if (channel !== 'email') return info.signature.trim() ? [`— ${info.signature.trim()}`] : [];
  return [info.signature.trim(), [info.phone, info.email, info.website].filter((x) => x.trim()).join(' · '), marketing ? UNSUB[lang] : ''].filter(Boolean);
}
