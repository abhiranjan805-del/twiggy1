"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

function formatSource(source) {
  if (source === "chatgpt") return "Ordered through ChatGPT";
  if (source === "gemini") return "Ordered through Gemini";
  if (source === "mcp") return "Ordered through MCP Assistant";
  return "Ordered through Twiggy Web";
}

export default function ProfileModal({ open, api, token, user, onClose, onUserUpdate, onLogout }) {
  const router = useRouter();
  const [tab, setTab] = useState("profile");
  const [orders, setOrders] = useState([]);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open || !token) return;
    fetch(`${api}/api/orders/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((d) => setOrders(d.orders || []))
      .catch(() => {});
  }, [open, token, api]);

  if (!open || !user) return null;

  async function handleAvatarChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch(`${api}/api/auth/avatar`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ avatar: reader.result }),
        });
        const data = await res.json();
        if (data.user) onUserUpdate(data.user);
      } finally {
        setUploading(false);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleOpenConnectAi() {
    onClose?.();
    router.push("/connect-ai");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 font-sans text-slate-900">
      <div className="relative max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile box"
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-base font-bold text-slate-800 hover:bg-slate-200"
        >
          ✕
        </button>

        <div className="flex items-center gap-3.5">
          <img
            src={user.avatar || "/default-avatar.svg"}
            alt={user.name || "User"}
            className="h-14 w-14 rounded-full border-2 border-orange-600 object-cover"
          />
          <div>
            <h3 className="text-xl font-bold text-slate-950">{user.name || "Twiggy User"}</h3>
            <p className="text-sm font-medium text-slate-600">{user.email}</p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 text-sm font-semibold text-slate-700">
          <button
            type="button"
            onClick={() => setTab("profile")}
            className={`rounded-lg py-2 ${
              tab === "profile" ? "bg-white text-slate-950 shadow-xs" : "hover:text-slate-950"
            }`}
          >
            Account
          </button>
          <button
            type="button"
            onClick={() => setTab("orders")}
            className={`rounded-lg py-2 ${
              tab === "orders" ? "bg-white text-slate-950 shadow-xs" : "hover:text-slate-950"
            }`}
          >
            Orders
          </button>
          <button
            type="button"
            onClick={() => setTab("refunds")}
            className={`rounded-lg py-2 ${
              tab === "refunds" ? "bg-white text-slate-950 shadow-xs" : "hover:text-slate-950"
            }`}
          >
            Refunds
          </button>
        </div>

        {tab === "profile" && (
          <div className="mt-5 space-y-3.5">
            <label className="block cursor-pointer rounded-xl border border-slate-300 px-4 py-3 text-center text-base font-semibold text-slate-900 transition hover:bg-slate-50">
              {uploading ? "Updating photo..." : "Change profile pic"}
              <input type="file" accept="image/*" onChange={handleAvatarChange} className="hidden" />
            </label>

            <button
              type="button"
              onClick={handleOpenConnectAi}
              className="flex w-full items-center justify-between rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3.5 text-left transition hover:bg-emerald-100"
            >
              <div>
                <p className="text-base font-bold text-emerald-950">Connect Your AI</p>
                <p className="mt-0.5 text-sm font-medium text-emerald-900">
                  Link MCP agent &amp; order with live tracking
                </p>
              </div>
              <span className="text-lg font-extrabold text-emerald-800">→</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="w-full rounded-xl bg-red-700 py-3 text-base font-semibold text-white transition hover:bg-red-800"
            >
              Logout
            </button>
          </div>
        )}

        {tab === "orders" && (
          <div className="mt-4 space-y-3">
            {orders.length === 0 ? (
              <p className="text-base text-slate-600">No order history yet.</p>
            ) : (
              orders.map((o) => (
                <div
                  key={o._id || o.id}
                  className="rounded-xl border border-slate-200 p-3.5 text-sm text-slate-800"
                >
                  <div className="flex items-center justify-between text-base font-bold text-slate-950">
                    <span>₹{o.total}</span>
                    <span className="rounded bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                      {o.status}
                    </span>
                  </div>
                  <p className="mt-1 font-semibold text-orange-800">{formatSource(o.source)}</p>
                  {o.address && <p className="mt-1 text-slate-600">{o.address}</p>}
                </div>
              ))
            )}
          </div>
        )}

        {tab === "refunds" && (
          <div className="mt-4 space-y-3">
            {orders.filter((o) => o.refundStatus || o.status === "CANCELLED").length === 0 ? (
              <p className="text-base text-slate-600">No refund records found.</p>
            ) : (
              orders
                .filter((o) => o.refundStatus || o.status === "CANCELLED")
                .map((o) => (
                  <div
                    key={o._id || o.id}
                    className="rounded-xl border border-slate-200 p-3.5 text-sm text-slate-800"
                  >
                    <p className="text-base font-bold text-slate-950">
                      Order #{String(o._id || o.id).slice(-6)}
                    </p>
                    <p className="mt-1 text-slate-700">
                      {o.refundStatus || "Refund initiated (3-5 business days)"}
                    </p>
                  </div>
                ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
