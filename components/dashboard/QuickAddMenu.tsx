'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Plus, ChevronDown, UserPlus, Inbox, Building2, Home, ListChecks, CalendarPlus, FileText, PhoneCall } from 'lucide-react';

const ITEMS = [
  { href: '/sales/new', icon: Inbox, label: 'Νέο lead' },
  { href: '/crm/customers', icon: UserPlus, label: 'Νέος πελάτης' },
  { href: '/projects', icon: Home, label: 'Νέο ακίνητο / μονάδα' },
  { href: '/projects', icon: Building2, label: 'Νέο έργο' },
  { href: '/calendar', icon: CalendarPlus, label: 'Νέο ραντεβού' },
  { href: '/tasks', icon: ListChecks, label: 'Νέα εργασία' },
  { href: '/tasks', icon: PhoneCall, label: 'Λίστα κλήσεων' },
  { href: '/financials/invoices', icon: FileText, label: 'Νέο τιμολόγιο' },
];

/** «Γρήγορη προσθήκη» στον Πίνακα: μενού με το τι θέλετε να προσθέσετε. */
export function QuickAddMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-white/20">
        <Plus size={14} /> Γρήγορη προσθήκη <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="anim-fade absolute left-0 top-full z-50 mt-1.5 w-60 overflow-hidden rounded-xl border border-stone-line bg-white py-1 text-charcoal shadow-[0_12px_32px_-8px_rgba(0,0,0,0.25)]">
          {ITEMS.map((it) => (
            <Link key={it.label} href={it.href} onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-3 py-2 text-[13.5px] hover:bg-forest/[0.06]">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-forest/[0.09] text-forest"><it.icon size={14} /></span>
              <span>{it.label}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
