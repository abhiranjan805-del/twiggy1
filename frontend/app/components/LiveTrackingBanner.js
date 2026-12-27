"use client";

import { useEffect, useMemo, useRef, useState } from "react";

const STORAGE_KEY = "twiggy_active_order";

function normalizeOrderWithExpiry(rawOrder) {
  if (!rawOrder || typeof rawOrder !== "object") return null;
  const order = rawOrder.order || rawOrder;
  const id = order._id || order.id || order.orderId;
  if (!id) return null;

  const etaMinutes = Number(order.etaMinutes ?? order.prepTime ?? 28);
  const placedAt = Number(order.placedAt || Date.now());
  const expiresAt = Number(
    order.expiresAt || placedAt + Math.max(1, etaMinutes) * 60 * 1000
  );

  return {
    ...order,
    etaMinutes,
    placedAt,
    expiresAt,
    status: order.status || "CONFIRMED",
  };
}

export default function LiveTrackingBanner({ api, order, onUpdate, onDismiss }) {
  const [resolvedOrder, setResolvedOrder] = useState(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);

  // Sync incoming order prop & persist with expiry timestamp
  useEffect(() => {
    const normalized = normalizeOrderWithExpiry(order);
    if (!normalized) return;

    const statusUpper = String(normalized.status || "").toUpperCase();
    if (statusUpper === "DELIVERED" || normalized.expiresAt <= Date.now()) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {}
      setResolvedOrder(null);
      onDismiss?.();
      return;
    }

    setResolvedOrder(normalized);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }, [order, onDismiss]);

  // Hydrate from localStorage on route change / refresh
  useEffect(() => {
    if (resolvedOrder) return;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      const normalized = normalizeOrderWithExpiry(saved);
      if (!normalized) return;

      const statusUpper = String(normalized.status || "").toUpperCase();
      if (statusUpper === "DELIVERED" || normalized.expiresAt <= Date.now()) {
        localStorage.removeItem(STORAGE_KEY);
        return;
      }

      setResolvedOrder(normalized);
      onUpdate?.(normalized);
    } catch {}
  }, [resolvedOrder, onUpdate]);

  // Live countdown ticker (only hides when timer reaches 0 or DELIVERED)
  useEffect(() => {
    if (!resolvedOrder?.expiresAt) return;

    const tick = () => {
      const statusUpper = String(resolvedOrder.status || "").toUpperCase();
      const left = resolvedOrder.expiresAt - Date.now();

      if (statusUpper === "DELIVERED" || left <= 0) {
        setRemainingMs(0);
        setResolvedOrder(null);
        setOffset({ x: 0, y: 0 });
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {}
        onDismiss?.();
        return;
      }

      setRemainingMs(left);
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [resolvedOrder, onDismiss]);

  // Optional backend polling (preserves expiresAt so banner doesn't vanish early)
  useEffect(() => {
    const id = resolvedOrder?._id || resolvedOrder?.id;
    if (!id || !api) return;

    const timer = setInterval(() => {
      fetch(`${api}/api/orders/${encodeURIComponent(id)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const nextRaw = data?.order || data;
          if (!nextRaw || (!nextRaw._id && !nextRaw.id)) return;

          const statusUpper = String(nextRaw.status || "").toUpperCase();
          if (statusUpper === "DELIVERED") {
            setResolvedOrder(null);
            try {
              localStorage.removeItem(STORAGE_KEY);
            } catch {}
            onDismiss?.();
            return;
          }

          setResolvedOrder((prev) => {
            const merged = normalizeOrderWithExpiry({
              ...prev,
              ...nextRaw,
              placedAt: prev?.placedAt || nextRaw.placedAt,
              expiresAt: prev?.expiresAt || nextRaw.expiresAt,
            });
            if (merged) {
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
              } catch {}
              onUpdate?.(merged);
            }
            return merged;
          });
        })
        .catch(() => {});
    }, 5000);

    return () => clearInterval(timer);
  }, [api, resolvedOrder?._id, resolvedOrder?.id, onUpdate, onDismiss]);

  const formattedTimer = useMemo(() => {
    const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }, [remainingMs]);

  if (!resolvedOrder || remainingMs <= 0) return null;

  function handlePointerDown(e) {
    if (e.target.closest("button")) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      startX: e.clientX - offset.x,
      startY: e.clientY - offset.y,
    };
  }

  function handlePointerMove(e) {
    if (!dragRef.current) return;
    setOffset({
      x: e.clientX - dragRef.current.startX,
      y: e.clientY - dragRef.current.startY,
    });
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  const orderCode =
    resolvedOrder.orderId || resolvedOrder._id || resolvedOrder.id || "LIVE";

  return (
    <div
      style={{
        transform: `translate3d(calc(-50% + ${offset.x}px), ${offset.y}px, 0)`,
        touchAction: "none",
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="fixed bottom-4 left-1/2 z-50 w-[94%] max-w-4xl cursor-grab select-none active:cursor-grabbing"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-emerald-300 bg-emerald-600 px-5 py-3.5 text-xs font-extrabold text-white shadow-[0_18px_40px_rgba(5,150,105,0.45)] sm:text-sm">
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-emerald-800/80 px-2 py-1 text-[11px] tracking-wider text-emerald-100">
            ⋮⋮ DRAG
          </span>
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-lime-200 ring-4 ring-white/30" />
          <span>
            {resolvedOrder.status || "CONFIRMED"} · Delivering to{" "}
            {resolvedOrder.address || resolvedOrder.location || "your location"}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="rounded-lg bg-emerald-950/50 px-3 py-1 font-mono text-xs font-black text-lime-200">
            #{orderCode} · {formattedTimer} left
          </span>
        </div>
      </div>
    </div>
  );
}
