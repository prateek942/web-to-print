import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database, UserRole } from "@/types";
import { sanitizeNextPath } from "@/lib/auth/redirect";

export async function middleware(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.next();
  }

  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options: CookieOptions }[]
      ) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        supabaseResponse = NextResponse.next({
          request,
        });
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isProtectedPage =
    pathname.startsWith("/dashboard") || pathname.startsWith("/admin");
  const isProtectedApi =
    pathname.startsWith("/api/orders") ||
    pathname.startsWith("/api/designs") ||
    pathname.startsWith("/api/proofs") ||
    pathname.startsWith("/api/admin");

  if (!user && (isProtectedPage || isProtectedApi)) {
    if (isProtectedApi) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHENTICATED",
            message: "Authentication required to access this endpoint.",
          },
        },
        { status: 401 }
      );
    }

    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    redirectUrl.search = "";
    redirectUrl.searchParams.set("reason", "auth_required");
    const next = sanitizeNextPath(`${pathname}${request.nextUrl.search}`);
    if (next) redirectUrl.searchParams.set("next", next);
    return NextResponse.redirect(redirectUrl);
  }

  // Legacy link support: `/?auth=required` now routes to the real sign-in page.
  if (pathname === "/" && request.nextUrl.searchParams.get("auth") === "required" && !user) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    redirectUrl.search = "?reason=auth_required";
    return NextResponse.redirect(redirectUrl);
  }

  // Already signed in: don't show the login form again.
  if (user && pathname === "/login") {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = sanitizeNextPath(request.nextUrl.searchParams.get("next")) ?? "/dashboard";
    redirectUrl.search = "";
    return NextResponse.redirect(redirectUrl);
  }

  if (
    user &&
    (pathname.startsWith("/admin") || pathname.startsWith("/api/admin"))
  ) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle<{ role: UserRole }>();

    if (!profile || profile.role !== "admin") {
      if (pathname.startsWith("/api/admin")) {
        return NextResponse.json(
          {
            error: {
              code: "FORBIDDEN",
              message: "Admin privileges are required for this endpoint.",
            },
          },
          { status: 403 }
        );
      }

      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/dashboard";
      redirectUrl.searchParams.set("error", "forbidden");
      return NextResponse.redirect(redirectUrl);
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/dashboard/:path*",
    "/admin/:path*",
    "/api/orders/:path*",
    "/api/designs/:path*",
    "/api/proofs/:path*",
    "/api/admin/:path*",
  ],
};
