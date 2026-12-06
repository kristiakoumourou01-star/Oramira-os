-- Benefits όπως στο FitnessCRM: εικόνα, logo, διεύθυνση με πινέζα στον χάρτη, τηλέφωνο.
-- Και μέτρηση προβολών / πατημάτων από την εφαρμογή του πελάτη.
alter table partner_benefits add column if not exists image_url text;
alter table partner_benefits add column if not exists logo_url text;
alter table partner_benefits add column if not exists address text;
alter table partner_benefits add column if not exists lat double precision;
alter table partner_benefits add column if not exists lng double precision;
alter table partner_benefits add column if not exists phone text;

-- Ο πελάτης δεν γράφει στον πίνακα· μόνο αυξάνει τους μετρητές μέσω αυτής της συνάρτησης.
create or replace function benefit_track(ids uuid[], kind text)
returns void language sql security definer set search_path = public as $$
  update partner_benefits
     set views = views + case when kind = 'view' then 1 else 0 end,
         taps  = taps  + case when kind = 'tap'  then 1 else 0 end
   where id = any(ids) and active and auth.uid() is not null;
$$;
revoke all on function benefit_track(uuid[], text) from public;
grant execute on function benefit_track(uuid[], text) to authenticated;
