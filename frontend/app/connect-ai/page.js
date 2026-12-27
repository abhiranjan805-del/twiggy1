"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, "");
const DEFAULT_MCP_URL = (process.env.NEXT_PUBLIC_MCP_URL || `${API}/mcp`).replace(/\/+$/, "");

function getOrderStorageKey(user) {
  const uid = user?._id || user?.id || user?.email;
  return uid ? `twiggy_active_order_${uid}` : "twiggy_active_order";
}

function normalizeToken(raw) {
  return String(raw || "").replace(/^Bearer\s+/i, "").trim();
}

function buildAuthHeaders({ authMode, headerName, token, fallbackToken }) {
  const clean = normalizeToken(token || fallbackToken);
  if (!clean) return {};
  if (authMode === "api_key") {
    return { [(headerName || "X-API-Key").trim()]: clean };
  }
  return { Authorization: `Bearer ${clean}` };
}

async function callMcpTool({ mcpUrl, headers, name, args = {} }) {
  const res = await fetch(mcpUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now() + Math.floor(Math.random() * 1000),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    throw new Error(data?.error?.message || `MCP call failed (${res.status})`);
  }
  const content = data?.result?.structuredContent;
  if (data?.result?.isError) {
    throw new Error(content?.error || "Tool returned an error");
  }
  return content;
}

