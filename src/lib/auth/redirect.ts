/**
 * Only allow same-origin relative redirect targets (prevents open redirects
 * such as `?next=//evil.com` or `?next=https://evil.com`).
 */
export function sanitizeNextPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return null;
  }
  if (raw.startsWith("/login") || raw.startsWith("/auth/")) return null;
  return raw;
}

/** Builds the /login URL used when a protected page is requested without a session. */
export function buildLoginRedirectPath(pathname: string, search = ""): string {
  const next = sanitizeNextPath(`${pathname}${search}`);
  const params = new URLSearchParams({ reason: "auth_required" });
  if (next) params.set("next", next);
  return `/login?${params.toString()}`;
}
