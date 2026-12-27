"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Navbar from "./components/Navbar";
import LocationDrawer from "./components/LocationDrawer";
import ProfileModal from "./components/ProfileModal";
import OfferCarousel from "./components/OfferCarousel";
import RestaurantGrid from "./components/RestaurantGrid";
import RestaurantMenuModal from "./components/RestaurantMenuModal";
import CartDrawer from "./components/CartDrawer";
import CheckoutModal from "./components/CheckoutModal";
import AuthModal from "./components/AuthModal";
import LiveTrackingBanner from "./components/LiveTrackingBanner";
import OrderStatusOverlay from "./components/OrderStatusOverlay";
import GenieChatWidget from "./components/GenieChatWidget";
import Footer from "./components/Footer";

const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, "");

function getOrderStorageKey(user) {
  const uid = user?._id || user?.id || user?.email;
  return uid ? `twiggy_active_order_${uid}` : "twiggy_active_order";
}

function attachExpiry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const order = raw.order || raw;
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

export default function HomePage() {
  const router = useRouter();

  const [token, setToken] = useState("");
  const [user, setUser] = useState(null);
  const [location, setLocation] = useState({ label: "Patna, IN", city: "Patna" });
  const [restaurants, setRestaurants] = useState([]);
  const [loadingRestaurants, setLoadingRestaurants] = useState(true);

  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [dietFilter, setDietFilter] = useState("all");

  const [locOpen, setLocOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [pendingCheckout, setPendingCheckout] = useState(false);

  const [fallbackRestaurant, setFallbackRestaurant] = useState(null);
  const [cart, setCart] = useState({
    restaurantId: null,
    restaurantName: "",
    items: [],
  });
  const [activeOrder, setActiveOrder] = useState(null);

  const effectiveToken =
    token || (typeof window !== "undefined" ? localStorage.getItem("twiggy_token") || "" : "");

  useEffect(() => {
    try {
      const savedCart = JSON.parse(localStorage.getItem("twiggy_cart_obj") || "null");
      if (savedCart && Array.isArray(savedCart.items)) {
        setCart(savedCart);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("twiggy_cart_obj", JSON.stringify(cart));
    } catch {}
  }, [cart]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthToken = params.get("token");
    const saved = oauthToken || localStorage.getItem("twiggy_token") || "";

    if (!saved) {
      if (!sessionStorage.getItem("twiggy_auth_dismissed")) {
        setAuthOpen(true);
      }
      return;
    }

    localStorage.setItem("twiggy_token", saved);
    setToken(saved);
    if (oauthToken) {
      window.history.replaceState({}, "", window.location.pathname);
      window.alert("Signed in with Google successfully.");
    }

    fetch(`${API}/api/auth/me`, {
      headers: { Authorization: `Bearer ${saved}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) {
          setUser(d.user);
        } else if (!sessionStorage.getItem("twiggy_auth_dismissed")) {
          setAuthOpen(true);
        }
      })
      .catch(() => {});
  }, []);

  // Load account-specific active order until DELIVERED (or expired)
  useEffect(() => {
    if (!user) {
      setActiveOrder(null);
      return;
    }

    const key = getOrderStorageKey(user);
    try {
      const saved =
        JSON.parse(localStorage.getItem(key) || "null") ||
        JSON.parse(localStorage.getItem("twiggy_active_order") || "null");
      const normalized = attachExpiry(saved);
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

    const activeToken = effectiveToken;
    if (!activeToken) return;

    fetch(`${API}/api/orders/active`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const latest = d?.order || (Array.isArray(d?.orders) ? d.orders[0] : null);
        if (!latest) return;
        const statusUpper = String(latest.status || "").toUpperCase();
        if (statusUpper === "DELIVERED") {
          localStorage.removeItem(key);
          localStorage.removeItem("twiggy_active_order");
          setActiveOrder(null);
          return;
        }
        const normalized = attachExpiry(latest);
        if (normalized && normalized.expiresAt > Date.now()) {
          localStorage.setItem(key, JSON.stringify(normalized));
          localStorage.setItem("twiggy_active_order", JSON.stringify(normalized));
          setActiveOrder(normalized);
        }
      })
      .catch(() => {});
  }, [user, effectiveToken]);

  useEffect(() => {
    let active = true;
    setLoadingRestaurants(true);
    const qs = new URLSearchParams({
      city: location.city,
      q: search,
      ...(dietFilter !== "all" ? { diet: dietFilter } : {}),
    });

    fetch(`${API}/api/restaurants?${qs}`)
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setRestaurants(d.restaurants || d.data || []);
      })
      .catch(() => {
        if (active) setRestaurants([]);
      })
      .finally(() => {
        if (active) setLoadingRestaurants(false);
      });

    return () => {
      active = false;
    };
  }, [location.city, search, dietFilter]);

  const cartCount = useMemo(
    () => cart.items.reduce((sum, i) => sum + Number(i.qty || 1), 0),
    [cart.items]
  );

  const cartTotal = useMemo(
    () => cart.items.reduce((sum, i) => sum + Number(i.price || 0) * Number(i.qty || 1), 0),
    [cart.items]
  );

  function addDish(restaurant, dish) {
    const dishId = dish._id || dish.id || dish.name;
    const restId = restaurant._id || restaurant.externalId || restaurant.id || restaurant.name;
    setCart((prev) => {
      const sameRestaurant = !prev.restaurantId || prev.restaurantId === restId;
      const base = sameRestaurant ? prev.items : [];
      const idx = base.findIndex((i) => (i._id || i.id || i.name) === dishId);
      const items =
        idx >= 0
          ? base.map((i, k) => (k === idx ? { ...i, qty: Number(i.qty || 1) + 1 } : i))
          : [...base, { ...dish, _id: dishId, qty: 1 }];
      return {
        restaurantId: restId,
        restaurantName: restaurant.name,
        items,
      };
    });
  }

  function updateQty(dishId, delta) {
    setCart((prev) => {
      const items = prev.items
        .map((i) =>
          (i.key || i._id || i.id || i.name) === dishId
            ? { ...i, qty: Number(i.qty || 1) + delta }
            : i
        )
        .filter((i) => i.qty > 0);
      return {
        restaurantId: items.length ? prev.restaurantId : null,
        restaurantName: items.length ? prev.restaurantName : "",
        items,
      };
    });
  }

  function handlePlaceOrderClick() {
    setCartOpen(false);
    const savedToken = effectiveToken;
    if (!user || !savedToken) {
      setPendingCheckout(true);
      setAuthOpen(true);
      return;
    }
    setCheckoutOpen(true);
  }

  function handleSelectRestaurant(restaurant) {
    if (!restaurant) return;
    const rawId = restaurant.externalId || restaurant.id || restaurant._id;
    const id = rawId ? String(rawId).trim() : "";

    if (!id) {
      setFallbackRestaurant(restaurant);
      return;
    }

    try {
      sessionStorage.setItem("twiggy_selected_restaurant", JSON.stringify(restaurant));
    } catch {}

    router.push(`/restaurant/${encodeURIComponent(id)}?open=menu#dishes`);
  }

  function handleOrderPlaced(order) {
    const normalized = attachExpiry(order);
    if (normalized) {
      const key = getOrderStorageKey(user);
      try {
        localStorage.setItem(key, JSON.stringify(normalized));
        localStorage.setItem("twiggy_active_order", JSON.stringify(normalized));
      } catch {}
      setActiveOrder(normalized);
    }
    setCart({ restaurantId: null, restaurantName: "", items: [] });
    setCheckoutOpen(false);
  }

  return (
    <div id="top" className="flex min-h-screen w-full max-w-none flex-col bg-slate-50 pb-28 text-slate-950">
      <Navbar
        location={location}
        city={location.label}
        user={user}
        cartCount={cartCount}
        searchOpen={searchOpen}
        search={search}
        searchQuery={search}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onSearchChange={setSearch}
        onOpenLocation={() => setLocOpen(true)}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenProfile={() => setProfileOpen(true)}
        onOpenDashboard={() => setProfileOpen(true)}
        onOpenCart={() => setCartOpen(true)}
      />

      <OfferCarousel />

      <main className="w-full max-w-none flex-1 px-4 py-8 sm:px-8 lg:px-12">
        <div className="mb-6 flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-end">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-widest text-[#EA580C]">
              Live Catalogue · MongoDB Atlas
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
              Restaurants in {location.label}
            </h1>
            <p className="mt-1 text-sm font-medium text-slate-600">
              {loadingRestaurants
                ? "Fetching restaurants and menus..."
                : `${restaurants.length} verified kitchens ready for instant delivery or Genie MCP ordering.`}
            </p>
          </div>

          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
            {[
              { id: "all", label: "All Kitchens" },
              { id: "veg", label: "Pure Veg" },
              { id: "nonveg", label: "Non-Veg" },
              { id: "jain", label: "Jain Safe" },
            ].map((tag) => (
              <button
                key={tag.id}
                type="button"
                onClick={() => setDietFilter(tag.id)}
                className={`shrink-0 rounded-xl px-4 py-2 text-xs font-extrabold transition sm:text-sm ${
                  dietFilter === tag.id
                    ? "bg-slate-950 text-white shadow-xs"
                    : "border border-slate-300 bg-white text-slate-800 hover:border-slate-400 hover:bg-slate-100"
                }`}
              >
                {tag.label}
              </button>
            ))}
          </div>
        </div>

        {loadingRestaurants ? (
          <div className="w-full rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm font-bold text-slate-600 shadow-xs">
            Loading restaurants...
          </div>
        ) : restaurants.length === 0 ? (
          <div className="w-full rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-xs">
            <p className="text-lg font-extrabold text-slate-950">
              No restaurants available for {location.city} right now
            </p>
            <p className="mt-1.5 text-sm font-medium text-slate-600">
              Ensure the backend API is running at {API} and restaurants are seeded from the dataset.
            </p>
          </div>
        ) : (
          <RestaurantGrid
            restaurants={restaurants}
            onSelectRestaurant={handleSelectRestaurant}
          />
        )}
      </main>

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

      <OrderStatusOverlay
        order={activeOrder}
        showConfirmBox={false}
        onDismissConfirm={() => {}}
      />

      <Footer />

      <LocationDrawer
        open={locOpen}
        onClose={() => setLocOpen(false)}
        onSelect={(loc) => {
          setLocation(loc);
          setLocOpen(false);
        }}
      />

      <AuthModal
        open={authOpen}
        api={API}
        onClose={() => {
          sessionStorage.setItem("twiggy_auth_dismissed", "1");
          setAuthOpen(false);
          setPendingCheckout(false);
        }}
        onSuccess={({ token: t, user: u }) => {
          sessionStorage.removeItem("twiggy_auth_dismissed");
          if (t) {
            localStorage.setItem("twiggy_token", t);
            setToken(t);
          }
          if (u) setUser(u);
          setAuthOpen(false);
          if (pendingCheckout) {
            setPendingCheckout(false);
            setCheckoutOpen(true);
          }
        }}
      />

      <ProfileModal
        open={profileOpen}
        api={API}
        token={effectiveToken}
        user={user}
        onClose={() => setProfileOpen(false)}
        onUserUpdate={setUser}
        onLogout={() => {
          localStorage.removeItem("twiggy_token");
          setToken("");
          setUser(null);
          setActiveOrder(null);
          setProfileOpen(false);
        }}
      />

      <RestaurantMenuModal
        restaurant={fallbackRestaurant}
        api={API}
        onClose={() => setFallbackRestaurant(null)}
        onAddDish={addDish}
      />

      <CartDrawer
        open={cartOpen}
        cart={cart}
        total={cartTotal}
        user={user}
        onClose={() => setCartOpen(false)}
        onUpdateQty={updateQty}
        onPlaceOrder={handlePlaceOrderClick}
        onRequireLogin={() => {
          setPendingCheckout(true);
          setAuthOpen(true);
        }}
      />

      <CheckoutModal
        open={checkoutOpen && Boolean(user)}
        api={API}
        token={effectiveToken}
        user={user}
        cart={cart}
        total={cartTotal}
        defaultAddress={location.label}
        onClose={() => setCheckoutOpen(false)}
        onOrderPlaced={handleOrderPlaced}
        onConfirmCOD={handleOrderPlaced}
      />

      <GenieChatWidget
        api={API}
        token={effectiveToken}
        onOrderPlaced={handleOrderPlaced}
      />
    </div>
  );
}
