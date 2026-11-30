import { describe, expect, it } from "vitest";
import { buildLoginRedirectPath, sanitizeNextPath } from "@/lib/auth/redirect";

describe("auth redirect helpers (login/logout glue)", () => {
  it("accepts same-origin relative paths", () => {
    expect(sanitizeNextPath("/dashboard")).toBe("/dashboard");
    expect(sanitizeNextPath("/orders/abc/design?tab=proof")).toBe("/orders/abc/design?tab=proof");
  });

  it("rejects open-redirect and loop targets", () => {
    expect(sanitizeNextPath(null)).toBeNull();
    expect(sanitizeNextPath("")).toBeNull();
    expect(sanitizeNextPath("https://evil.com")).toBeNull();
    expect(sanitizeNextPath("//evil.com")).toBeNull();
    expect(sanitizeNextPath("/\\evil.com")).toBeNull();
    expect(sanitizeNextPath("/login?next=/admin")).toBeNull();
    expect(sanitizeNextPath("/auth/signout")).toBeNull();
  });

  it("builds a /login redirect that preserves the requested page", () => {
    const path = buildLoginRedirectPath("/admin", "?status=PROOF");
    const url = new URL(path, "http://localhost");
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("reason")).toBe("auth_required");
    expect(url.searchParams.get("next")).toBe("/admin?status=PROOF");
  });
});
