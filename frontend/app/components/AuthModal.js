"use client";

import { useEffect, useState } from "react";

export default function AuthModal({ open, api, onClose, onSuccess }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("authError");
    if (authError) {
      setError(decodeURIComponent(authError));
      params.delete("authError");
      const nextUrl =
        window.location.pathname + (params.toString() ? `?${params.toString()}` : "");
      window.history.replaceState({}, "", nextUrl);
    }
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${api}/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed");
        return;
      }
      window.alert(
        mode === "login"
          ? `Signed in successfully as ${data.user?.name || form.email}`
          : `Account created and signed in as ${data.user?.name || form.email}`
      );
      onSuccess(data);
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  function handleGoogleSignIn() {
    setError("");
    setGoogleLoading(true);
    window.location.href = `${api}/api/auth/google`;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="relative flex max-h-[90vh] w-full flex-col justify-between overflow-y-auto rounded-2xl border border-slate-300 bg-white p-7 text-slate-950 shadow-2xl md:h-[80vh] md:w-[40vw] md:min-w-[440px] md:max-w-[640px]">
        <div>
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-2xl font-black tracking-tight text-slate-950">
                {mode === "login" ? "Sign in" : "Sign up"}
              </h2>
              <p className="mt-1.5 text-sm font-semibold text-slate-800">
                JWT authentication + Google sign-in via MongoDB Atlas.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close auth box"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-950 transition hover:bg-slate-200"
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === "signup" && (
              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-950">
                  Full name
                </label>
                <input
                  type="text"
                  placeholder="Full name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base font-medium text-slate-950 placeholder:text-slate-600 outline-none focus:border-[#EA580C]"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-sm font-bold text-slate-950">
                Email address
              </label>
              <input
                type="email"
                placeholder="Email address"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base font-medium text-slate-950 placeholder:text-slate-600 outline-none focus:border-[#EA580C]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-bold text-slate-950">
                Password
              </label>
              <input
                type="password"
                placeholder="Password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base font-medium text-slate-950 placeholder:text-slate-600 outline-none focus:border-[#EA580C]"
              />
            </div>

            {error && (
              <p className="rounded-lg bg-red-50 px-3.5 py-2 text-sm font-bold text-red-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="w-full rounded-xl bg-[#EA580C] py-3 text-base font-bold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
            >
              {loading ? "Please wait..." : mode === "login" ? "Sign in" : "Sign up"}
            </button>
          </form>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading || googleLoading}
            className="mt-4 flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white py-3 text-base font-bold text-slate-950 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <span className="font-black text-[#EA580C]">G</span>
            <span>{googleLoading ? "Redirecting to Google..." : "Continue with Google"}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setError("");
            setMode(mode === "login" ? "signup" : "login");
          }}
          className="mt-6 w-full pt-2 text-center text-sm font-bold text-slate-900 underline"
        >
          {mode === "login" ? "New here? Sign up" : "Already have an account? Sign in"}
        </button>
      </div>
    </div>
  );
}
