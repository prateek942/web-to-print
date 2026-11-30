export interface SupabaseClientEnv {
  url: string;
  anonKey: string;
}

export interface SupabaseAdminEnv extends SupabaseClientEnv {
  serviceRoleKey: string;
}

export function getSupabaseClientEnv(): SupabaseClientEnv {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing Supabase environment variables: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required."
    );
  }

  return { url, anonKey };
}

export function getSupabaseAdminEnv(): SupabaseAdminEnv {
  const { url, anonKey } = getSupabaseClientEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!serviceRoleKey) {
    throw new Error(
      "Missing SUPABASE_SERVICE_ROLE_KEY environment variable for elevated server operation."
    );
  }

  return { url, anonKey, serviceRoleKey };
}
