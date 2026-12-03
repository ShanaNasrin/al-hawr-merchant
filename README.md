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
  - **Insights**: today's sales, best sellers, order sources
- `supabase/portal-upgrade.sql`: database changes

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
