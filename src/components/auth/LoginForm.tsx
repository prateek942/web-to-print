"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { sanitizeNextPath } from "@/lib/auth/redirect";

/**
 * Seeded demo accounts provisioned by `supabase/seed.sql`.
 * These are public test credentials for reviewers, not secrets.
 */
const DEMO_ACCOUNTS = [
  { label: "Customer demo", email: "customer@webtoprint.local", password: "CustomerPass123!", home: "/dashboard" },
  { label: "Admin demo", email: "admin@webtoprint.local", password: "AdminPass123!", home: "/admin" },
] as const;

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const reason = searchParams.get("reason");

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function signIn(emailValue: string, passwordValue: string) {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: emailValue.trim(),
        password: passwordValue,
      });
      if (authError || !data.user) {
        setError(authError?.message ?? "Sign-in failed. Check your email and password.");
        return;
      }

      // Resolve role to choose a sensible default landing page.
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", data.user.id)
        .maybeSingle<{ role: "customer" | "admin" }>();
      const role = profile?.role ?? "customer";

      let destination = nextPath ?? (role === "admin" ? "/admin" : "/dashboard");
      // Customers can't open the admin console; don't bounce them into a forbidden redirect.
      if (role !== "admin" && destination.startsWith("/admin")) {
        destination = "/dashboard";
      }

      router.replace(destination);
      router.refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? `Unable to reach the authentication service: ${e.message}`
          : "Unable to reach the authentication service."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function signUp() {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: authError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim() || email.trim().split("@")[0],
          },
        },
      });
      if (authError) {
        setError(authError.message);
        return;
      }

      if (data.session) {
        const destination =
          nextPath && !nextPath.startsWith("/admin") ? nextPath : "/dashboard";
        router.replace(destination);
        router.refresh();
        return;
      }

      setNotice(
        "Account created! Check your email inbox to confirm your address, then sign in."
      );
      setMode("signin");
    } catch (e) {
      setError(
        e instanceof Error
          ? `Unable to reach the authentication service: ${e.message}`
          : "Unable to reach the authentication service."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Email and password are required.");
      return;
    }
    if (mode === "signup") {
      if (password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }
      void signUp();
      return;
    }
    void signIn(email, password);
  }

  return (
    <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl sm:p-8">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold text-slate-50">
          {mode === "signin" ? "Sign in" : "Create account"}
        </h1>
        <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError(null);
              setNotice(null);
            }}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              mode === "signin"
                ? "bg-orange-600 text-white"
                : "text-slate-400 hover:text-slate-100"
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError(null);
              setNotice(null);
            }}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              mode === "signup"
                ? "bg-orange-600 text-white"
                : "text-slate-400 hover:text-slate-100"
            }`}
          >
            Sign up
          </button>
        </div>
      </div>
      <p className="mt-1 text-sm text-slate-400">
        {mode === "signin"
          ? "Access your customer dashboard or the admin production console."
          : "Register a customer account to save designs, track orders, and approve proofs."}
      </p>

      {reason === "auth_required" && !notice && (
        <p role="status" className="mt-4 rounded-md border border-amber-700/60 bg-amber-950/40 px-3 py-2 text-sm text-amber-200">
          Please sign in to continue{nextPath ? ` to ${nextPath}` : ""}.
        </p>
      )}
      {reason === "signed_out" && !notice && (
        <p role="status" className="mt-4 rounded-md border border-emerald-700/60 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-200">
          You have been signed out.
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 rounded-md border border-emerald-700/60 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-200">
          {notice}
        </p>
      )}

      <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
        {mode === "signup" && (
          <label className="block text-sm">
            <span className="text-slate-300">Full name</span>
            <input
              type="text"
              autoComplete="name"
              placeholder="Alex Mercer"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-orange-500"
            />
          </label>
        )}
        <label className="block text-sm">
          <span className="text-slate-300">Email</span>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-orange-500"
          />
        </label>
        <label className="block text-sm">
          <span className="text-slate-300">Password</span>
          <input
            type="password"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-orange-500"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-md border border-red-700/60 bg-red-950/40 px-3 py-2 text-sm text-red-200">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-md bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-60"
        >
          {submitting
            ? mode === "signin"
              ? "Signing in…"
              : "Creating account…"
            : mode === "signin"
              ? "Sign in"
              : "Create customer account"}
        </button>
      </form>

      <div className="mt-6 border-t border-slate-800 pt-4">
        <p className="text-xs uppercase tracking-wide text-slate-500">Reviewer test accounts</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {DEMO_ACCOUNTS.map((acct) => (
            <button
              key={acct.email}
              type="button"
              disabled={submitting}
              onClick={() => {
                setEmail(acct.email);
                setPassword(acct.password);
                void signIn(acct.email, acct.password);
              }}
              className="rounded-md border border-slate-700 px-3 py-2 text-left text-xs text-slate-300 hover:border-orange-500 disabled:opacity-60"
            >
              <span className="block font-semibold text-slate-100">{acct.label}</span>
              <span className="block break-all font-mono">{acct.email}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
