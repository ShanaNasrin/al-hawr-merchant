-- Al-Hawr: table booking with live seat availability, managed from the merchant portal.
-- Run in Supabase > SQL Editor AFTER the website's supabase/reservations.sql
-- (it uses that file's reservations table). Safe to run more than once.
-- If you ever run reservations.sql again, run this file again afterwards:
-- it replaces reservation_slot_ok so the website follows the hours set in the portal.
--
-- How availability works
--   • Opening hours (reservation_hours): for each weekday, one or more periods with a
--     first and last seating time. Bookings can start only inside a period.
--   • Capacity (restaurants.res_seats): seats available for bookings at any moment.
--     A booking holds its party's seats from its start for res_minutes.
--   • Blocked-out periods (reservation_blocks): either close bookings completely
--     (seats is null) or take some seats away (e.g. a private party using 20 seats).
--   • Bookings that are 'confirmed' or 'pending' hold seats; 'declined' and
--     'cancelled' ones free them at once. Closing a booking ('completed' when the
--     bill is closed, or 'no_show') frees its seats from that moment. Seats are counted at the busiest moment
--     of the stay, so the numbers are exact, never estimated.
--   • Every booking, edit and status change takes the same lock and re-checks seats,
--     so two people can't take the same last seats at the same time.

-- ─── 1. Settings on the restaurant ──────────────────────────────────────────
alter table public.restaurants
  add column if not exists accept_reservations boolean not null default true,
  add column if not exists res_seats int not null default 40 check (res_seats between 1 and 1000),
  add column if not exists res_minutes int not null default 90 check (res_minutes between 15 and 480),
  add column if not exists res_slot_minutes int not null default 30 check (res_slot_minutes in (15, 30, 60)),
  add column if not exists res_max_party int not null default 10 check (res_max_party between 1 and 20);

-- ─── 1b. Closing a booking ──────────────────────────────────────────────────
-- 'completed' = the bill is closed and the guests have left; 'no_show' = they never came.
-- closed_at records when staff closed it: from then on its seats are free again.
alter table public.reservations add column if not exists closed_at timestamptz;
alter table public.reservations drop constraint if exists reservations_status_check;
alter table public.reservations add constraint reservations_status_check
  check (status in ('pending', 'confirmed', 'declined', 'cancelled', 'completed', 'no_show'));

-- ─── 2. Opening hours for bookings ──────────────────────────────────────────
create table if not exists public.reservation_hours (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  weekday       int  not null check (weekday between 1 and 7),   -- 1 = Monday … 7 = Sunday
  first_seating time not null,
  last_seating  time not null,
  check (last_seating >= first_seating)
);
create index if not exists reservation_hours_by_day on public.reservation_hours (restaurant_id, weekday);

-- Start with the current hours: Tue–Fri 11:00–13:30 and 16:00–21:30,
-- Sat 16:00–21:30, Sun 13:00–21:00, closed Monday (last seating 30 min before closing).
insert into public.reservation_hours (restaurant_id, weekday, first_seating, last_seating)
select r.id, h.weekday, h.f, h.l
from public.restaurants r
cross join (values (2, time '11:00', time '13:30'), (2, '16:00', '21:30'),
                   (3, '11:00', '13:30'), (3, '16:00', '21:30'),
                   (4, '11:00', '13:30'), (4, '16:00', '21:30'),
                   (5, '11:00', '13:30'), (5, '16:00', '21:30'),
                   (6, '16:00', '21:30'), (7, '13:00', '21:00')) as h (weekday, f, l)
where not exists (select 1 from public.reservation_hours x where x.restaurant_id = r.id);

-- ─── 3. Blocked-out periods ─────────────────────────────────────────────────
create table if not exists public.reservation_blocks (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  starts_at     timestamp not null,          -- restaurant (Portland) local time
  ends_at       timestamp not null,
  seats         int check (seats is null or seats between 1 and 1000),  -- null = no bookings at all
  reason        text not null default '',
  created_at    timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists reservation_blocks_by_time on public.reservation_blocks (restaurant_id, starts_at);

-- ─── 4. Who can see what ────────────────────────────────────────────────────
alter table public.reservation_hours enable row level security;
alter table public.reservation_blocks enable row level security;
drop policy if exists "owner manages hours" on public.reservation_hours;
create policy "owner manages hours" on public.reservation_hours for all to authenticated
  using (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()))
  with check (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));
