-- Ο λογαριασμός μου → Διάταξη / Dashboard: προσωπικές προτιμήσεις κάθε χρήστη
-- πάνω από τις ρυθμίσεις της εταιρείας (κενό = όπως η εταιρεία).
alter table public.profiles add column if not exists ui_prefs jsonb not null default '{}'::jsonb;
