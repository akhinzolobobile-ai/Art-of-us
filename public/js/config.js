// Your Supabase project's address and public ("anon") key.
// Find both in Supabase → Project Settings → API.
// The anon key is meant to be public; the privacy rules in supabase/schema.sql protect the data.
export const SUPABASE_URL = 'PASTE_YOUR_SUPABASE_URL_HERE';
export const SUPABASE_ANON_KEY = 'PASTE_YOUR_SUPABASE_ANON_KEY_HERE';

export const isConfigured = () => SUPABASE_URL.startsWith('https://') && !SUPABASE_ANON_KEY.startsWith('PASTE_');
