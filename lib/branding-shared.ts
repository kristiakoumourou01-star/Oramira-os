/**
 * Oramira OS — dynamic branding (PURE / client-safe half).
 *
 * Types, defaults, the font catalog, color math, and the CSS-variable builder
 * — everything with no server dependency, so Client Components (the branding
 * form + live preview) can import it without pulling server-only code into the
 * browser bundle. The server loader lives in lib/branding.ts.
 *
 * Tailwind's brand tokens (forest/champagne/sand/stone/charcoal) are backed by
 * these CSS variables (tailwind.config.ts), so overriding a variable recolors
 * every `bg-forest`, `text-champagne`, etc. The darker/lighter shades are
 * DERIVED here from the chosen colors, so a rebrand stays coherent.
 */

export type ContentWidth = 'standard' | 'wide' | 'full';
export type Density = 'comfortable' | 'compact';

export interface Branding {
  companyName: string;
  logoUrl: string | null;
  colorPrimary: string;
  colorAccent: string;
  colorSecondary: string;
  colorBackground: string;
  colorText: string;
  fontHeading: FontKey;
  fontBody: FontKey;
  contentWidth: ContentWidth;
  density: Density;
}

export const DEFAULT_BRANDING: Branding = {
  companyName: 'Oramira',
  logoUrl: null,
  colorPrimary: '#1F3A30',
  colorAccent: '#C8A86B',
  colorSecondary: '#E6DCC8',
  colorBackground: '#F7F3EC',
  colorText: '#2B2A27',
  fontHeading: 'source-serif',
  fontBody: 'ibm-plex',
  contentWidth: 'standard',
  density: 'comfortable',
};

/** Tailwind max-width class for the main content column per content-width pref. */
export const CONTENT_WIDTH_CLASS: Record<ContentWidth, string> = {
  standard: 'max-w-[1600px]',
  wide: 'max-w-[1920px]',
  full: 'max-w-none',
};

/* ------------------------------------------------------------------ fonts -- */

export type FontKey =
  | 'source-serif' | 'cormorant' | 'playfair' | 'montserrat' | 'ibm-plex' | 'inter' | 'work-sans'
  | 'noto-sans' | 'noto-serif' | 'open-sans' | 'manrope' | 'commissioner' | 'literata';

interface FontDef {
  label: string;
  /** CSS variable the font is loaded under in app/layout.tsx. */
  cssVar: string;
  /** Where it fits: heading-only, body-only, or either. */
  role: 'heading' | 'body' | 'both';
  /** Fallback stack appended after the variable. */
  stack: string;
  /** Has Greek letters (otherwise Greek text falls back to a system font). */
  greek: boolean;
}

export const FONT_CATALOG: Record<FontKey, FontDef> = {
  'source-serif': { label: 'Source Serif', cssVar: '--font-source-serif', role: 'heading', stack: 'Georgia, serif', greek: true },
  'noto-serif': { label: 'Noto Serif', cssVar: '--font-noto-serif', role: 'heading', stack: 'Georgia, serif', greek: true },
  literata: { label: 'Literata', cssVar: '--font-literata', role: 'heading', stack: 'Georgia, serif', greek: true },
  commissioner: { label: 'Commissioner', cssVar: '--font-commissioner', role: 'both', stack: 'system-ui, sans-serif', greek: true },
  manrope: { label: 'Manrope', cssVar: '--font-manrope', role: 'both', stack: 'system-ui, sans-serif', greek: true },
  'ibm-plex': { label: 'IBM Plex Sans', cssVar: '--font-ibm-plex', role: 'body', stack: 'system-ui, sans-serif', greek: true },
  inter: { label: 'Inter', cssVar: '--font-inter', role: 'body', stack: 'system-ui, sans-serif', greek: true },
  'noto-sans': { label: 'Noto Sans', cssVar: '--font-noto-sans', role: 'body', stack: 'system-ui, sans-serif', greek: true },
  'open-sans': { label: 'Open Sans', cssVar: '--font-open-sans', role: 'body', stack: 'system-ui, sans-serif', greek: true },
  cormorant: { label: 'Cormorant Garamond', cssVar: '--font-cormorant', role: 'heading', stack: 'Georgia, serif', greek: false },
  playfair: { label: 'Playfair Display', cssVar: '--font-playfair', role: 'heading', stack: 'Georgia, serif', greek: false },
  montserrat: { label: 'Montserrat', cssVar: '--font-montserrat', role: 'both', stack: 'system-ui, sans-serif', greek: false },
  'work-sans': { label: 'Work Sans', cssVar: '--font-work-sans', role: 'body', stack: 'system-ui, sans-serif', greek: false },
};

