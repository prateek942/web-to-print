"use client";

import React from "react";
import Link from "next/link";

export default function GlobalErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F2EB] p-6 text-[#18181B]">
      <div
        role="alert"
        className="w-full max-w-lg border-2 border-[#18181B] bg-[#FAF8F5] p-6 font-mono text-xs shadow-[6px_6px_0px_0px_#18181B]"
      >
        <span className="bg-red-700 px-2 py-0.5 font-bold uppercase text-white">
          SYSTEM FAULT // RUNTIME EXCEPTION
        </span>
        <h1 className="mt-3 text-lg font-bold text-[#18181B]">
          Unable to Complete Manufacturing Request
        </h1>
        <p className="mt-1.5 break-words text-[#52525B]">
          {error.message || "An unexpected error occurred while loading this route."}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="border border-[#18181B] bg-[#EA580C] px-4 py-2 font-bold uppercase text-white hover:bg-[#C2410C]"
          >
            Retry Operation
          </button>
          <Link
            href="/"
            className="border border-[#18181B] bg-white px-4 py-2 font-bold uppercase text-[#18181B] hover:bg-[#E4E0D8]"
          >
            Return to Storefront
          </Link>
        </div>
      </div>
    </div>
  );
}
