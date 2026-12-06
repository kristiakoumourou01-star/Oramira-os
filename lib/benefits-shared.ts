/** Παροχή όπως τη βλέπει ο πελάτης στην εφαρμογή. Client-safe. */
export interface PortalBenefit {
  id: string; partner: string; title: string; description: string | null; discount: string | null; category: string | null;
  code: string | null; link: string | null; validUntil: string | null; imageUrl: string | null; logoUrl: string | null;
  address: string | null; phone: string | null; lat: number | null; lng: number | null;
}
export const BENEFIT_CATS = ['Έπιπλα & διακόσμηση', 'Τράπεζες & δάνεια', 'Νομικά', 'Μετακόμιση', 'Ασφάλειες', 'Ηλεκτρικές συσκευές', 'Καθαρισμός & συντήρηση', 'Εστίαση', 'Υγεία & ευεξία', 'Άλλο'];
