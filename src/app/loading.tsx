export default function RootLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F2EB] p-6 text-[#18181B]">
      <div className="w-full max-w-md border-2 border-[#18181B] bg-[#FAF8F5] p-6 font-mono text-xs shadow-[4px_4px_0px_0px_#18181B]">
        <div className="flex items-center gap-2.5 font-bold uppercase text-[#EA580C]">
          <span className="inline-block h-2.5 w-2.5 animate-ping rounded-full bg-[#EA580C]" />
          INITIALIZING MANUFACTURING TELEMETRY...
        </div>
        <p className="mt-2 text-[#52525B]">
          Loading product divisions, parametric pricing engine, and preflight
          specifications.
        </p>
      </div>
    </div>
  );
}
