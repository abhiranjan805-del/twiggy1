"use client";

import { useEffect, useState } from "react";

const DISH_FALLBACKS = [
  "https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=800&q=80",
  "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80",
];

function getDishImage(dish, index) {
  if (dish?.image && typeof dish.image === "string" && dish.image.trim()) {
    return dish.image;
  }
  const name = (dish?.name || "").toLowerCase();
  if (name.includes("dosa") || name.includes("idli") || name.includes("vada") || name.includes("upma")) {
    return DISH_FALLBACKS[0];
  }
  if (name.includes("biryani") || name.includes("rice")) {
    return DISH_FALLBACKS[2];
  }
  if (name.includes("burger")) {
    return DISH_FALLBACKS[3];
  }
  if (name.includes("pizza")) {
    return DISH_FALLBACKS[4];
  }
  return DISH_FALLBACKS[index % DISH_FALLBACKS.length];
}

export default function RestaurantMenuModal({ restaurant, api, onClose, onAddDish }) {
  const [dishes, setDishes] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!restaurant) return;
    let active = true;
    setLoading(true);

    // Backend menu route supports externalId/id (e.g. R001) with _id fallback
    const id = restaurant.externalId || restaurant.id || restaurant._id;

    fetch(`${api}/api/restaurants/${encodeURIComponent(id)}/menu`)
      .then((r) => r.json())
      .then((d) => {
        if (active) setDishes(d.dishes || d.menu || []);
      })
      .catch(() => {
        if (active) setDishes([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [restaurant, api]);

  if (!restaurant) return null;

  const filtered = dishes.filter((d) =>
    (d.name || "").toLowerCase().includes(query.toLowerCase())
  );

  // Split dishes into columns of at most 5 items each
  const columns = [];
  for (let i = 0; i < filtered.length; i += 5) {
    columns.push(filtered.slice(i, i + 5));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6">
      <div className="relative flex max-h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white text-slate-950 shadow-2xl">
        <div className="border-b border-slate-200 p-5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-900 hover:bg-slate-200"
          >
            ✕
          </button>
          <h2 className="text-xl font-black text-slate-950">{restaurant.name}</h2>
          <p className="text-xs font-semibold text-slate-600">
            ★ {restaurant.rating ?? "4.3"} · {restaurant.etaMinutes ?? 30} min ·{" "}
            {filtered.length} dishes ({columns.length} {columns.length === 1 ? "column" : "columns"} of max 5)
          </p>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search inside this restaurant menu..."
            className="mt-3 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-950 outline-none focus:border-orange-500"
          />
        </div>

        <div className="flex-1 overflow-x-auto overflow-y-auto p-5">
          {loading ? (
            <p className="text-sm font-medium text-slate-600">Loading menu...</p>
          ) : columns.length === 0 ? (
            <p className="text-sm font-medium text-slate-600">No dishes match your search.</p>
          ) : (
            <div className="flex min-w-max items-start gap-4">
              {columns.map((colDishes, colIdx) => (
                <div
                  key={`col-${colIdx}`}
                  className="flex w-[320px] shrink-0 flex-col gap-3 sm:w-[350px]"
                >
                  {colDishes.map((dish, rowIdx) => {
                    const globalIdx = colIdx * 5 + rowIdx;
                    const imgSrc = getDishImage(dish, globalIdx);

                    return (
                      <div
                        key={dish._id || dish.externalId || dish.id || `${colIdx}-${rowIdx}`}
                        className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xs transition hover:border-orange-300"
                      >
                        <img
                          src={imgSrc}
                          alt={dish.name}
                          onError={(e) => {
                            e.currentTarget.src = DISH_FALLBACKS[globalIdx % DISH_FALLBACKS.length];
                          }}
                          className="h-20 w-24 shrink-0 rounded-lg object-cover bg-slate-100"
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                                dish.isVeg === false || dish.diet === "nonveg"
                                  ? "bg-red-600"
                                  : "bg-emerald-600"
                              }`}
                            />
                            <p className="truncate text-sm font-bold text-slate-950">
                              {dish.name}
                            </p>
                          </div>
                          <p className="mt-1 text-sm font-extrabold text-slate-900">
                            ₹{dish.price}
                          </p>
                          <p className="text-[11px] font-medium text-slate-500">
                            {dish.prepTime || 15} min{dish.isJain ? " · Jain" : ""}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => onAddDish(restaurant, dish)}
                          className="shrink-0 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-orange-700 sm:text-sm"
                        >
                          Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
