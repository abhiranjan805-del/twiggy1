"use client";

const STEPS = [
  "PLACED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

function getStepIndex(status = "PLACED") {
  const normalized = String(status).toUpperCase().replace(/\s+/g, "_");
  if (normalized.includes("DELIVERED")) return 3;
  if (normalized.includes("OUT") || normalized.includes("RIDER") || normalized.includes("WAY")) {
    return 2;
  }
  if (normalized.includes("PREP") || normalized.includes("KITCHEN") || normalized.includes("CONFIRM")) {
    return 1;
  }
  return 0;
}

export default function OrderStatusOverlay({
  order,
  showConfirmBox = false,
  onDismissConfirm,
}) {
  if (!order) return null;

  const activeIdx = getStepIndex(order.status);
  const orderCode = order.orderId || order._id || order.id || "ORD-LIVE";

  return (
    <>
      {showConfirmBox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="relative w-full max-w-md rounded-3xl bg-emerald-600 p-7 text-center text-white shadow-2xl">
            <button
              type="button"
              onClick={onDismissConfirm}
              aria-label="Close confirmation"
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-sm font-black text-white hover:bg-white/30"
            >
              ✕
            </button>

            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-emerald-700 text-4xl font-black">
              ✓
            </div>

            <h2 className="mt-4 text-2xl font-black">Order Confirmed</h2>
            <p className="mt-2 text-sm font-semibold text-emerald-50">
              {order.paymentMethod || "COD"} · Delivering to{" "}
              <strong>{order.address || order.location || "your location"}</strong>
            </p>
            <p className="mt-3 rounded-xl bg-white/15 py-2 text-xs font-extrabold tracking-wide">
              Order #{orderCode} · ETA {order.etaMinutes ?? 28} mins
            </p>

            <button
              type="button"
              onClick={onDismissConfirm}
              className="mt-5 w-full rounded-xl bg-slate-950 py-3 text-sm font-extrabold text-white hover:bg-slate-900"
            >
              Continue to Live Tracking
            </button>
          </div>
        </div>
      )}

      {!showConfirmBox && (
        <div className="fixed bottom-20 left-1/2 z-40 w-[94%] max-w-4xl -translate-x-1/2 rounded-2xl border border-emerald-200 bg-white/95 p-4 text-slate-950 shadow-2xl backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-black text-emerald-700">
              Live Tracking · {order.status || "PLACED"}
            </div>
            <div className="text-xs font-extrabold text-slate-600">
              ETA: {order.etaMinutes ?? 28} mins · #{orderCode}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-2">
            {STEPS.map((step, i) => (
              <div
                key={step}
                className={`rounded-xl px-2.5 py-2 text-center text-[11px] font-extrabold ${
                  i <= activeIdx
                    ? "bg-emerald-600 text-white"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                {step.replaceAll("_", " ")}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