drop policy if exists "owner manages blocks" on public.reservation_blocks;
create policy "owner manages blocks" on public.reservation_blocks for all to authenticated
  using (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()))
  with check (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));
revoke all on public.reservation_hours, public.reservation_blocks from anon;

-- ─── 5. Building blocks ─────────────────────────────────────────────────────
-- Can a booking start at this time? (opening hours only)
create or replace function public.reservation_open(p_restaurant uuid, p_date date, p_time time)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.reservation_hours h
                 where h.restaurant_id = p_restaurant
                   and h.weekday = extract(isodow from p_date)::int
                   and p_time between h.first_seating and h.last_seating);
$$;

-- The website's request_reservation uses this name: point it at the portal's hours.
create or replace function public.reservation_slot_ok(p_date date, p_time time)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.reservation_open((select id from public.restaurants order by created_at limit 1), p_date, p_time);
$$;

-- Seats free for a stay starting at this time: capacity minus the busiest moment of
-- the stay (bookings + partly blocked seats). 0 if a full block touches the stay.
-- p_exclude leaves one booking out (used when editing it).
create or replace function public.reservation_seats_left(p_restaurant uuid, p_date date, p_time time, p_exclude bigint default null)
returns int language sql stable security definer set search_path = public
as $$
  with r as (select * from public.restaurants where id = p_restaurant),
  win as (select (p_date + p_time) as s, (p_date + p_time) + make_interval(mins => r.res_minutes) as e, r.res_minutes as dur, r.res_seats as cap from r),
  -- A booking holds seats from its start for res_minutes, or until staff closed it
  -- (bill closed / no-show), whichever comes first.
  held as (
    select (x.requested_date + x.requested_time) as s,
           least((x.requested_date + x.requested_time) + make_interval(mins => win.dur),
                 coalesce(x.closed_at at time zone 'America/Los_Angeles', 'infinity'::timestamp)) as e,
           x.party_size as n
    from public.reservations x, win
    where x.restaurant_id = p_restaurant and x.status in ('confirmed', 'pending', 'completed', 'no_show')
      and x.id is distinct from p_exclude
  ),
  busy as (   -- everything holding seats during the stay
    select held.s, held.e, held.n from held, win where held.s < win.e and held.e > win.s and held.e > held.s
    union all
    select b.starts_at, b.ends_at, b.seats
    from public.reservation_blocks b, win
    where b.restaurant_id = p_restaurant and b.seats is not null
      and b.starts_at < win.e and b.ends_at > win.s
  ),
  pts as (select win.s as p from win union select busy.s from busy, win where busy.s > win.s),
  usage as (select (select coalesce(sum(busy.n), 0) from busy where busy.s <= pts.p and busy.e > pts.p) as u from pts),
  peak as (select coalesce(max(u), 0) as used from usage)
  select case
    when exists (select 1 from public.reservation_blocks b, win
                 where b.restaurant_id = p_restaurant and b.seats is null and b.starts_at < win.e and b.ends_at > win.s)
      then 0
    else greatest((select cap from win) - (select used from peak), 0)::int
  end;
$$;

