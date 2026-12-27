"use client";

export default function Footer() {
  return (
    <footer className="mt-14 w-full bg-slate-950 text-slate-200">
      <div className="mx-auto flex w-full flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EA580C] text-sm font-black text-white">
              T
            </span>
            <span className="text-lg font-black text-white">Twiggy</span>
          </div>
          <p className="mt-2 text-xs text-slate-400">
            6-city food commerce + MCP ordering for Genie, ChatGPT, and Gemini.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-300">
          <a href="#offers" className="hover:text-white">
            Offers
          </a>
          <span className="text-slate-600">•</span>
          <span>MCP Endpoint: /mcp</span>
          <span className="text-slate-600">•</span>
          <span>© 2026 Twiggy</span>
        </div>
      </div>
    </footer>
  );
}
