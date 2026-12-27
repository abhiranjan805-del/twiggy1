"use client";

import { useEffect, useMemo, useRef, useState } from "react";

const ORDER_STAGES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

function isOrderOkText(text) {
  const t = String(text || "").trim().toLowerCase();
  return /^(ok|okay|yes|confirm|place order|go ahead|proceed)\b/.test(t);
}

function getRecKey(rec, idx = 0) {
  return String(rec?.dishId || rec?.externalId || rec?.id || idx);
}

function getLiveCoords() {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        let address = `Live GPS (${lat}, ${lng})`;
        try {
          const r = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`
          );
          const j = await r.json();
          if (j?.display_name) address = j.display_name;
        } catch {
          // Keep coordinate fallback when reverse geocoding fails
        }
        resolve({ lat, lng, address });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}

function formatStageLabel(status) {
  return String(status || "PLACED").replaceAll("_", " ");
}

function buildAuthHeaders(token) {
  const headers = { "Content-Type": "application/json" };
  if (token && token !== "null" && token !== "undefined") {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export default function GenieChatWidget({
  api,
  agentApi = "http://localhost:4100",
  token,
  userAddress = "",
  onOrderPlaced,
}) {
  const coreApi = String(api || "http://localhost:4000").replace(/\/+$/, "");
  const mcpAgentApi = String(agentApi || "http://localhost:4100").replace(/\/+$/, "");

  const [open, setOpen] = useState(false);
  const [showNudge, setShowNudge] = useState(true);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "What would you like to eat? Example: 'I want veg food under 500 but I don't want peanut'. Tick dishes, attach live location, and confirm to place order.",
      tools: [],
      recommendations: [],
    },
  ]);
  const [sending, setSending] = useState(false);
  const [pickedMap, setPickedMap] = useState({});
  const [liveLocation, setLiveLocation] = useState(null);
  const [locLoading, setLocLoading] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState(null);
  const [activeOrderBanner, setActiveOrderBanner] = useState(null);
  const [agentMode, setAgentMode] = useState("Gemini + MCP");

  const confirmRef = useRef(null);
  const selectedItemsRef = useRef([]);
  const onOrderPlacedRef = useRef(onOrderPlaced);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    onOrderPlacedRef.current = onOrderPlaced;
  }, [onOrderPlaced]);

  useEffect(() => {
    confirmRef.current = pendingConfirm;
  }, [pendingConfirm]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open, pendingConfirm]);

  useEffect(() => {
    if (open) {
      setShowNudge(false);
      return;
    }
    setShowNudge(true);
    let hideTimer = setTimeout(() => setShowNudge(false), 6000);
    const interval = setInterval(() => {
      clearTimeout(hideTimer);
      setShowNudge(true);
      hideTimer = setTimeout(() => setShowNudge(false), 6000);
    }, 20000);
    return () => {
      clearTimeout(hideTimer);
      clearInterval(interval);
    };
  }, [open]);

  // Restore active order on mount (no token required)
  useEffect(() => {
    let cancelled = false;
    const headers =
      token && token !== "null" && token !== "undefined"
        ? { Authorization: `Bearer ${token}` }
        : {};

    (async () => {
      for (const base of [mcpAgentApi, coreApi]) {
        try {
          const res = await fetch(`${base}/api/orders/active`, { headers });
          if (!res.ok) continue;
          const data = await res.json();
          if (!cancelled && data?.order) {
            setActiveOrderBanner(data.order);
            onOrderPlacedRef.current?.(data.order);
            break;
          }
        } catch {
          // Try next endpoint
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [coreApi, mcpAgentApi, token]);

  // Live order banner via SSE stream + polling fallback
  useEffect(() => {
    const orderKey = activeOrderBanner?._id || activeOrderBanner?.orderId;
    if (!orderKey) return;
    const status = String(activeOrderBanner.status || "").toUpperCase();
    if (status === "DELIVERED" || status === "CANCELLED") return;

    let cancelled = false;
    let es = null;
    const headers =
      token && token !== "null" && token !== "undefined"
        ? { Authorization: `Bearer ${token}` }
        : {};

    const syncActive = async () => {
      try {
        const res = await fetch(`${mcpAgentApi}/api/orders/active`, { headers });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.order) {
          setActiveOrderBanner((prev) => ({ ...prev, ...data.order }));
          onOrderPlacedRef.current?.(data.order);
        }
      } catch {
        // Ignore transient network errors
      }
    };

    try {
      const tokenQuery =
        token && token !== "null" && token !== "undefined"
          ? `?token=${encodeURIComponent(token)}`
          : "";
      const streamUrl = `${mcpAgentApi}/api/orders/stream${tokenQuery}`;
      es = new EventSource(streamUrl);
      es.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data || "{}");
          if (!cancelled && parsed?.order) {
            setActiveOrderBanner((prev) => ({ ...prev, ...parsed.order }));
            onOrderPlacedRef.current?.(parsed.order);
          }
        } catch {
          // Ignore malformed SSE chunk
        }
      };
      es.onerror = () => {
        es?.close();
      };
    } catch {
      // Fallback to interval polling
    }

    const timer = setInterval(syncActive, 5000);
    return () => {
      cancelled = true;
      es?.close();
      clearInterval(timer);
    };
  }, [
    activeOrderBanner?._id,
    activeOrderBanner?.orderId,
    activeOrderBanner?.status,
    mcpAgentApi,
    token,
  ]);

  const latestRecommendations = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const recs = messages[i]?.recommendations;
      if (Array.isArray(recs) && recs.length > 0) return recs;
    }
    return [];
  }, [messages]);

  const selectedItems = useMemo(
    () =>
      latestRecommendations
        .map((rec, idx) => {
          const key = getRecKey(rec, idx);
          const entry = pickedMap[key];
          if (!entry?.checked) return null;
          const qty = Math.max(1, Number(entry.qty || 1));
          return { ...rec, _key: key, qty };
        })
        .filter(Boolean),
    [latestRecommendations, pickedMap]
  );

  useEffect(() => {
    selectedItemsRef.current = selectedItems;
  }, [selectedItems]);

  const selectedTotal = useMemo(
    () => selectedItems.reduce((sum, item) => sum + Number(item.price || 0) * item.qty, 0),
    [selectedItems]
  );

  function resolveDeliveryAddress(loc, fallbackAddr) {
    return loc?.address || userAddress || fallbackAddr || "Saved Delivery Address";
  }

  async function captureLiveLocation() {
    setLocLoading(true);
    const loc = await getLiveCoords();
    if (loc) {
      setLiveLocation(loc);
      setPendingConfirm((prev) => (prev ? { ...prev, address: loc.address } : prev));
    }
    setLocLoading(false);
    return loc;
  }

  function toggleDish(key) {
    setPendingConfirm(null);
    confirmRef.current = null;
    setPickedMap((prev) => {
      const curr = prev[key] || { checked: false, qty: 1 };
      return { ...prev, [key]: { checked: !curr.checked, qty: curr.qty || 1 } };
    });
  }

  function updateQty(key, delta) {
    setPendingConfirm(null);
    confirmRef.current = null;
    setPickedMap((prev) => {
      const curr = prev[key] || { checked: true, qty: 1 };
      const nextQty = curr.qty + delta;
      if (nextQty <= 0) return { ...prev, [key]: { checked: false, qty: 1 } };
      return { ...prev, [key]: { checked: true, qty: nextQty } };
    });
  }

  async function createMcpPreview(loc, itemsToUse) {
    const items = itemsToUse && itemsToUse.length > 0 ? itemsToUse : selectedItemsRef.current;
    if (!items || items.length === 0) {
      throw new Error("Please tick at least one dish first.");
    }

    const res = await fetch(`${mcpAgentApi}/api/agent/select-and-preview`, {
      method: "POST",
      headers: buildAuthHeaders(token),
      body: JSON.stringify({
        selectedItems: items.map((i) => ({
          dishId: i.dishId || i.id,
          externalId: i.externalId || i.dishId || i.id,
          name: i.name,
          restaurantName: i.restaurantName || "Twiggy Kitchen",
          price: Number(i.price || 0),
          qty: i.qty,
          restaurantId: i.restaurantId || "",
        })),
        liveLocation: loc,
        address: resolveDeliveryAddress(loc, ""),
        paymentMethod: "COD",
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Preview failed");

    const preview = data.preview || {};
    const addr = resolveDeliveryAddress(loc, preview.deliveryLocation?.address || preview.address);
    const total = preview.total ?? items.reduce((s, i) => s + Number(i.price || 0) * i.qty, 0);

    return {
      confirmationId: preview.confirmationId,
      total,
      address: addr,
      items,
      toolsCalled: ["select_dishes", "set_delivery_location", "preview_order"],
    };
  }

  async function requestAgentConfirmation() {
    if (selectedItems.length === 0 || sending) return;

    setSending(true);
    try {
      const loc = (await getLiveCoords()) || liveLocation;
      if (loc) setLiveLocation(loc);

      const draft = await createMcpPreview(loc, selectedItems);
      setPendingConfirm(draft);
      confirmRef.current = draft;

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text:
            `Please confirm your order:\n` +
            `• Items: ${selectedItems.map((i) => `${i.name} ×${i.qty}`).join(", ")}\n` +
            `• Total: ₹${draft.total}\n` +
            `• Live Location: ${draft.address}\n` +
            `Click OK — Place Order or reply 'ok'.`,
          tools: draft.toolsCalled,
          recommendations: [],
          confirmDraft: draft,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: err?.message || "Could not prepare confirmation." },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function placeConfirmedOrder(draftOverride) {
    if (sending) return;

    setSending(true);
    try {
      const loc = (await getLiveCoords()) || liveLocation;
      if (loc) setLiveLocation(loc);

      let draft = draftOverride || confirmRef.current || pendingConfirm;
      if (!draft?.confirmationId) {
        draft = await createMcpPreview(loc, draft?.items || selectedItemsRef.current);
      }

      const finalAddr = resolveDeliveryAddress(loc, draft.address);

      const res = await fetch(`${mcpAgentApi}/api/agent/confirm`, {
        method: "POST",
        headers: buildAuthHeaders(token),
        body: JSON.stringify({
          confirmationId: draft.confirmationId,
          liveLocation: loc || { address: finalAddr },
          address: finalAddr,
          paymentMethod: "COD",
          source: "gemini",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Order failed");

      const rawOrder = data?.order || {};
      const order = {
        ...rawOrder,
        orderId: rawOrder.orderId || rawOrder._id || `ORD-${Date.now()}`,
        status: rawOrder.status || "PLACED",
        etaMinutes: rawOrder.etaMinutes || 28,
        address: rawOrder.address || finalAddr,
        deliveryLocation: rawOrder.deliveryLocation || loc || { address: finalAddr },
        total: rawOrder.total ?? draft.total,
        items: rawOrder.items || draft.items || [],
      };

      setPendingConfirm(null);
      confirmRef.current = null;
      setPickedMap({});
      setActiveOrderBanner(data.liveBanner ? { ...order, ...data.liveBanner } : order);

      const orderedNames = (draft.items || []).map((i) => `${i.name} ×${i.qty}`).join(", ");
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Order confirmed via MCP${
            orderedNames ? ` for ${orderedNames}` : ""
          }. Delivering to ${order.address} in ~${order.etaMinutes} mins.`,
          tools: ["select_dishes", "preview_order", "place_order"],
          recommendations: [],
        },
      ]);
      onOrderPlacedRef.current?.(order);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: err?.message || "Could not place order." },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function sendMessage(textToSend) {
    const clean = (textToSend ?? input).trim();
    if (!clean || sending) return;
    if (!textToSend) setInput("");

    const nextMessages = [...messages, { role: "user", text: clean }];
    setMessages(nextMessages);

    const activeDraft = confirmRef.current || pendingConfirm;
    if (activeDraft?.confirmationId && isOrderOkText(clean)) {
      await placeConfirmedOrder(activeDraft);
      return;
    }

    setSending(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 28000);

    try {
      const loc = liveLocation || (await getLiveCoords());
      if (loc) setLiveLocation(loc);

      const res = await fetch(`${mcpAgentApi}/api/agent/recommend`, {
        method: "POST",
        headers: buildAuthHeaders(token),
        body: JSON.stringify({ message: clean, liveLocation: loc }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Agent failed (${res.status})`);

      const provider = data?.intent?.provider || "gemini";
      setAgentMode(`${provider} + MCP`);

      const rawList = Array.isArray(data.dishes) ? data.dishes : [];
      const recs = rawList.map((d, idx) => ({
        id: d.dishId || d.externalId || d.id || String(idx),
        dishId: d.dishId,
        externalId: d.externalId,
        name: d.name,
        price: d.price,
        restaurantId: d.restaurantId,
        restaurantName: d.restaurantName || "Twiggy Kitchen",
      }));

      setPickedMap({});
      setPendingConfirm(null);
      confirmRef.current = null;
      setMessages([
        ...nextMessages,
        {
          role: "assistant",
          text:
            data.reply ||
            (recs.length
              ? "Here are your options — tick multiple dishes to order."
              : "No matching dishes found right now. Try adjusting budget or diet."),
          tools: ["gemini_intent", "guardrails_filter", "recommend_dishes"],
          recommendations: recs,
        },
      ]);
    } catch (err) {
      const msg =
        err?.name === "AbortError"
          ? "Request timed out. Check if server1.js is running."
          : err?.message || "MCP agent server unreachable.";
      setMessages([...nextMessages, { role: "assistant", text: msg }]);
    } finally {
      clearTimeout(timer);
      setSending(false);
    }
  }

  const currentStageIdx = Math.max(
    0,
    ORDER_STAGES.indexOf(String(activeOrderBanner?.status || "PLACED").toUpperCase())
  );

  return (
    <>
      <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2">
        {!open && showNudge && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="animate-bounce rounded-2xl rounded-br-sm border border-amber-300 bg-white px-3.5 py-2 text-xs font-extrabold text-neutral-900 shadow-xl"
          >
            May I help you? ✨
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-full bg-neutral-900 px-4 py-3 text-sm font-bold text-white shadow-xl hover:bg-neutral-800"
        >
          ✨ Genie MCP
        </button>
      </div>

      {open && (
        <div className="fixed bottom-20 right-3 z-50 flex h-[76vh] w-[94vw] max-w-md flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl sm:right-5">
          <div className="flex items-center justify-between border-b bg-neutral-900 px-4 py-3 text-white">
            <div>
              <p className="text-sm font-bold">Genie AI Agent</p>
              <p className="text-[11px] text-neutral-300">
                {agentMode} · Tick → OK → Live Track
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={captureLiveLocation}
                disabled={locLoading}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
              >
                {locLoading ? "..." : liveLocation ? "📍 Live" : "📍 GPS"}
              </button>
              <button type="button" onClick={() => setOpen(false)} className="text-sm font-bold">
                ✕
              </button>
            </div>
          </div>

          <div className="bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-900">
            📍 {resolveDeliveryAddress(liveLocation, "")}
          </div>

          {activeOrderBanner && (
            <div className="border-b border-emerald-200 bg-emerald-600 px-3.5 py-2 text-xs text-white">
              <div className="flex items-center justify-between font-bold">
                <span>🚴 {formatStageLabel(activeOrderBanner.status)}</span>
                <span>~{activeOrderBanner.etaMinutes} min</span>
              </div>
              <div className="mt-1.5 flex items-center gap-1">
                {ORDER_STAGES.map((stage, idx) => (
                  <span
                    key={stage}
                    className={`h-1.5 flex-1 rounded-full ${
                      idx <= currentStageIdx ? "bg-white" : "bg-emerald-900/40"
                    }`}
                    title={formatStageLabel(stage)}
                  />
                ))}
              </div>
              <p className="mt-1 truncate text-[11px] text-emerald-100">
                #{activeOrderBanner.orderId} · {activeOrderBanner.address}
              </p>
            </div>
          )}

          <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-sm">
            {messages.map((m, i) => (
              <div
                key={i}
                className={`rounded-2xl p-3 ${
                  m.role === "user"
                    ? "ml-8 bg-orange-600 text-white"
                    : "mr-6 bg-neutral-100 text-neutral-900"
                }`}
              >
                <p className="whitespace-pre-line">{m.text}</p>

                {m.recommendations?.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {m.recommendations.map((rec, idx) => {
                      const key = getRecKey(rec, idx);
                      const entry = pickedMap[key] || { checked: false, qty: 1 };
                      return (
                        <label
                          key={key}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                            entry.checked
                              ? "border-orange-500 bg-orange-50 text-neutral-950"
                              : "border-neutral-200 bg-white text-neutral-800"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={Boolean(entry.checked)}
                              onChange={() => toggleDish(key)}
                              className="h-4 w-4 accent-orange-600"
                            />
                            <div>
                              <strong>{rec.name}</strong> · ₹{rec.price} ({rec.restaurantName})
                            </div>
                          </div>
                          <div
                            className="flex items-center gap-1"
                            onClick={(e) => e.preventDefault()}
                          >
                            <button
                              type="button"
                              onClick={() => updateQty(key, -1)}
                              className="h-6 w-6 rounded bg-neutral-100 font-bold"
                            >
                              -
                            </button>
                            <span className="w-4 text-center font-bold">{entry.qty || 1}</span>
                            <button
                              type="button"
                              onClick={() => updateQty(key, 1)}
                              className="h-6 w-6 rounded bg-orange-600 font-bold text-white"
                            >
                              +
                            </button>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}

                {m.confirmDraft?.confirmationId &&
                  pendingConfirm?.confirmationId === m.confirmDraft.confirmationId && (
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => placeConfirmedOrder(m.confirmDraft)}
                        className="flex-1 rounded-lg bg-emerald-600 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        {sending ? "Placing via MCP..." : "OK — Place Order"}
                      </button>
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => {
                          setPendingConfirm(null);
                          confirmRef.current = null;
                        }}
                        className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-bold text-neutral-800"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                {m.tools?.length > 0 && (
                  <p className="mt-2 text-[11px] text-neutral-500">
                    Tools: {m.tools.join(" → ")}
                  </p>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {selectedItems.length > 0 && !pendingConfirm && (
            <div className="flex items-center justify-between gap-2 border-t bg-amber-50 px-3.5 py-2 text-xs">
              <span className="font-bold text-neutral-900">
                {selectedItems.length} ticked · ₹{selectedTotal}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={sending}
                  onClick={requestAgentConfirmation}
                  className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 font-bold text-neutral-900 hover:bg-neutral-100"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => placeConfirmedOrder(null)}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                >
                  {sending ? "Ordering..." : "OK Order"}
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex gap-2 border-t p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                pendingConfirm
                  ? "Type 'ok' or click OK — Place Order..."
                  : "Veg under 500, no peanut..."
              }
              className="flex-1 rounded-xl border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-orange-600"
            />
            <button
              type="submit"
              disabled={sending}
              className="rounded-xl bg-orange-600 px-4 py-2 text-sm font-bold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              Send
            </button>
          </form>
        </div>
      )}
    </>
  );
}
