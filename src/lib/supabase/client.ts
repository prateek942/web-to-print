import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { getSupabaseClientEnv } from "./env";

export function createSupabaseBrowserClient() {
  const { url, anonKey } = getSupabaseClientEnv();
  return createBrowserClient<Database>(url, anonKey);
}