export default function ConnectAiPage() {
  const router = useRouter();

  // Auth & user
  const [sessionToken, setSessionToken] = useState("");
  const [user, setUser] = useState(null);

  // External AI MCP connection inputs
  const [clientType, setClientType] = useState("gemini");
  const [authMode, setAuthMode] = useState("bearer");
  const [headerName, setHeaderName] = useState("X-API-Key");
  const [mcpUrl, setMcpUrl] = useState(DEFAULT_MCP_URL);
  const [customToken, setCustomToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [copied, setCopied] = useState("");
  const [connected, setConnected] = useState(false);
  const [tools, setTools] = useState([]);
  const [connecting, setConnecting] = useState(false);
  const [connMsg, setConnMsg] = useState("");

  // Current delivery location & filters
  const [city, setCity] = useState("Patna");
  const [currentLocation, setCurrentLocation] = useState("Patna, IN");
  const [locating, setLocating] = useState(false);
  const [savingLoc, setSavingLoc] = useState(false);
  const [diet, setDiet] = useState("nonveg");
  const [maxPrice, setMaxPrice] = useState(300);
  const [excludeText, setExcludeText] = useState("chicken");
  const [paymentMethod, setPaymentMethod] = useState("COD");

  // Genie-style chat + clickable recommendations
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "Ask me anything — e.g. '300 ke andar non-veg dish do, chicken nahi chahiye'. Select dishes, adjust quantity, confirm in text, and I'll place your order at your current location.",
    },
  ]);
  const [promptInput, setPromptInput] = useState("300 ke andar non-veg dish do, chicken nahi chahiye");
  const [recommendations, setRecommendations] = useState([]);
  const [selectedMap, setSelectedMap] = useState({}); // { [dishId]: qty }
  const [loadingRecs, setLoadingRecs] = useState(false);

  // Text-based single confirmation state
  const [pendingDraft, setPendingDraft] = useState(null);
  const [confirmText, setConfirmText] = useState("");
  const [preparingDraft, setPreparingDraft] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [placedOrder, setPlacedOrder] = useState(null);
  const [error, setError] = useState("");

  const authHeaders = useMemo(
    () =>
      buildAuthHeaders({
        authMode,
        headerName,
        token: customToken,
        fallbackToken: sessionToken,
      }),
    [authMode, headerName, customToken, sessionToken]
  );

  const syncActiveOrderFromBackend = useCallback(async (jwt, currentUser) => {
    if (!jwt) return;
    try {
      const res = await fetch(`${API}/api/orders/active`, {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (data?.order) {
        const ord = data.order;
        setPlacedOrder(ord);
        try {
          localStorage.setItem(getOrderStorageKey(currentUser), JSON.stringify(ord));
          localStorage.setItem("twiggy_active_order", JSON.stringify(ord));
        } catch {}
      }
    } catch {}
  }, []);

  useEffect(() => {
    const savedJwt = typeof window !== "undefined" ? localStorage.getItem("twiggy_token") || "" : "";
    setSessionToken(savedJwt);

    try {
      const savedConn = JSON.parse(localStorage.getItem("twiggy_mcp_conn") || "null");
      if (savedConn) {
        setClientType(savedConn.clientType || "gemini");
        setAuthMode(savedConn.authMode || "bearer");
        setHeaderName(savedConn.headerName || "X-API-Key");
        setMcpUrl(savedConn.mcpUrl || DEFAULT_MCP_URL);
        if (savedConn.customToken) setCustomToken(savedConn.customToken);
      }
    } catch {}

    if (!savedJwt) return;

    fetch(`${API}/api/auth/me`, {
      headers: { Authorization: `Bearer ${savedJwt}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.user) return;
        setUser(d.user);
        const loc = d.user.address || `${d.user.profile?.city || "Patna"}, IN`;
        setCurrentLocation(loc);
        setCity(d.user.profile?.city || "Patna");
        syncActiveOrderFromBackend(savedJwt, d.user);
      })
      .catch(() => {});
  }, [syncActiveOrderFromBackend]);

  const effectiveToken = normalizeToken(customToken || sessionToken) || "YOUR_JWT_TOKEN";

  const clientConfigJson = useMemo(() => {
    const targetUrl = mcpUrl.trim() || DEFAULT_MCP_URL;
    if (clientType === "claude") {
      return JSON.stringify(
        {
          mcpServers: {
            twiggy: {
              command: "npx",
              args: [
                "mcp-remote",
                targetUrl,
                "--header",
                authMode === "api_key"
                  ? `${headerName || "X-API-Key"}: ${effectiveToken}`
                  : `Authorization: Bearer ${effectiveToken}`,
              ],
            },
          },
        },
        null,
        2
      );
    }
    return JSON.stringify(
      {
        name: "Twiggy Ordering MCP",
        client: clientType,
        transport: "streamable-http",
        url: targetUrl,
        headers:
          authMode === "api_key"
            ? { [headerName || "X-API-Key"]: effectiveToken }
            : { Authorization: `Bearer ${effectiveToken}` },
      },
      null,
      2
    );
  }, [clientType, mcpUrl, authMode, headerName, effectiveToken]);

  const selectedItems = useMemo(
    () =>
      recommendations
        .filter((d) => (selectedMap[d.dishId] || 0) > 0)
        .map((d) => ({ ...d, qty: selectedMap[d.dishId] })),
    [recommendations, selectedMap]
  );

  const selectedTotal = useMemo(
    () => selectedItems.reduce((sum, d) => sum + Number(d.price || 0) * Number(d.qty || 1), 0),
    [selectedItems]
  );

  async function copyText(key, value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(""), 1500);
    } catch {}
  }

  async function detectBrowserLocation() {
    if (!navigator.geolocation) {
      setError("Browser geolocation supported nahi hai.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude.toFixed(4);
        const lon = pos.coords.longitude.toFixed(4);
        let label = `${lat}, ${lon} (${city})`;
        try {
          const r = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`
          );
          if (r.ok) {
            const j = await r.json();
            if (j?.display_name) label = j.display_name.split(",").slice(0, 3).join(", ");
          }
        } catch {}
        setCurrentLocation(label);
        setPendingDraft(null);
        setLocating(false);
      },
      () => {
        setError("Location permission denied. Address manually enter karo.");
        setLocating(false);
      }
    );
  }

  async function handleSaveLocationToProfile() {
    const jwt = normalizeToken(customToken || sessionToken);
    if (!jwt || !currentLocation.trim()) return;
    setSavingLoc(true);
    try {
      const res = await fetch(`${API}/api/auth/profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({
          address: currentLocation.trim(),
          profile: { city: city.trim() || "Patna" },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.user) setUser(data.user);
    } finally {
      setSavingLoc(false);
    }
  }

  async function handleConnectMcp(e) {
    e?.preventDefault();
    setError("");
    setConnMsg("");
    if (Object.keys(authHeaders).length === 0) {
      setError("Token ya API Key daalo (ya pehle dashboard se login karo).");
      return;
    }

    const cleanUrl = mcpUrl.trim() || DEFAULT_MCP_URL;
    try {
      localStorage.setItem(
        "twiggy_mcp_conn",
        JSON.stringify({
          clientType,
          authMode,
          headerName: headerName.trim() || "X-API-Key",
          mcpUrl: cleanUrl,
          customToken: customToken.trim(),
        })
      );
      if (authMode === "bearer" && customToken.trim()) {
        const cleanJwt = normalizeToken(customToken);
        localStorage.setItem("twiggy_token", cleanJwt);
        setSessionToken(cleanJwt);
      }
    } catch {}

    setConnecting(true);
    try {
      const headers = { "Content-Type": "application/json", ...authHeaders };
      const initRes = await fetch(cleanUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      });
      if (!initRes.ok) throw new Error(`Initialize failed (${initRes.status})`);

      const listRes = await fetch(cleanUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      });
      const listData = await listRes.json().catch(() => ({}));
      const toolList = listData?.result?.tools || [];
      setTools(toolList);
      setConnected(true);
      setConnMsg(`Connected (${clientType.toUpperCase()}) · ${toolList.length} tools ready`);
    } catch (err) {
      setConnected(false);
      setTools([]);
      setError(err.message || "MCP connection failed");
    } finally {
      setConnecting(false);
    }
  }

  function applyPreset(preset) {
    setDiet(preset.diet);
    setMaxPrice(preset.maxPrice);
    setExcludeText(preset.exclude);
    setPromptInput(preset.prompt);
  }

  async function handleAskRecommendations(e) {
    e?.preventDefault();
    setError("");
    const text = promptInput.trim();
    if (!text) return;

    if (Object.keys(authHeaders).length === 0) {
      setError("Pehle MCP token set karo ya dashboard se login karo.");
      return;
    }

    setMessages((prev) => [...prev, { role: "user", text }]);
    setLoadingRecs(true);
    setPendingDraft(null);

    const targetUrl = mcpUrl.trim() || DEFAULT_MCP_URL;
    const targetCity = city.trim() || "Patna";
    const priceCap = Number(maxPrice) || 300;
    const exclude = excludeText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      let list = [];
      try {
        const data = await callMcpTool({
          mcpUrl: targetUrl,
          headers: authHeaders,
          name: "recommend_dishes",
          args: { city: targetCity, diet, maxPrice: priceCap, exclude, limit: 12 },
        });
        list = data?.recommendations || [];
      } catch (mcpErr) {
        const msg = String(mcpErr?.message || "").toLowerCase();
        if (!msg.includes("unknown tool")) throw mcpErr;

        // Graceful fallback if backend runs older mcp.js
        const restRes = await callMcpTool({
          mcpUrl: targetUrl,
          headers: authHeaders,
          name: "search_restaurants",
          args: { city: targetCity, limit: 8 },
        });
        const collected = [];
        for (const r of (restRes?.restaurants || []).slice(0, 5)) {
          const menuRes = await callMcpTool({
            mcpUrl: targetUrl,
            headers: authHeaders,
            name: "get_menu",
            args: { restaurantId: r.id, diet, exclude, maxPrice: priceCap },
          });
          for (const d of menuRes?.dishes || []) {
            collected.push({
              dishId: d.dishId,
              name: d.name,
              price: d.price,
              restaurantId: r.id,
              restaurantName: menuRes?.restaurantName || r.name,
            });
          }
        }
        list = collected.slice(0, 12);
      }

      setRecommendations(list);
      setSelectedMap(list[0] ? { [list[0].dishId]: 1 } : {});

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text:
            list.length > 0
              ? `Found ${list.length} safe ${diet} options ≤ ₹${priceCap} (excluding ${
                  exclude.join(", ") || "none"
                }). Select dishes, adjust qty, then confirm in text for ${currentLocation}.`
              : `No matching dishes under ₹${priceCap}. Try increasing budget or changing filters.`,
        },
      ]);
    } catch (err) {
      const msg = err.message || "Recommendation failed";
      setError(msg);
      setMessages((prev) => [...prev, { role: "assistant", text: `Error: ${msg}` }]);
    } finally {
      setLoadingRecs(false);
    }
  }

  function toggleDish(dishId) {
    setPendingDraft(null);
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[dishId]) delete next[dishId];
      else next[dishId] = 1;
      return next;
    });
  }

  function adjustQty(dishId, delta) {
    setPendingDraft(null);
    setSelectedMap((prev) => {
      const next = { ...prev };
      const q = (next[dishId] || 0) + delta;
      if (q <= 0) delete next[dishId];
      else next[dishId] = Math.min(q, 10);
      return next;
    });
  }

  async function handleCreateTextConfirmation() {
    setError("");
    if (selectedItems.length === 0) {
      setError("Kam se kam ek dish select karo.");
      return;
    }
    if (!currentLocation.trim()) {
      setError("Delivery address / current location required hai.");
      return;
    }

    const targetUrl = mcpUrl.trim() || DEFAULT_MCP_URL;
    setPreparingDraft(true);
    try {
      for (const item of selectedItems) {
        await callMcpTool({
          mcpUrl: targetUrl,
          headers: authHeaders,
          name: "add_to_cart",
          args: { dishId: item.dishId, qty: item.qty },
        });
      }

      const preview = await callMcpTool({
        mcpUrl: targetUrl,
        headers: authHeaders,
        name: "preview_order",
        args: {
          address: currentLocation.trim(),
          city: city.trim() || "Patna",
          receiverName: user?.name || "Customer",
          phone: user?.phone || "",
          paymentMethod,
        },
      });

      const draft = {
        confirmationId: preview.confirmationId,
        restaurantName: preview.restaurantName || selectedItems[0]?.restaurantName || "Twiggy Kitchen",
        items: selectedItems.map((i) => ({ name: i.name, price: i.price, qty: i.qty })),
        total: Number(preview.total ?? selectedTotal),
        address: currentLocation.trim(),
      };

      setPendingDraft(draft);
      setConfirmText(`Yes, confirm order ${draft.confirmationId}`);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Selected: ${draft.items
            .map((i) => `${i.name} ×${i.qty} (₹${i.price * i.qty})`)
            .join(", ")} · Total ₹${draft.total}. Deliver to "${draft.address}"? Type "confirm" or "${
            draft.confirmationId
          }" below to place once.`,
        },
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setPreparingDraft(false);
    }
  }

  async function handleTextConfirmAndPlace(e) {
    e?.preventDefault();
    setError("");
    if (!pendingDraft) return;

    const normalized = confirmText.trim().toLowerCase();
    const isConfirmed =
      normalized.includes("confirm") ||
      normalized.includes("yes") ||
      normalized.includes(pendingDraft.confirmationId.toLowerCase());

    if (!isConfirmed) {
      setError(`Confirmation text me "confirm" ya "${pendingDraft.confirmationId}" likho.`);
      return;
    }

    setMessages((prev) => [...prev, { role: "user", text: confirmText.trim() }]);
    setPlacing(true);
    const targetUrl = mcpUrl.trim() || DEFAULT_MCP_URL;

    try {
      const res = await callMcpTool({
        mcpUrl: targetUrl,
        headers: authHeaders,
        name: "place_order",
        args: {
          confirmationId: pendingDraft.confirmationId,
          acknowledged: true,
          addressConfirmed: true,
          address: pendingDraft.address,
          receiverName: user?.name || "Customer",
          phone: user?.phone || "",
          paymentMethod,
          source:
            clientType === "chatgpt" || clientType === "gemini" || clientType === "claude"
              ? clientType
              : "mcp",
        },
      });

      const etaMinutes = Number(res?.etaMinutes || 28);
      const placedAt = Number(res?.placedAt || Date.now());
      const expiresAt = Number(res?.expiresAt || placedAt + etaMinutes * 60 * 1000);

      const orderObj = {
        _id: res.orderId,
        id: res.orderId,
        orderId: res.orderNumber || res.orderId,
        restaurantName: pendingDraft.restaurantName,
        items: pendingDraft.items,
        total: Number(res.total ?? pendingDraft.total),
        address: res.address || pendingDraft.address,
        status: res.status || "PLACED",
        etaMinutes,
        placedAt,
        expiresAt,
      };

      const key = getOrderStorageKey(user);
      try {
        localStorage.setItem(key, JSON.stringify(orderObj));
        localStorage.setItem("twiggy_active_order", JSON.stringify(orderObj));
      } catch {}

      setPlacedOrder(orderObj);
      setPendingDraft(null);
      setSelectedMap({});
      setConfirmText("");

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Order confirmed! Delivering to ${orderObj.address} in ~${orderObj.etaMinutes} mins (#${orderObj.orderId}). Live tracking is active on your dashboard.`,
        },
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setPlacing(false);
    }
  }

  async function handleCancelActiveOrder() {
    const orderMongoId = placedOrder?._id || placedOrder?.id;
    if (!orderMongoId) return;
    setCancelling(true);
    setError("");
    try {
      const res = await callMcpTool({
        mcpUrl: mcpUrl.trim() || DEFAULT_MCP_URL,
        headers: authHeaders,
        name: "cancel_order",
        args: { orderId: String(orderMongoId) },
      });
      setPlacedOrder((prev) =>
        prev ? { ...prev, status: res?.status || "CANCELLED", refundStatus: res?.refundStatus } : null
      );
      try {
        localStorage.removeItem(getOrderStorageKey(user));
        localStorage.removeItem("twiggy_active_order");
      } catch {}
    } catch (err) {
      setError(err.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-slate-50 px-4 py-6 font-sans text-slate-950 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">
              Genie AI Agent · MCP-Backed
            </span>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              AI Ordering &amp; External MCP Connect
            </h1>
            <p className="text-sm font-medium text-slate-700">
              {user ? `Logged in: ${user.name} (${user.email})` : "Login on Dashboard to auto-sync account"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-100"
          >
            ← Dashboard &amp; Live Tracking
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-900">
            {error}
          </div>
        )}

        {placedOrder && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
            <div>
              <p className="text-xs font-bold uppercase text-emerald-800">Active Order Status</p>
              <p className="text-base font-extrabold text-emerald-950">
                #{placedOrder.orderId} · {placedOrder.status} · Delivering to {placedOrder.address}
              </p>
            </div>
            <div className="flex gap-2">
              {!["DELIVERED", "CANCELLED"].includes(placedOrder.status) && (
                <button
                  type="button"
                  onClick={handleCancelActiveOrder}
                  disabled={cancelling}
                  className="rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                >
                  {cancelling ? "Cancelling..." : "Cancel Order"}
                </button>
              )}
              <button
                type="button"
                onClick={() => router.push("/")}
                className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
              >
                Track on Dashboard →
              </button>
            </div>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Genie Chat + Clickable Recommendations + Text Confirmation */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-950">Genie AI Agent</h2>
                <p className="text-xs font-medium text-slate-600">
                  Select dishes → Confirm in text → Deliver to current location
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  value={currentLocation}
                  onChange={(e) => setCurrentLocation(e.target.value)}
                  placeholder="Current location"
                  className="w-44 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-900"
                />
                <button
                  type="button"
                  onClick={detectBrowserLocation}
                  disabled={locating}
                  className="rounded-xl bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-900 hover:bg-slate-200"
                >
                  {locating ? "..." : "GPS"}
                </button>
                {user && (
                  <button
                    type="button"
                    onClick={handleSaveLocationToProfile}
                    disabled={savingLoc}
                    className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    {savingLoc ? "Saving..." : "Save"}
                  </button>
                )}
              </div>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5">
              {[
                {
                  label: "Non-Veg ≤ ₹300 (No Chicken)",
                  diet: "nonveg",
                  maxPrice: 300,
                  exclude: "chicken",
                  prompt: "300 ke andar non-veg dish do, chicken nahi chahiye",
                },
                {
                  label: "Veg ≤ ₹250",
                  diet: "veg",
                  maxPrice: 250,
                  exclude: "",
                  prompt: "250 ke andar veg dishes dikhao",
                },
                {
                  label: "Jain ≤ ₹400",
                  diet: "jain",
                  maxPrice: 400,
                  exclude: "garlic,onion",
                  prompt: "Jain safe dishes under 400",
                },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-800 hover:border-emerald-500 hover:bg-emerald-50"
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Filters */}
            <div className="grid gap-2 sm:grid-cols-5">
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
              />
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
              >
                <option value="nonveg">Non-Veg</option>
                <option value="veg">Veg</option>
                <option value="jain">Jain</option>
                <option value="all">All</option>
              </select>
              <input
                type="number"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Budget ₹"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
              />
              <input
                value={excludeText}
                onChange={(e) => setExcludeText(e.target.value)}
                placeholder="Exclude (chicken)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
              />
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
              >
                <option value="COD">COD</option>
                <option value="UPI">UPI</option>
                <option value="CARD">CARD</option>
              </select>
            </div>

            {/* Chat Feed */}
            <div className="max-h-60 space-y-2.5 overflow-y-auto rounded-xl bg-slate-50 p-3">
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs font-semibold ${
                    m.role === "user"
                      ? "ml-auto bg-orange-600 text-white"
                      : "border border-slate-200 bg-white text-slate-900"
                  }`}
                >
                  {m.text}
                </div>
              ))}
            </div>

            {/* Prompt Input */}
            <form onSubmit={handleAskRecommendations} className="flex gap-2">
              <input
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="Ask for dishes..."
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-950"
              />
              <button
                type="submit"
                disabled={loadingRecs}
                className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {loadingRecs ? "Searching..." : "Recommend"}
              </button>
            </form>

            {/* Clickable Recommendation Options */}
            {recommendations.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase text-slate-700">
                    Selected: {selectedItems.length} · ₹{selectedTotal}
                  </p>
                  <div className="flex gap-2">
                    {selectedItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMap({});
                          setPendingDraft(null);
                        }}
                        className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCreateTextConfirmation}
                      disabled={selectedItems.length === 0 || preparingDraft}
                      className="rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {preparingDraft ? "Preparing..." : "Review & Ask Text Confirmation"}
                    </button>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {recommendations.map((d) => {
                    const qty = selectedMap[d.dishId] || 0;
                    const active = qty > 0;
                    return (
                      <div
                        key={d.dishId}
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 transition ${
                          active
                            ? "border-emerald-600 bg-emerald-50 text-emerald-950"
                            : "border-slate-200 bg-white text-slate-900"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleDish(d.dishId)}
                          className="flex-1 text-left"
                        >
                          <p className="text-xs font-extrabold">{d.name}</p>
                          <p className="text-[11px] font-medium text-slate-600">
                            {d.restaurantName} · ₹{d.price}
                          </p>
                        </button>
                        {active ? (
                          <div className="ml-2 flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => adjustQty(d.dishId, -1)}
                              className="h-6 w-6 rounded-md bg-white text-xs font-extrabold text-slate-900 ring-1 ring-emerald-300"
                            >
                              -
                            </button>
                            <span className="w-5 text-center text-xs font-extrabold">{qty}</span>
                            <button
                              type="button"
                              onClick={() => adjustQty(d.dishId, 1)}
                              className="h-6 w-6 rounded-md bg-white text-xs font-extrabold text-slate-900 ring-1 ring-emerald-300"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleDish(d.dishId)}
                            className="ml-2 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-900 hover:bg-slate-200"
                          >
                            Select
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Text Confirmation Box (Single Confirmation) */}
            {pendingDraft && (
              <form
                onSubmit={handleTextConfirmAndPlace}
                className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4"
              >
                <p className="text-xs font-extrabold text-amber-950">
                  Confirm in Text · Delivery Address: {pendingDraft.address} · Total: ₹{pendingDraft.total}
                </p>
                <p className="text-xs font-medium text-amber-900">
                  Items: {pendingDraft.items.map((i) => `${i.name} ×${i.qty} (₹${i.price * i.qty})`).join(", ")}
                </p>
                <div className="flex gap-2">
                  <input
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder={`Type "confirm" or ${pendingDraft.confirmationId}`}
                    className="flex-1 rounded-xl border border-amber-400 bg-white px-3 py-2 text-xs font-bold text-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={placing}
                    className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    {placing ? "Placing..." : "Yes, place order"}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Right: External AI Agent Connect (Inline on Same Page) */}
          <form
            onSubmit={handleConnectMcp}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-950">Connect External AI Agent</h2>
              {connected && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                  {tools.length} tools ✓
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">AI Client</label>
                <select
                  value={clientType}
                  onChange={(e) => setClientType(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
                >
                  <option value="gemini">Gemini</option>
                  <option value="chatgpt">ChatGPT</option>
                  <option value="claude">Claude Desktop / Cursor</option>
                  <option value="custom">Custom MCP</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Auth Mode</label>
                <select
                  value={authMode}
                  onChange={(e) => setAuthMode(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
                >
                  <option value="bearer">Bearer JWT</option>
                  <option value="api_key">API Key Header</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">MCP Server URL</label>
              <div className="flex gap-2">
                <input
                  value={mcpUrl}
                  onChange={(e) => setMcpUrl(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => copyText("url", mcpUrl)}
                  className="rounded-xl bg-slate-950 px-3 py-2 text-xs font-bold text-white"
                >
                  {copied === "url" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            {authMode === "api_key" && (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Custom Header</label>
                <input
                  value={headerName}
                  onChange={(e) => setHeaderName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Token / API Key</label>
              <div className="flex gap-2">
                <input
                  type={showToken ? "text" : "password"}
                  value={customToken}
                  onChange={(e) => setCustomToken(e.target.value)}
                  placeholder={sessionToken ? "Using logged-in account JWT" : "Paste JWT or key"}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold text-slate-900"
                >
                  {showToken ? "Hide" : "Show"}
                </button>
                <button
                  type="button"
                  onClick={() => copyText("tok", effectiveToken)}
                  className="rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white"
                >
                  {copied === "tok" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={connecting}
              className="w-full rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {connecting ? "Connecting..." : "Save & Connect External AI"}
            </button>

            {connMsg && <p className="text-xs font-bold text-emerald-800">{connMsg}</p>}

            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Config JSON</span>
                <button
                  type="button"
                  onClick={() => copyText("cfg", clientConfigJson)}
                  className="text-xs font-bold text-emerald-800 hover:underline"
                >
                  {copied === "cfg" ? "Copied ✓" : "Copy JSON"}
                </button>
              </div>
              <pre className="max-h-52 overflow-auto rounded-xl bg-slate-950 p-3 text-xs text-emerald-300">
                {clientConfigJson}
              </pre>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
