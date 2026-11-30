import { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata = {
  title: "Sign in | Web-to-Print Manufacturing Platform",
};

export default function LoginPage() {
  return (
    <main className="flex min-h-[calc(100vh-3rem)] items-center justify-center px-4 py-12">
      <Suspense fallback={<p className="text-sm text-slate-400">Loading sign-in…</p>}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
