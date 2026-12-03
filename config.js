// Paste your Supabase project values here (Supabase dashboard > Project Settings > API).
// The anon key is safe to put in a website: row level security in schema.sql controls what it can do.
window.SUPABASE_URL = "https://sinupgvowbpgtczwhxor.supabase.co";
window.SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNpbnVwZ3Zvd2JwZ3RjendoeG9yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5NTkyODIsImV4cCI6MjExMTUzNTI4Mn0.iLeXvZ8bh-f_2ahyhOFIZpCUOg8HAqcLBZWQPbL119k";
// The customer website. Tracking links are SITE_URL + "/track.html?t=<tracking secret>".
window.SITE_URL = "https://al-hawk-qiby.vercel.app";
window.sb=supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY);
