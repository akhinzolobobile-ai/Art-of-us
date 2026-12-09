// Your Supabase project's address and public ("publishable") key.
// Find both in Supabase → Project Settings → API Keys.
// This key is meant to be public; the privacy rules in supabase/schema.sql protect the data.
// Never put the secret / service_role key here.
export const SUPABASE_URL = 'https://ccxskwefcggwyztwcbeg.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_l6SgDAouBaNVsAS3YZ_7pQ_dL22WdSK';

export const isConfigured = () => SUPABASE_URL.startsWith('https://') && !SUPABASE_ANON_KEY.startsWith('PASTE_');
