-- Al-Hawr: order API, order tracking, manual orders and menu editing.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Safe to run more than once. It also covers everything in the website's
-- supabase/order-tracking.sql, so running both is fine.

-- ─── 1. New columns ─────────────────────────────────────────────────────────
-- Each order gets a long random tracking secret for the customer's tracking link.
alter table public.orders
  add column if not exists track_token uuid not null default gen_random_uuid(),
  -- where the order came from: 'online' (website/API), 'phone' or 'walk-in' (entered in the portal)
  add column if not exists source text not null default 'online',
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists orders_track_token_key on public.orders (track_token);

alter table public.menu_items
  add column if not exists description text not null default '';

-- Keep updated_at current so tracking can show "last update".
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

-- ─── 2. Owner permissions (portal) ──────────────────────────────────────────
-- The logged-in owner can add, edit and delete their own menu items and orders.
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;

drop policy if exists "owner manages menu" on public.menu_items;
create policy "owner manages menu" on public.menu_items for all to authenticated
  using (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()))
  with check (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));

drop policy if exists "owner manages orders" on public.orders;
create policy "owner manages orders" on public.orders for all to authenticated
  using (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()))
  with check (exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));

-- ─── 3. The order API: place_order ──────────────────────────────────────────
-- Customers (the website, an app, or any client with the anon key) call:
--   POST /rest/v1/rpc/place_order
--   { "p_name": "Nadia", "p_phone": "+1 503 555 0100", "p_pickup": "As soon as possible",
--     "p_note": "No onions", "p_items": [{"id": 49, "q": 2}, {"id": 50, "q": 1}] }
-- and get back { order_id, track_token, total, status }.
-- Prices come from the menu in the database, never from the customer, and the
-- order is refused when the store is paused or a dish is unavailable.
create or replace function public.place_order(
  p_name text,
  p_phone text,
  p_items jsonb,
  p_pickup text default 'As soon as possible',
  p_note text default '',
  p_restaurant uuid default null
)
returns table (order_id bigint, track_token uuid, total numeric, status text)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  r public.restaurants;
  line jsonb;
  m public.menu_items;
  qty int;
  out_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  new_order public.orders;
begin
  if p_restaurant is null then
    select * into r from public.restaurants order by created_at limit 1;
  else
    select * into r from public.restaurants where id = p_restaurant;
  end if;
  if r.id is null then raise exception 'Restaurant not found' using errcode = 'P0001'; end if;
  if not r.is_open then raise exception 'The restaurant is not accepting orders right now' using errcode = 'P0001'; end if;

  if coalesce(length(trim(p_name)), 0) < 1 or length(p_name) > 80 then
    raise exception 'Enter your name' using errcode = 'P0001'; end if;
  if length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 7 then
    raise exception 'Enter a phone number we can call' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'Add at least one dish' using errcode = 'P0001'; end if;

  for line in select * from jsonb_array_elements(p_items) loop
    qty := coalesce((line->>'q')::int, 1);
    if qty < 1 or qty > 50 then raise exception 'Quantity must be between 1 and 50' using errcode = 'P0001'; end if;
    if line ? 'id' then
      select * into m from public.menu_items where id = (line->>'id')::bigint and restaurant_id = r.id;
    else
      select * into m from public.menu_items where lower(name) = lower(line->>'n') and restaurant_id = r.id limit 1;
    end if;
    if m.id is null then raise exception 'A dish in your order is no longer on the menu' using errcode = 'P0001'; end if;
    if not m.available then raise exception '% is sold out right now', m.name using errcode = 'P0001'; end if;
    out_items := out_items || jsonb_build_object('id', m.id, 'n', m.name, 'q', qty, 'p', m.price);
    v_total := v_total + m.price * qty;
  end loop;

  insert into public.orders (restaurant_id, customer_name, phone, pickup, note, items, total, source)
  values (r.id, trim(p_name), trim(p_phone), coalesce(nullif(trim(p_pickup), ''), 'As soon as possible'),
          left(coalesce(p_note, ''), 500), out_items, round(v_total, 2), 'online')
  returning * into new_order;

  return query select new_order.id::bigint, new_order.track_token, new_order.total, new_order.status::text;
end;
$$;

-- ─── 4. Tracking: read ONE order by its secret ──────────────────────────────
-- Same shape as the website's track.js expects. No name, phone or notes.
create or replace function public.track_order(p_token uuid)
returns table (id bigint, status text, pickup text, items jsonb, total numeric,
               created_at timestamptz, ready_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select o.id::bigint, o.status::text, o.pickup::text, o.items::jsonb,
         o.total::numeric, o.created_at, o.ready_at
  from public.orders o where o.track_token = p_token limit 1;
$$;

-- Lost link: order number + the phone number used gives back the tracking secret.
create or replace function public.find_order(p_id bigint, p_phone text)
returns uuid
language sql stable security definer set search_path = public
as $$
  select o.track_token from public.orders o
  where o.id = p_id
    and length(regexp_replace(p_phone, '\D', '', 'g')) >= 7
    and right(regexp_replace(o.phone, '\D', '', 'g'), 10)
      = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
  limit 1;
$$;

revoke all on function public.place_order(text, text, jsonb, text, text, uuid) from public;
revoke all on function public.track_order(uuid) from public;
revoke all on function public.find_order(bigint, text) from public;
grant execute on function public.place_order(text, text, jsonb, text, text, uuid) to anon, authenticated;
grant execute on function public.track_order(uuid) to anon, authenticated;
grant execute on function public.find_order(bigint, text) to anon, authenticated;

-- ─── 5. Optional hardening (run after the website uses place_order) ─────────
-- Today the website inserts straight into orders, which lets anyone set their
-- own prices. Once it calls place_order instead, close direct inserts:
--   drop policy if exists "<your anon insert policy name>" on public.orders;
-- (Find the name under Authentication > Policies > orders.)

notify pgrst, 'reload schema';
