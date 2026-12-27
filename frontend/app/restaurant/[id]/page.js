"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Navbar from "../../components/Navbar";
import CartDrawer from "../../components/CartDrawer";
import CheckoutModal from "../../components/CheckoutModal";
import AuthModal from "../../components/AuthModal";
import OrderStatusOverlay from "../../components/OrderStatusOverlay";
import LiveTrackingBanner from "../../components/LiveTrackingBanner";
import { getDishImage } from "../../lib/dishImages";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

function getOrderStorageKey(user) {
  const uid = user?._id || user?.id || user?.email;
  return uid ? `twiggy_active_order_${uid}` : "twiggy_active_order";
}

function attachExpiry(order) {
  if (!order || typeof order !== "object") return null;
  const payload = order.order || order;
  const id = payload._id || payload.id || payload.orderId;
  if (!id) return null;

  const etaMinutes = Number(payload.etaMinutes ?? payload.prepTime ?? 28);
  const placedAt = Number(payload.placedAt || Date.now());
  const expiresAt = Number(
    payload.expiresAt || placedAt + Math.max(1, etaMinutes) * 60 * 1000
  );

  return {
    ...payload,
    etaMinutes,
    placedAt,
    expiresAt,
    status: payload.status || "CONFIRMED",
  };
}

export default function RestaurantPage() {
  const params = useParams();
  const id = params?.id ? String(params.id) : "";
  const router = useRouter();

  const dishesSectionRef = useRef(null);
  const searchInputRef = useRef(null);

  const [restaurant, setRestaurant] = useState(null);
  const [dishes, setDishes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(true);

  const [token, setToken] = useState("");
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [pendingCOD, setPendingCOD] = useState(false);

  const [cart, setCart] = useState(() => {
    if (typeof window === "undefined") {
      return { restaurantId: null, restaurantName: "", items: [] };
    }
    try {
      const obj = JSON.parse(localStorage.getItem("twiggy_cart_obj") || "null");
      if (obj && Array.isArray(obj.items)) return obj;
      const legacy = JSON.parse(localStorage.getItem("twiggy_cart") || "[]");
      if (Array.isArray(legacy) && legacy.length) {
        return {
          restaurantId: legacy[0]?.restaurantId || null,
          restaurantName: legacy[0]?.restaurantName || "",
          items: legacy,
        };
      }
    } catch {}
    return { restaurantId: null, restaurantName: "", items: [] };
  });

  const [activeOrder, setActiveOrder] = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem("twiggy_cart_obj", JSON.stringify(cart));
      localStorage.setItem("twiggy_cart", JSON.stringify(cart.items || []));
    } catch {}
  }, [cart]);

  useEffect(() => {
    const savedToken =
      typeof window !== "undefined" ? localStorage.getItem("twiggy_token") || "" : "";
    if (!savedToken) return;
    setToken(savedToken);

    fetch(`${API}/api/auth/me`, {
      headers: { Authorization: `Bearer ${savedToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) setUser(d.user);
      })
      .catch(() => {});
  }, []);

  // Load account-specific active order until DELIVERED (or expired)
  useEffect(() => {
    const key = getOrderStorageKey(user);
    try {
      const savedOrder =
        JSON.parse(localStorage.getItem(key) || "null") ||
        JSON.parse(localStorage.getItem("twiggy_active_order") || "null");
      const normalized = attachExpiry(savedOrder);
      if (
        normalized &&
        String(normalized.status || "").toUpperCase() !== "DELIVERED" &&
        normalized.expiresAt > Date.now()
      ) {
        setActiveOrder(normalized);
        localStorage.setItem(key, JSON.stringify(normalized));
        localStorage.setItem("twiggy_active_order", JSON.stringify(normalized));
      } else {
        setActiveOrder(null);
      }
    } catch {}
  }, [user]);

  useEffect(() => {
    if (!id) return;
    setLoading(true);

    try {
      const cached = JSON.parse(
        sessionStorage.getItem("twiggy_selected_restaurant") || "null"
      );
      if (
        cached &&
        String(cached.externalId || cached.id || cached._id) === id
      ) {
        setRestaurant(cached);
      }
    } catch {}

    fetch(`${API}/api/restaurants/${encodeURIComponent(id)}/menu`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.restaurant) setRestaurant(d.restaurant);
        else setRestaurant((prev) => prev || { id, name: "Restaurant" });
        setDishes(d?.dishes || d?.menu || []);
      })
      .catch(() => setDishes([]))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (window.location.hash === "#dishes" || sp.get("open") === "menu") {
      setMenuOpen(true);
      const t = setTimeout(() => {
        dishesSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 150);
      return () => clearTimeout(t);
    }
  }, [id]);

  function openDishesSection() {
    setMenuOpen(true);
    dishesSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
    setTimeout(() => searchInputRef.current?.focus(), 250);
  }

  function getQty(dish) {
    const key = dish.key || dish._id || dish.externalId || dish.id || dish.name;
    return (
      cart.items.find((i) => (i.key || i._id || i.id || i.name) === key)?.qty || 0
    );
  }

  function changeQty(dish, delta) {
    const key = dish.key || dish._id || dish.externalId || dish.id || dish.name;
    const rId =
      dish.restaurantId ||
      restaurant?.externalId ||
      restaurant?.id ||
      restaurant?._id ||
      id;
    const rName = dish.restaurantName || restaurant?.name || "Restaurant";

    setCart((prev) => {
      const sameRestaurant = !prev.restaurantId || prev.restaurantId === rId;
      const base = sameRestaurant ? prev.items : [];
      const idx = base.findIndex(
        (x) => (x.key || x._id || x.id || x.name) === key
      );

      let nextItems;
      if (idx === -1) {
        if (delta <= 0) return prev;
        nextItems = [
          ...base,
          {
            key,
            dishId: key,
            name: dish.name,
            price: Number(dish.price || 0),
            image: dish.image || getDishImage(dish, 0),
            restaurantId: rId,
            restaurantName: rName,
            qty: delta,
          },
        ];
      } else {
        const nextQty = Number(base[idx].qty || 1) + delta;
        if (nextQty <= 0) {
          nextItems = base.filter((_, k) => k !== idx);
        } else {
          nextItems = base.map((item, k) =>
            k === idx ? { ...item, qty: nextQty } : item
          );
        }
      }

      return {
        restaurantId: nextItems.length ? rId : null,
        restaurantName: nextItems.length ? rName : "",
        items: nextItems,
      };
    });
  }

  const cartCount = useMemo(
    () => cart.items.reduce((s, x) => s + Number(x.qty || 1), 0),
    [cart.items]
  );
  const cartTotal = useMemo(
    () =>
      cart.items.reduce(
        (s, x) => s + Number(x.qty || 1) * Number(x.price || 0),
        0
      ),
    [cart.items]
  );

  const filtered = dishes.filter((d) =>
    (d.name || "").toLowerCase().includes(query.toLowerCase())
  );

  function handlePlaceOrderClick() {
    setCartOpen(false);
    const savedToken =
      token ||
      (typeof window !== "undefined" ? localStorage.getItem("twiggy_token") || "" : "");
    if (!user && !savedToken) {
      setPendingCOD(true);
      setAuthOpen(true);
      return;
    }
    setCheckoutOpen(true);
  }

  function handleOrderCreated(orderData) {
    const normalized = attachExpiry(orderData);
    setCheckoutOpen(false);
    setCart({ restaurantId: null, restaurantName: "", items: [] });
    if (normalized) {
      const key = getOrderStorageKey(user);
      try {
        localStorage.setItem(key, JSON.stringify(normalized));
        localStorage.setItem("twiggy_active_order", JSON.stringify(normalized));
      } catch {}
      setActiveOrder(normalized);
      setShowConfirm(true);
    }
  }

  return (
    <div id="top" className="min-h-screen w-full max-w-none bg-slate-50 pb-28 text-slate-950">
      <Navbar
        user={user}
        city={restaurant?.city || "Patna, IN"}
        searchQuery={query}
        onSearchChange={setQuery}
        cartCount={cartCount}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenDashboard={() => router.push("/")}
        onOpenCart={() => setCartOpen(true)}
      />

      <main className="w-full max-w-none px-4 py-8 sm:px-8 lg:px-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => router.push("/")}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-950 shadow-sm transition hover:bg-slate-100"
          >
            ← Back to Restaurants
          </button>

          <button
            type="button"
            onClick={openDishesSection}
            className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-700"
          >
            Open Menu ({dishes.length} Dishes)
          </button>
        </div>

        {/* Standard Restaurant Header + Green Rating */}
        <div className="mb-8 flex flex-col justify-between gap-5 rounded-3xl border border-slate-200/90 bg-white p-6 shadow-[0_12px_30px_-12px_rgba(15,23,42,0.14)] md:flex-row md:items-center lg:p-7">
          <div>
            <span className="inline-block rounded-full bg-orange-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-orange-700">
              Restaurant Menu
            </span>

            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              <h1 className="font-sans text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
                {restaurant?.name || "Loading..."}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-sm font-extrabold text-white shadow-xs">
                ★ {restaurant?.rating ?? "4.4"}
              </span>
            </div>

            <p className="mt-2 text-sm font-semibold text-slate-600">
              {restaurant?.etaMinutes ?? 28} min · {restaurant?.city || "Patna, IN"} ·{" "}
              {filtered.length} dishes
            </p>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-900 shadow-xs transition hover:bg-slate-100"
          >
            {menuOpen ? "Hide Dishes" : "Show Dishes"}
          </button>
        </div>

        {/* Dishes Section: 4 cards per row on desktop */}
        <section id="dishes" ref={dishesSectionRef} className="w-full scroll-mt-24">
          <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <h2 className="font-sans text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Dishes
            </h2>
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes in this restaurant..."
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-xs outline-none focus:border-emerald-600 sm:w-96"
            />
          </div>

          {!menuOpen ? null : loading ? (
            <p className="rounded-2xl border border-slate-200 bg-white p-8 text-sm font-bold text-slate-600 shadow-sm">
              Loading menu...
            </p>
          ) : filtered.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white p-8 text-sm font-bold text-slate-600 shadow-sm">
              No dishes match your search.
            </p>
          ) : (
            <div className="grid w-full grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {filtered.map((dish, idx) => {
                const qty = getQty(dish);
                const isVeg =
                  dish.isVeg !== false &&
                  String(dish.type || dish.diet || "").toLowerCase() !== "nonveg";

                return (
                  <div
                    key={dish._id || dish.externalId || dish.id || idx}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_12px_28px_-10px_rgba(15,23,42,0.14)] transition-all duration-200 hover:-translate-y-1 hover:border-emerald-300 hover:shadow-[0_20px_38px_-12px_rgba(15,23,42,0.22)]"
                  >
                    <div className="relative h-48 w-full overflow-hidden bg-slate-100">
                      <img
                        src={getDishImage(dish, idx)}
                        alt={dish.name}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <span
                        className={`absolute left-3 top-3 inline-flex h-5 w-5 items-center justify-center rounded-sm border bg-white ${
                          isVeg ? "border-emerald-600" : "border-rose-600"
                        }`}
                        title={isVeg ? "Veg" : "Non-Veg"}
                      >
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            isVeg ? "bg-emerald-600" : "bg-rose-600"
                          }`}
                        />
                      </span>
                      <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-slate-950/80 px-2.5 py-0.5 text-[11px] font-bold text-white backdrop-blur-xs">
                        {dish.prepTime || 15} min
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <h3 className="line-clamp-1 font-sans text-base font-extrabold text-slate-900">
                          {dish.name}
                        </h3>
                        <p className="mt-1 text-lg font-black text-slate-950">
                          ₹{dish.price}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <span className="text-xs font-semibold text-slate-500">
                          {qty > 0 ? `${qty} in cart` : "Ready to order"}
                        </span>

                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => changeQty(dish, 1)}
                            className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-700"
                          >
                            Add
                          </button>
                        ) : (
                          <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-sm font-extrabold text-white shadow-sm">
                            <button
                              type="button"
                              onClick={() => changeQty(dish, -1)}
                              className="px-1.5 hover:opacity-80"
                            >
                              −
                            </button>
                            <span>{qty}</span>
                            <button
                              type="button"
                              onClick={() => changeQty(dish, 1)}
                              className="px-1.5 hover:opacity-80"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {cartCount > 0 && (
        <div className="fixed bottom-4 left-1/2 z-30 flex w-[94%] max-w-4xl -translate-x-1/2 items-center justify-between rounded-2xl bg-slate-950 px-6 py-3.5 text-white shadow-2xl">
          <span className="text-sm font-extrabold">
            {cartCount} items · ₹{cartTotal}
          </span>
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700"
          >
            View Cart →
          </button>
        </div>
      )}

      <CartDrawer
        open={cartOpen}
        cart={cart}
        total={cartTotal}
        user={user}
        onClose={() => setCartOpen(false)}
        onUpdateQty={(itemId, delta) => {
          const existing = cart.items.find(
            (i) => (i.key || i._id || i.id || i.name) === itemId
          );
          if (existing) changeQty(existing, delta);
        }}
        onPlaceOrder={handlePlaceOrderClick}
        onRequireLogin={() => {
          setPendingCOD(true);
          setAuthOpen(true);
        }}
      />

      <CheckoutModal
        open={checkoutOpen}
        api={API}
        token={token}
        user={user}
        cart={cart}
        total={cartTotal}
        defaultAddress={restaurant?.city || "Patna, IN"}
        onClose={() => setCheckoutOpen(false)}
        onOrderPlaced={handleOrderCreated}
        onConfirmCOD={handleOrderCreated}
      />

      <AuthModal
        open={authOpen}
        api={API}
        onClose={() => {
          setPendingCOD(false);
          setAuthOpen(false);
        }}
        onSuccess={(data) => {
          if (data?.token) {
            localStorage.setItem("twiggy_token", data.token);
            setToken(data.token);
          }
          if (data?.user) setUser(data.user);
          setAuthOpen(false);
          if (pendingCOD) {
            setPendingCOD(false);
            setCheckoutOpen(true);
          }
        }}
      />

      <OrderStatusOverlay
        order={activeOrder}
        showConfirmBox={showConfirm}
        onDismissConfirm={() => setShowConfirm(false)}
      />

      <LiveTrackingBanner
        key={user?._id || user?.id || user?.email || "guest"}
        api={API}
        order={activeOrder}
        onUpdate={(updated) => {
          const normalized = attachExpiry(updated);
          if (!normalized) return;
          const key = getOrderStorageKey(user);
          try {
            localStorage.setItem(key, JSON.stringify(normalized));
            localStorage.setItem("twiggy_active_order", JSON.stringify(normalized));
          } catch {}
          setActiveOrder(normalized);
        }}
        onDismiss={() => {
          const key = getOrderStorageKey(user);
          try {
            localStorage.removeItem(key);
            localStorage.removeItem("twiggy_active_order");
          } catch {}
          setActiveOrder(null);
        }}
      />
    </div>
  );
}
