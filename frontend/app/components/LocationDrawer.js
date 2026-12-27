"use client";

import { useState } from "react";

const CITIES = ["Patna", "Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune"];

export default function LocationDrawer({ open, onClose, onSelect }) {
  const [manual, setManual] = useState("");
  const [city, setCity] = useState("Patna");
  const [msg, setMsg] = useState("");

  if (!open) return null;

  function detectCurrent() {
    setMsg("Fetching GPS coordinates...");
    if (!navigator.geolocation) {
      setMsg("Geolocation unavailable. Enter manually.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = `${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)}`;
        setMsg("");
        onSelect({ label: coords, city });
      },
      () => setMsg("Location permission denied. Enter manually.")
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex bg-black/45">
      <div className="relative flex h-full w-full max-w-sm flex-col bg-white p-5 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close location box"
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-neutral-100 text-sm font-bold hover:bg-neutral-200"
        >
          ✕
        </button>

        <h2 className="text-lg font-bold">Delivery Location</h2>
        <p className="mt-1 text-xs text-neutral-500">Choose GPS or enter address manually.</p>

        <button
          type="button"
          onClick={detectCurrent}
          className="mt-5 w-full rounded-xl border border-orange-600 bg-orange-50 py-2.5 text-sm font-semibold text-orange-700 hover:bg-orange-100"
        >
          Use current location
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!manual.trim()) return;
            onSelect({ label: manual.trim(), city });
          }}
          className="mt-5 space-y-3"
        >
          <label className="block text-xs font-semibold text-neutral-600">
            Enter location manually
          </label>
          <input
            type="text"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="e.g. Boring Road, Patna"
            className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
          />
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="w-full rounded-xl bg-neutral-900 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            Save location
          </button>
        </form>

        {msg && <p className="mt-3 text-xs text-amber-700">{msg}</p>}
      </div>
    </div>
  );
}