-- Bookable start times for one day, with seats free at each.
create or replace function public.reservation_slots(p_restaurant uuid, p_date date, p_exclude bigint default null)
returns table (slot time, seats_left int)
language sql stable security definer set search_path = public
as $$
  select distinct s::time, public.reservation_seats_left(p_restaurant, p_date, s::time, p_exclude)
  from public.reservation_hours h
  join public.restaurants r on r.id = h.restaurant_id
  cross join lateral generate_series(p_date + h.first_seating, p_date + h.last_seating, make_interval(mins => r.res_slot_minutes)) as s
  where h.restaurant_id = p_restaurant and h.weekday = extract(isodow from p_date)::int
  order by 1;
$$;

revoke all on function public.reservation_open(uuid, date, time) from public, anon;
revoke all on function public.reservation_seats_left(uuid, date, time, bigint) from public, anon;
revoke all on function public.reservation_slots(uuid, date, bigint) from public, anon;

-- ─── 6. Website: availability and booking (anyone) ──────────────────────────
--   POST /rest/v1/rpc/reservation_times  { "p_date": "2026-12-12", "p_party": 4 }
-- → [{ "slot": "17:00:00", "seats_left": 36, "available": true }, ...]
-- Times at least one hour from now, inside opening hours. No guest details.
create or replace function public.reservation_times(p_date date, p_party int)
returns table (slot time, seats_left int, available boolean)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
declare
  r public.restaurants;
  now_local timestamp := now() at time zone 'America/Los_Angeles';
begin
  select * into r from public.restaurants order by created_at limit 1;
  if r.id is null or not r.accept_reservations then return; end if;
  if p_date is null or p_date < now_local::date or p_date > now_local::date + 90 then return; end if;
  return query
    select x.slot, x.seats_left,
           x.seats_left >= coalesce(p_party, 1) and coalesce(p_party, 1) between 1 and r.res_max_party
    from public.reservation_slots(r.id, p_date) x
    where p_date + x.slot >= now_local + interval '1 hour';
end;
$$;

--   POST /rest/v1/rpc/book_reservation  — call only after the guest has confirmed the details.
--   { "p_name", "p_phone", "p_email", "p_date": "2026-12-12", "p_time": "19:00", "p_party": 4, "p_note" }
-- → [{ reservation_id, status: "confirmed", requested_date, requested_time, party_size, lookup_token }]
create or replace function public.book_reservation(
  p_name text, p_phone text, p_email text, p_date date, p_time time, p_party int, p_note text default ''
)
returns table (reservation_id bigint, status text, requested_date date, requested_time time, party_size int, lookup_token uuid)
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
declare
  r public.restaurants;
  now_local timestamp := now() at time zone 'America/Los_Angeles';
  digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  new_row public.reservations;