export const HEADING_FONTS: FontKey[] = (Object.keys(FONT_CATALOG) as FontKey[]).filter(
  (k) => FONT_CATALOG[k].role === 'heading' || FONT_CATALOG[k].role === 'both',
);
export const BODY_FONTS: FontKey[] = (Object.keys(FONT_CATALOG) as FontKey[]).filter(
  (k) => FONT_CATALOG[k].role === 'body' || FONT_CATALOG[k].role === 'both',
);

export function fontFamily(key: FontKey): string {
  const def = FONT_CATALOG[key] ?? FONT_CATALOG['ibm-plex'];
  return `var(${def.cssVar}), ${def.stack}`;
}

/* ----------------------------------------------------------- color utils -- */

/** Parse #RGB / #RRGGBB to [r,g,b]; returns null for anything unparseable. */
function parseHex(hex: string): [number, number, number] | null {
  if (typeof hex !== 'string') return null;
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Space-separated RGB channels for `rgb(var(--c-x) / <alpha-value>)`, e.g. "31 58 48". */
function channels(hex: string, fallback: string): string {
  const rgb = parseHex(hex) ?? parseHex(fallback)!;
  return rgb.join(' ');
}

/** Mix a color toward a target (0 = original, 1 = target). */
function mix(hex: string, target: [number, number, number], t: number, fallback: string): string {
  const rgb = parseHex(hex) ?? parseHex(fallback)!;
  const out = rgb.map((c, i) => Math.round(c + (target[i] - c) * t));
  return out.join(' ');
}

const WHITE: [number, number, number] = [255, 255, 255];
const BLACK: [number, number, number] = [0, 0, 0];

const lighten = (hex: string, t: number, fb: string) => mix(hex, WHITE, t, fb);

/* ---------------------------------------------------------- harmony (HSL) -- */

function toHsl(hex: string): [number, number, number] {
  const [r, g, b] = (parseHex(hex) ?? [31, 58, 48]).map((x) => x / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b); const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min; const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360; s = Math.min(1, Math.max(0, s)); l = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * l - 1)) * s; const x = c * (1 - Math.abs(((h / 60) % 2) - 1)); const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * Η «φωτεινή» εκδοχή του κύριου χρώματος (όπως το μωβ του FitnessCRM): ίδια
 * απόχρωση, πιο ζωντανή — για τα εικονίδια και τις απαλές αποχρώσεις, ώστε να
 * «φωσφορίζουν» ακόμη κι όταν το κύριο χρώμα είναι σκούρο.
 */
export function glowOf(primary: string): string {
  const [h, s, l] = toHsl(primary);
  if (s < 0.08) return fromHsl(h, s, Math.min(0.5, Math.max(0.35, l))); // γκρι/μαύρο: μένει ουδέτερο
  return fromHsl(h, Math.max(s, 0.55), Math.min(0.52, Math.max(0.42, l)));
}

/** Δεύτερο χρώμα που ταιριάζει αυτόματα με το κύριο (απαλή εκδοχή της ίδιας απόχρωσης). */
export function autoSecondary(primary: string): string {
  const [h, s] = toHsl(primary);
  return fromHsl(h, Math.min(0.45, Math.max(0.18, s * 0.6)), 0.84);
}

/** Προτάσεις δεύτερου χρώματος που δένουν με το κύριο: ίδια απόχρωση, γειτονικές, συμπληρωματική, ουδέτερη. */
export function matchingSecondaries(primary: string): string[] {
  const [h, s] = toHsl(primary);
  const sat = Math.min(0.5, Math.max(0.2, s * 0.65));
  return [autoSecondary(primary), fromHsl(h + 30, sat, 0.82), fromHsl(h - 30, sat, 0.82), fromHsl(h + 180, sat * 0.8, 0.84), fromHsl(h, 0.12, 0.9)];
}
const darken = (hex: string, t: number, fb: string) => mix(hex, BLACK, t, fb);

/* --------------------------------------------------------- css var build -- */

/**
 * Build the `:root { … }` CSS that overrides the brand tokens for a given
 * branding. Shades are derived so the whole palette shifts coherently, and the
 * font variables consumed by Tailwind's `font-display`/`font-sans` are aliased.
 */
