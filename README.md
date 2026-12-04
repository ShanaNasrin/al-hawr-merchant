# Al-Hawr merchant portal

The restaurant side of Al-Hawr online ordering. Customers order on the website; orders arrive here live; the restaurant accepts, prepares and hands them over; customers follow each step on a tracking link.

## Set up (once)
1. In Supabase > SQL Editor, run `supabase/portal-upgrade.sql`. It adds tracking links, phone/walk-in orders, dish descriptions, menu editing permissions and the `place_order` API.
2. `config.js` holds the Supabase URL, anon key and `SITE_URL` (the customer website, used for tracking links).
3. Open `login.html` and log in with the account the administrator created in Supabase Auth.

## Files
- `login.html` + `auth.js`: log in
- `index.html` + `portal.js` + `portal.css`: the portal
  - **Orders**: live board (New → Preparing → Ready), one-tap accept with prep time, +5 min, undo, today's history, new-order sound, order details with call / SMS / WhatsApp tracking link, edit order
  - **New order** (or press `N`): phone and walk-in orders, go straight to Preparing
  - **Menu**: search, add / edit / delete dishes, categories, prices, descriptions, sold-out toggles (single or whole category)
  - **Reservations**: upcoming bookings by day, seats free today, requests waiting for an answer, full booking details (guest, contact, date, time, party, note, when booked, status), new booking for phone/walk-in guests with live seat counts, edit, cancel / restore with undo, call or email the guest
    - **Settings**: online booking on/off, seats, how long a table is held, how often times are offered, largest online party, booking hours per weekday (several periods a day), blocked-out times (close bookings or hold back seats)
  - **Insights**: today's sales, best sellers, order sources
- `supabase/portal-upgrade.sql`: database changes for orders and menu
- `supabase/reservation-booking.sql`: booking hours, blocked-out times, exact seat availability, instant booking and the portal's booking actions. Run it after the website's `supabase/reservations.sql`, and again if that file is ever re-run.

## Table booking API
```
POST /rest/v1/rpc/reservation_times  { "p_date": "2026-12-12", "p_party": 4 }
→ [{ "slot": "19:00:00", "seats_left": 36, "available": true }, ...]

POST /rest/v1/rpc/book_reservation
{ "p_name": "Nadia", "p_phone": "+1 503 555 0100", "p_email": "nadia@example.com",
  "p_date": "2026-12-12", "p_time": "19:00", "p_party": 4, "p_note": "" }
→ [{ "reservation_id": 31, "status": "confirmed", "requested_date": "2026-12-12",
     "requested_time": "19:00:00", "party_size": 4, "lookup_token": "…" }]
```
Seats are counted at the busiest moment of each stay, including blocked-out seats, and bookings, edits, cancellations and restores all go through the same lock.
Call `book_reservation` only after the guest has seen the details and pressed confirm. It re-checks seats under a lock, so two guests can't take the same last seats; the loser gets "Sorry, that time is now full. Please choose another date or time".

## Order API (for the website or any app)
```
POST {SUPABASE_URL}/rest/v1/rpc/place_order
apikey: {anon key}
{ "p_name": "Nadia", "p_phone": "+1 503 555 0100", "p_pickup": "As soon as possible",
  "p_note": "", "p_items": [{ "id": 49, "q": 2 }] }
→ [{ "order_id": 1042, "track_token": "…uuid…", "total": 32, "status": "new" }]
```
Prices are taken from the menu in the database. Tracking link: `{SITE_URL}/track.html?t={track_token}`.
Track: `POST /rest/v1/rpc/track_order {"p_token": "…"}`. Lost link: `POST /rest/v1/rpc/find_order {"p_id": 1042, "p_phone": "…"}`.
