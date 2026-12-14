// Η δημόσια σελίδα κράτησης (/book/…) είναι σαν Calendly: επιτρέπεται να μπει σε
// iframe μόνο στην ιστοσελίδα της εταιρείας. Όλα τα άλλα: μόνο από την ίδια την εφαρμογή.
const websiteOrigins = ['https://oramiraltd.com', 'https://*.oramiraltd.com'];
try {
  if (process.env.WEBSITE_ALLOWED_ORIGIN && process.env.WEBSITE_ALLOWED_ORIGIN !== '*') {
    websiteOrigins.push(new URL(process.env.WEBSITE_ALLOWED_ORIGIN).origin);
  }
} catch { /* invalid origin — ignore */ }

const baseHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
];
const noFraming = [
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [
      { source: '/:path*', headers: baseHeaders },
      // Όλες οι διαδρομές εκτός από /book/… : χωρίς ενσωμάτωση σε ξένα sites (clickjacking).
      { source: '/:path((?!book/).*)', headers: noFraming },
      // /book/… : ενσωμάτωση μόνο στην ιστοσελίδα (το X-Frame-Options δεν υποστηρίζει λίστα, άρα μόνο CSP).
      { source: '/book/:path*', headers: [{ key: 'Content-Security-Policy', value: `frame-ancestors 'self' ${Array.from(new Set(websiteOrigins)).join(' ')}` }] },
    ];
  },
  experimental: {
    // Σελίδες που μόλις επισκεφθήκατε ανοίγουν αμέσως (30″), χωρίς νέα φόρτωση.
    staleTimes: { dynamic: 30, static: 180 },
    serverActions: {
      bodySizeLimit: '10mb', // accommodate document/photo uploads via server actions
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
    ],
  },
};

export default nextConfig;
