
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = "https://eljanayevdbufatpmtpz.supabase.co";

const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_ma7T0xssQv_q5kiEwzlTzg_dJmrWzbg";

export const supabase = createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);
