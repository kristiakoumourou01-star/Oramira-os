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
  instagram?: string; facebook?: string; linkedin?: string;
  /** Υπότιτλος κάτω από την επωνυμία (π.χ. «Real Estate Development · Limassol, Cyprus»). */
  tagline?: string;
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
  // Σκούρο κυπαρισσί (ή το χρώμα υπογραφής των Ρυθμίσεων).
  const color = /^#[0-9a-f]{6}$/i.test(info.color ?? '') ? info.color! : '#1E3A2F';
  const phone = info.phone.trim(), web = info.website.trim();
  const digits = phone.replace(/[^\d+]/g, '');
  const url = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);
  const short = (u: string) => u.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const base = (info.baseUrl ?? '').replace(/\/$/, '');
  const font = 'font-family:Arial,Helvetica,sans-serif';
  // Κουμπάκια social: λευκό εικονίδιο σε τετράγωνο στο χρώμα της εταιρείας.
  const btn = (k: string, href: string, label: string) => (base
    ? `<a href="${esc(href)}" title="${esc(label)}" style="display:inline-block;margin:0 6px 0 0;text-decoration:none"><img src="${esc(`${base}/api/public/email-icon?i=${k}&s=box&v=3&c=${color.slice(1)}`)}" width="22" height="22" alt="${esc(label)}" style="display:block;border:0;width:22px;height:22px"></a>`
    : `<a href="${esc(href)}" style="color:${color};text-decoration:none;margin-right:8px;font-size:12px">${esc(label)}</a>`);
  const ig = (info.instagram ?? '').trim(), fb = (info.facebook ?? '').trim(), li = (info.linkedin ?? '').trim();
  const social = [
    fb && btn('facebook', url(fb), 'Facebook'),
    ig && btn('instagram', url(ig), 'Instagram'),
    li && btn('linkedin', url(li), 'LinkedIn'),
    phone && btn('whatsapp', `https://wa.me/${digits.replace(/^\+/, '')}`, 'WhatsApp'),
  ].filter(Boolean).join('');
  // Τηλέφωνο & ιστοσελίδα με μικρό στρογγυλό εικονίδιο (εικόνα: το κυπαρισσί μένει ίδιο και σε dark mode).
  const mini = (k: string) => (base ? `<img src="${esc(`${base}/api/public/email-icon?i=${k}&s=box&v=3&c=${color.slice(1)}`)}" width="16" height="16" alt="" style="display:inline-block;vertical-align:middle;border:0;width:16px;height:16px;margin:0 6px 0 0">` : '');
  const contact = [
    phone && `<a href="tel:${esc(digits)}" style="color:#444444;text-decoration:none;white-space:nowrap">${mini('phone')}<span style="vertical-align:middle">${esc(phone)}</span></a>`,
    web && `<a href="${esc(url(web))}" style="color:#444444;text-decoration:none;white-space:nowrap">${mini('web')}<span style="vertical-align:middle">${esc(short(web))}</span></a>`,
  ].filter(Boolean).join('&nbsp;&nbsp;&nbsp;');
  const tagline = (info.tagline ?? '').trim();
  const logo = base && info.hasLogo ? `<td style="padding:0 14px 0 0;vertical-align:middle"><img src="${esc(`${base}/api/public/brand-logo?v=2`)}" width="56" height="56" alt="${esc(s)}" style="display:block;border:0;width:56px;height:56px"></td>` : '';
  return `<div ${MARK} style="margin-top:22px">`
    + (s ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;${font}"><tr>${logo}`
      + (base ? `<td style="padding:0;vertical-align:middle;width:2px"><img src="${esc(`${base}/api/public/email-icon?i=bar&c=${color.slice(1)}`)}" width="2" height="72" alt="" style="display:block;border:0;width:2px;height:72px"></td>` : '')
      + `<td style="${base ? '' : `border-left:2px solid ${color};`}padding:0 0 0 14px;vertical-align:middle">`
      + `<div style="font-size:15px;font-weight:bold;color:#222222">${esc(s)}</div>`
      + (tagline ? `<div style="font-size:12px;color:#777777;margin:2px 0 0">${esc(tagline)}</div>` : '')
      + (contact ? `<div style="font-size:12px;color:#444444;margin:6px 0 0">${contact}</div>` : '')
      + (social ? `<div style="margin:8px 0 0">${social}</div>` : '')
      + `</td></tr></table>` : '')
    + (marketing ? `<div style="margin-top:14px;${font};font-size:11px;line-height:1.5;color:#9a9a9a">${esc(UNSUB[lang])}</div>` : '')
    + '</div>';
}

/**
 * Επαγγελματική μορφή email: λευκή κάρτα στο κέντρο (έως 600px), λεπτή γραμμή
 * στο χρώμα της εταιρείας επάνω, ευανάγνωστη γραμματοσειρά. Πίνακες + inline
 * styles για Gmail / Outlook / κινητό.
 */
export function emailLayout(inner: string, _info: SignatureInfo | null): string {
  if (inner.includes('data-oramira-layout')) return inner;
  // Απλό, «ανθρώπινο» email: λευκό, χωρίς κουτιά· μόνο ευανάγνωστη γραμματοσειρά και κενά.
  const lead = /^([^<]+)(<p>)/.exec(inner);
  if (lead) inner = `<p>${lead[1].trim()}</p>${inner.slice(lead[1].length)}`;
  const body = inner.replace(/<p>/g, '<p style="margin:0 0 14px">').replace(/<ul>/g, '<ul style="margin:0 0 14px;padding-left:20px">').replace(/<li>/g, '<li style="margin:0 0 6px">');
  return `<div data-oramira-layout style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#222222;max-width:620px">${body}</div>`;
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
