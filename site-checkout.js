// Add this to the Al-Hawr website so customer orders arrive in the portal.
// 1. In index.html, load the library and config.js before script.js:
//      <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js"></script>
//      <script src="config.js"></script>
// 2. In Supabase > Table Editor > restaurants, copy your restaurant's id and paste it below.
var RESTAURANT_ID="PASTE-RESTAURANT-ID";

// Call this when the customer presses Place order.
// items look like: [{n:"Hummus", q:1, p:8}]  (n = name, q = quantity, p = price each)
function sendOrderToPortal(order){
  return sb.from("orders").insert({
    restaurant_id:RESTAURANT_ID,
    customer_name:order.name,
    phone:order.phone,
    pickup:order.pickup,
    note:order.note||"",
    items:order.items,
    total:order.total
  }).then(function(r){return !r.error});   // true = saved, false = fall back to email
}
