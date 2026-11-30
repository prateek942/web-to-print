import { NextResponse } from "next/server";
import type { Database, ProfileRow, SessionUser, UserRole } from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "./server";

export class AuthError extends Error {
  public readonly statusCode: 401 | 403;
  public readonly code: "UNAUTHENTICATED" | "FORBIDDEN";

  constructor(
    message: string,
    statusCode: 401 | 403,
    code: "UNAUTHENTICATED" | "FORBIDDEN"
  ) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface AuthContextOptions {
  supabase?: SupabaseClient<Database>;
}

/**
 * Fetches the authenticated user session and resolves their profile & role
 * from `public.profiles`. Returns `null` if unauthenticated.
 */
export async function getSessionUser(
  options?: AuthContextOptions
): Promise<SessionUser | null> {
  const supabase = options?.supabase ?? (await createSupabaseServerClient());

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, created_at, updated_at")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error(`Failed to fetch user profile: ${profileError.message}`);
  }

  const resolvedProfile: ProfileRow = profile ?? {
    id: user.id,
    email: user.email ?? "",
    full_name:
      typeof user.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : null,
    role: "customer",
    created_at: user.created_at,
    updated_at: user.updated_at ?? user.created_at,
  };

  return {
    id: resolvedProfile.id,
    email: resolvedProfile.email,
    fullName: resolvedProfile.full_name,
    role: resolvedProfile.role,
    profile: resolvedProfile,
  };
}

/**
 * Enforces authentication and role-based access control on the server.
 * - Throws `AuthError` (401 UNAUTHENTICATED) when no valid user session exists.
 * - Throws `AuthError` (403 FORBIDDEN) when the user's role is not in `allowedRoles`.
 */
export async function requireRole(
  allowedRoles: UserRole | readonly UserRole[],
  options?: AuthContextOptions
): Promise<SessionUser> {
  const sessionUser = await getSessionUser(options);

  if (!sessionUser) {
    throw new AuthError(
      "Authentication required to access this resource.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const rolesArray: readonly UserRole[] = Array.isArray(allowedRoles)
    ? allowedRoles
    : [allowedRoles];

  if (!rolesArray.includes(sessionUser.role)) {
    throw new AuthError(
      `Forbidden: requires role [${rolesArray.join(", ")}], but current role is '${sessionUser.role}'.`,
      403,
      "FORBIDDEN"
    );
  }

  return sessionUser;
}

/**
 * Helper to convert `AuthError` or unexpected errors into standardized JSON responses
 * inside Next.js App Router API routes.
 */
export function handleAuthErrorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      { status: error.statusCode }
    );
  }

  const message =
    error instanceof Error ? error.message : "Internal server error";
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message,
      },
    },
    { status: 500 }
  );
}