begin
  select * into r from public.restaurants order by created_at limit 1;
  if r.id is null then raise exception 'Restaurant not found' using errcode = 'P0001'; end if;
  if not r.accept_reservations then
    raise exception 'We are not taking online bookings right now. Please call us' using errcode = 'P0001'; end if;
  if coalesce(length(trim(p_name)), 0) < 1 or length(p_name) > 80 then
    raise exception 'Enter your name' using errcode = 'P0001'; end if;
  if length(digits) < 7 or length(digits) > 15 then
    raise exception 'Enter a phone number we can call' using errcode = 'P0001'; end if;
  if p_email is null or length(p_email) > 254 or trim(p_email) !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then
    raise exception 'Enter a valid email address' using errcode = 'P0001'; end if;
  if p_party is null or p_party < 1 or p_party > r.res_max_party then
    raise exception 'For more than % guests, please call us', r.res_max_party using errcode = 'P0001'; end if;
  if p_date is null or p_time is null then
    raise exception 'Choose a date and time' using errcode = 'P0001'; end if;
  if (p_date + p_time) < now_local + interval '1 hour' then
    raise exception 'Choose a time at least one hour from now' using errcode = 'P0001'; end if;
  if p_date > now_local::date + 90 then
    raise exception 'We take bookings up to 90 days ahead' using errcode = 'P0001'; end if;
  if not public.reservation_open(r.id, p_date, p_time) then
    raise exception 'We are closed at that time. Please choose another time' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtext('reservations:' || r.id::text));

  if (select count(*) from public.reservations x
      where regexp_replace(x.phone, '\D', '', 'g') = digits and x.status in ('confirmed', 'pending')
        and x.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'You already made several bookings today. Please call us to change them' using errcode = 'P0001'; end if;
  if (select count(*) from public.reservations x where x.created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'We are getting a lot of bookings right now. Please try again in a few minutes or call us' using errcode = 'P0001'; end if;
  if public.reservation_seats_left(r.id, p_date, p_time) < p_party then
    raise exception 'Sorry, that time is now full. Please choose another date or time' using errcode = 'P0001'; end if;

  insert into public.reservations
    (restaurant_id, guest_name, phone, email, party_size, requested_date, requested_time, note, status)
  values (r.id, trim(p_name), trim(p_phone), lower(trim(p_email)), p_party, p_date, p_time,
          left(coalesce(trim(p_note), ''), 500), 'confirmed')
  returning * into new_row;

  return query select new_row.id, new_row.status, new_row.requested_date, new_row.requested_time,
                      new_row.party_size, new_row.lookup_token;
end;
$$;

-- ─── 7. Portal (logged-in owner only) ───────────────────────────────────────
create or replace function public.seats_free_text(n int) returns text language sql immutable
as $$ select case when n <= 0 then 'No seats are free' when n = 1 then 'Only 1 seat is free' else 'Only ' || n || ' seats are free' end; $$;

create or replace function public.staff_restaurant() returns public.restaurants
language sql stable security definer set search_path = public
as $$ select * from public.restaurants where owner_id = auth.uid() limit 1; $$;

-- Times for one day with seats free, for the staff booking form (past times left out).
create or replace function public.staff_reservation_times(p_date date, p_exclude bigint default null)
returns table (slot time, seats_left int)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
declare r public.restaurants := public.staff_restaurant();
begin
  if r.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select x.slot, x.seats_left from public.reservation_slots(r.id, p_date, p_exclude) x
    where p_date + x.slot >= (now() at time zone 'America/Los_Angeles') - interval '15 minutes';
end;
$$;

-- Create (p_id null) or edit a booking. Refuses when it doesn't fit, with
-- hint 'closed' or 'full' so the portal can offer "Book anyway" (p_force).
create or replace function public.staff_save_reservation(
  p_id bigint, p_name text, p_phone text, p_email text, p_date date, p_time time,
  p_party int, p_note text default '', p_force boolean default false
)
returns setof public.reservations
language plpgsql security definer set search_path = public
as $$
declare
  r public.restaurants := public.staff_restaurant();
  prev public.reservations;
  saved public.reservations;
  free int;
begin
  if r.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if coalesce(length(trim(p_name)), 0) < 1 then raise exception 'Enter the guest’s name' using errcode = 'P0001'; end if;
  if length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 7 and coalesce(trim(p_email), '') = '' then
    raise exception 'Enter a phone number or email for the guest' using errcode = 'P0001'; end if;
  if p_party is null or p_party < 1 or p_party > 200 then raise exception 'Party size must be between 1 and 200' using errcode = 'P0001'; end if;
  if p_date is null or p_time is null then raise exception 'Choose a date and time' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtext('reservations:' || r.id::text));

  if p_id is not null then
    select * into prev from public.reservations where id = p_id and restaurant_id = r.id for update;
    if prev.id is null then raise exception 'This booking no longer exists' using errcode = 'P0001'; end if;
  end if;

  if not p_force and (prev.id is null or prev.status in ('confirmed', 'pending')) then
    if not public.reservation_open(r.id, p_date, p_time) then
      raise exception 'That time is outside booking hours' using errcode = 'P0001', hint = 'closed'; end if;
    free := public.reservation_seats_left(r.id, p_date, p_time, p_id);
    if free < p_party then
      raise exception '% at that time', public.seats_free_text(free) using errcode = 'P0001', hint = 'full'; end if;
  end if;

  if p_id is null then
    insert into public.reservations
      (restaurant_id, guest_name, phone, email, party_size, requested_date, requested_time, note, status)
      values (r.id, trim(p_name), coalesce(trim(p_phone), ''), lower(coalesce(trim(p_email), '')), p_party, p_date, p_time,
              left(coalesce(trim(p_note), ''), 500), 'confirmed')
      returning * into saved;
  else
    update public.reservations set
      guest_name = trim(p_name), phone = coalesce(trim(p_phone), ''), email = lower(coalesce(trim(p_email), '')),
      party_size = p_party, requested_date = p_date, requested_time = p_time, note = left(coalesce(trim(p_note), ''), 500)
      where id = p_id returning * into saved;
  end if;
  return next saved;
end;
$$;

-- Change a booking's status. Bringing a declined/cancelled booking back re-checks seats.
create or replace function public.staff_set_reservation_status(p_id bigint, p_status text, p_force boolean default false)
returns setof public.reservations
language plpgsql security definer set search_path = public
as $$
declare
  r public.restaurants := public.staff_restaurant();
  prev public.reservations;
  saved public.reservations;
  free int;
begin
  if r.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_status not in ('pending', 'confirmed', 'declined', 'cancelled', 'completed', 'no_show') then raise exception 'Unknown status' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('reservations:' || r.id::text));
  select * into prev from public.reservations where id = p_id and restaurant_id = r.id for update;
  if prev.id is null then raise exception 'This booking no longer exists' using errcode = 'P0001'; end if;
  -- Staff can close a booking at any time (bill settled). A no-show only once its time has started.
  if p_status in ('completed', 'no_show') and prev.status not in ('confirmed', 'pending') then
    raise exception 'Only a booked table can be closed' using errcode = 'P0001'; end if;
  if p_status = 'no_show' and (prev.requested_date + prev.requested_time) > (now() at time zone 'America/Los_Angeles') + interval '15 minutes' then
    raise exception 'You can mark a no-show once the booking time has started' using errcode = 'P0001'; end if;
  if not p_force and prev.status in ('declined', 'cancelled', 'completed', 'no_show') and p_status in ('pending', 'confirmed') then
    free := public.reservation_seats_left(r.id, prev.requested_date, prev.requested_time, prev.id);
    if free < prev.party_size then
      raise exception '% at that time now', public.seats_free_text(free) using errcode = 'P0001', hint = 'full'; end if;
  end if;
  update public.reservations set status = p_status,
    closed_at = case when p_status in ('completed', 'no_show') then now() else null end
    where id = p_id returning * into saved;
  return next saved;
end;
$$;

revoke all on function public.staff_restaurant() from public, anon;
revoke all on function public.staff_reservation_times(date, bigint) from public, anon;
revoke all on function public.staff_save_reservation(bigint, text, text, text, date, time, int, text, boolean) from public, anon;
revoke all on function public.staff_set_reservation_status(bigint, text, boolean) from public, anon;
grant execute on function public.staff_restaurant() to authenticated;
grant execute on function public.staff_reservation_times(date, bigint) to authenticated;
grant execute on function public.staff_save_reservation(bigint, text, text, text, date, time, int, text, boolean) to authenticated;
grant execute on function public.staff_set_reservation_status(bigint, text, boolean) to authenticated;

revoke all on function public.reservation_times(date, int) from public;
revoke all on function public.book_reservation(text, text, text, date, time, int, text) from public;
grant execute on function public.reservation_times(date, int) to anon, authenticated;
grant execute on function public.book_reservation(text, text, text, date, time, int, text) to anon, authenticated;
grant execute on function public.reservation_slot_ok(date, time) to anon, authenticated;

notify pgrst, 'reload schema';
