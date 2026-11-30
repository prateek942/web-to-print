import Link from "next/link";
import { getSessionUser } from "@/lib/supabase/auth";

/**
 * Global top bar (Server Component): shows the signed-in user, role-appropriate
 * navigation, and a sign-out form. Falls back to a "Sign in" link.
 */
export async function AuthBar() {
  const configured =
    !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const user = configured ? await getSessionUser().catch(() => null) : null;

  return (
    <nav className="sticky top-0 z-50 flex h-12 items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/95 px-4 text-sm backdrop-blur">
      <div className="flex min-w-0 items-center gap-4">
        <Link href="/" className="shrink-0 font-semibold text-slate-100">
          Web-to-Print
        </Link>
        <Link href="/design" className="hidden text-slate-400 hover:text-slate-100 sm:inline">
          Designer
        </Link>
        {user && (
          <Link href="/dashboard" className="text-slate-400 hover:text-slate-100">
            Dashboard
          </Link>
        )}
        {user?.role === "admin" && (
          <Link href="/admin" className="text-slate-400 hover:text-slate-100">
            Admin
          </Link>
        )}
      </div>
      <div className="flex min-w-0 items-center gap-3">
        {user ? (
          <>
            <span className="hidden truncate text-slate-400 md:inline" title={user.email}>
              {user.email} <span className="text-xs uppercase text-orange-400">({user.role})</span>
            </span>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="rounded-md border border-slate-700 px-3 py-1 text-slate-200 hover:border-orange-500"
              >
                Sign out
              </button>
            </form>
          </>
        ) : (
          <Link
            href="/login"
            className="rounded-md bg-orange-600 px-3 py-1 font-semibold text-white hover:bg-orange-500"
          >
            Sign in
          </Link>
        )}
      </div>
    </nav>
  );
}
