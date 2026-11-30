import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Server-side sign-out. Clears the Supabase session cookies and redirects to /login.
 * POST only (via a <form>) so links/prefetchers can't log users out accidentally.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  } catch {
    // Even if the auth service is unreachable, still send the user to the login page.
  }
  const url = new URL("/login?reason=signed_out", request.url);
  return NextResponse.redirect(url, { status: 303 });
}