export function brandCssVars(b: Branding): string {
  const d = DEFAULT_BRANDING;
  const vars: Record<string, string> = {
    '--c-forest': channels(b.colorPrimary, d.colorPrimary),
    '--c-forest-deep': darken(b.colorPrimary, 0.28, d.colorPrimary),
    '--c-forest-50': lighten(b.colorPrimary, 0.9, d.colorPrimary),
    // Ένα χρώμα σε όλη την πλατφόρμα (όπως το μωβ του FitnessCRM): οι τόνοι
    // «champagne» / «olive» ακολουθούν το κύριο χρώμα που επιλέγει η εταιρεία.
    '--c-champagne': channels(b.colorPrimary, d.colorPrimary),
    '--c-champagne-50': lighten(b.colorPrimary, 0.9, d.colorPrimary),
    '--c-champagne-600': channels(b.colorPrimary, d.colorPrimary),
    '--c-olive': channels(b.colorPrimary, d.colorPrimary),
    // Φωτεινή εκδοχή του κύριου: εικονίδια, απαλά φόντα, «λάμψη».
    '--c-glow': channels(glowOf(b.colorPrimary), d.colorPrimary),
    '--c-sand': channels(b.colorSecondary, d.colorSecondary),
    // Απαλές επιφάνειες από το δεύτερο χρώμα (hover, μπάρες): πολύ ανοιχτές για να δένουν με όλα.
    '--c-sand-100': lighten(b.colorSecondary, 0.72, d.colorSecondary),
    // Χρώμα κουτιών (Ρυθμίσεις → Εμφάνιση → Χρώμα κουτιών).
    '--c-box-sand': lighten(b.colorSecondary, 0.72, d.colorSecondary),
    '--c-box-cream': lighten(b.colorAccent, 0.45, d.colorAccent),
    // Κουτιά με απαλή απόχρωση του κύριου χρώματος.
    '--c-box-brand': lighten(glowOf(b.colorPrimary), 0.95, d.colorPrimary),
    '--c-sand-300': darken(b.colorSecondary, 0.12, d.colorSecondary),
    '--c-stone': channels(b.colorBackground, d.colorBackground),
    '--c-stone-200': darken(b.colorBackground, 0.04, d.colorBackground),
    '--c-stone-line': darken(b.colorBackground, 0.1, d.colorBackground),
    '--c-charcoal': channels(b.colorText, d.colorText),
    '--c-charcoal-600': lighten(b.colorText, 0.3, d.colorText),
    '--font-display': fontFamily(b.fontHeading),
    '--font-sans': fontFamily(b.fontBody),
  };
  const body = Object.entries(vars)
    .map(([k, v]) => `${k}:${v};`)
    .join('');
  return `:root{${body}}`;
}

/**
 * Same derivation as brandCssVars, but as a plain React style object keyed by
 * the CSS custom properties — for a scoped live preview (set on a wrapper
 * element rather than :root).
 */
export function brandStyleObject(b: Branding): Record<string, string> {
  const css = brandCssVars(b).replace(/^:root\{/, '').replace(/\}$/, '');
  const obj: Record<string, string> = {};
  for (const decl of css.split(';')) {
    if (!decl) continue;
    const idx = decl.indexOf(':');
    obj[decl.slice(0, idx)] = decl.slice(idx + 1);
  }
  return obj;
}

/* ------------------------------------------------------- menu background -- */

/** Relative luminance 0..1 of a hex colour (WCAG). */
export function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The menu (sidebar / top bar) background. The menu text is light, so the
 * background is always kept dark enough to read: a too-light custom colour is
 * darkened automatically.
 *  - brand:    a deep gradient derived from the primary colour (default look)
 *  - charcoal: neutral near-black
 *  - custom:   any colour the admin picks
 */
export function sidebarBackground(style: string, primary: string, custom: string): string {
  const hex = (ch: string) => '#' + ch.split(' ').map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  const grad = (base: string) => {
    let c = parseHex(base) ? base : DEFAULT_BRANDING.colorPrimary;
    // Keep the menu dark enough for its light text.
    for (let i = 0; i < 8 && luminance(c) > 0.06; i++) c = hex(darken(c, 0.2, c));
    return `linear-gradient(to bottom, rgb(${darken(c, 0.25, c)}), rgb(${channels(c, c)}), rgb(${lighten(c, 0.07, c)}))`;
  };
  if (style === 'light') return '#ffffff';
  if (style === 'charcoal') return 'linear-gradient(to bottom, #15171A, #1B1E22, #22262B)';
  if (style === 'custom') return grad(custom);
  // brand: a deep version of the primary colour (the original Oramira look)
  return grad(hex(darken(primary, 0.35, DEFAULT_BRANDING.colorPrimary)));
}
