"use client";

import { useRouter } from "next/navigation";

const SPECIALITY_RULES = [
  {
    keywords: ["biryani", "hyderabadi", "mughlai", "kebab", "awadhi"],
    image:
      "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=1200&q=85",
    badge: "Royal Dum Biryani",
  },
  {
    keywords: ["pizza", "italian", "pasta", "wood"],
    image:
      "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1200&q=85",
    badge: "Wood-Fired Pizza",
  },
  {
    keywords: ["burger", "american", "fries", "grill"],
    image:
      "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1200&q=85",
    badge: "Loaded Smash Burger",
  },
  {
    keywords: ["paneer", "north indian", "tandoor", "naan", "curry", "thali"],
    image:
      "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=1200&q=85",
    badge: "Paneer Tikka Masala",
  },
  {
    keywords: ["chinese", "momos", "noodles", "asian", "thai", "sushi"],
    image:
      "https://images.unsplash.com/photo-1585032226651-759b368d7246?auto=format&fit=crop&w=1200&q=85",
    badge: "Wok Hakka & Momos",
  },
  {
    keywords: ["dessert", "sweet", "bakery", "cake", "ice cream", "shake"],
    image:
      "https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=1200&q=85",
    badge: "Signature Desserts",
  },
];

const DISTINCT_DISH_GALLERY = [
  {
    image:
      "https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=1200&q=85",
    badge: "Crispy Masala Dosa",
  },
  {
    image:
      "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=1200&q=85",
    badge: "Royal Dum Biryani",
  },
  {
    image:
      "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1200&q=85",
    badge: "Wood-Fired Pizza",
  },
  {
    image:
      "https://images.unsplash.com/photo-1585032226651-759b368d7246?auto=format&fit=crop&w=1200&q=85",
    badge: "Wok Hakka & Momos",
  },
  {
    image:
      "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1200&q=85",
    badge: "Smash Burger Combo",
  },
  {
    image:
      "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=1200&q=85",
    badge: "Paneer Tikka Platter",
  },
  {
    image:
      "https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&w=1200&q=85",
    badge: "Butter Masala Bowl",
  },
  {
    image:
      "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=85",
    badge: "Healthy Protein Bowl",
  },
  {
    image:
      "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=1200&q=85",
    badge: "Tandoori Starters",
  },
];

function getSpecialityVisual(restaurant, index, usedImages) {
  if (restaurant.specialityImage) {
    return {
      image: restaurant.specialityImage,
      badge: restaurant.speciality || "Chef's Speciality",
    };
  }

  const cuisineText = Array.isArray(restaurant.cuisines)
    ? restaurant.cuisines.join(" ")
    : restaurant.cuisine || "";
  const haystack = `${restaurant.name || ""} ${cuisineText} ${
    restaurant.speciality || ""
  }`.toLowerCase();

  const matched = SPECIALITY_RULES.find((rule) =>
    rule.keywords.some((kw) => haystack.includes(kw))
  );

  const rotated = DISTINCT_DISH_GALLERY[index % DISTINCT_DISH_GALLERY.length];

  if (matched && !usedImages.has(matched.image)) {
    usedImages.add(matched.image);
    return {
      image: matched.image,
      badge: restaurant.speciality || matched.badge,
    };
  }

  const fallback =
    DISTINCT_DISH_GALLERY.find((item) => !usedImages.has(item.image)) || rotated;
  usedImages.add(fallback.image);

  return {
    image: fallback.image,
    badge: restaurant.speciality || fallback.badge,
  };
}

export default function RestaurantGrid({ restaurants = [], onSelectRestaurant }) {
  const router = useRouter();

  function handleOpenMenu(restaurant) {
    const id = restaurant.externalId || restaurant.id || restaurant._id;
    if (onSelectRestaurant) {
      onSelectRestaurant(restaurant);
      return;
    }
    if (id) {
      router.push(`/restaurant/${encodeURIComponent(String(id).trim())}?open=menu#dishes`);
    }
  }

  let rowUsedImages = new Set();

  return (
    <section id="restaurants" className="w-full max-w-none py-4">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-block rounded-full bg-orange-100 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-orange-700">
            Curated Kitchens
          </span>
          <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-950 sm:text-4xl">
            Popular Restaurants Near You
          </h2>
        </div>

        <span className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-bold text-slate-700 shadow-sm sm:text-sm">
          {restaurants.length} kitchens available
        </span>
      </div>

      {restaurants.length === 0 ? (
        <div className="w-full rounded-3xl border border-slate-200 bg-white p-12 text-center shadow-[0_14px_34px_-12px_rgba(15,23,42,0.14)]">
          <p className="text-xl font-black text-slate-950">
            No restaurants found for this filter.
          </p>
          <p className="mt-1.5 text-sm font-medium text-slate-600">
            Try clearing search or changing your city.
          </p>
        </div>
      ) : (
        <div className="grid w-full grid-cols-1 gap-7 sm:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((restaurant, idx) => {
            if (idx % 3 === 0) {
              rowUsedImages = new Set();
            }

            const id =
              restaurant.externalId || restaurant.id || restaurant._id || idx;
            const cuisines = Array.isArray(restaurant.cuisines)
              ? restaurant.cuisines.join(" · ")
              : restaurant.cuisine || "Multi-cuisine";
            const isOpen =
              restaurant.isOpen !== false && restaurant.is_open !== false;
            const { image, badge } = getSpecialityVisual(
              restaurant,
              idx,
              rowUsedImages
            );

            return (
              <article
                key={id}
                onClick={() => handleOpenMenu(restaurant)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleOpenMenu(restaurant);
                  }
                }}
                className="group flex cursor-pointer flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_14px_34px_-10px_rgba(15,23,42,0.16)] transition-all duration-300 hover:-translate-y-1.5 hover:border-orange-300 hover:shadow-[0_24px_48px_-12px_rgba(15,23,42,0.26)]"
              >
                <div className="relative h-64 w-full overflow-hidden bg-slate-100">
                  <img
                    src={image}
                    alt={`${restaurant.name} - ${badge}`}
                    onError={(e) => {
                      e.currentTarget.src =
                        DISTINCT_DISH_GALLERY[idx % DISTINCT_DISH_GALLERY.length].image;
                    }}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />

                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />

                  <span
                    className={`absolute left-4 top-4 rounded-full px-3 py-1 text-[11px] font-extrabold tracking-wide shadow-md ${
                      isOpen
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-900/90 text-slate-200"
                    }`}
                  >
                    {isOpen ? "OPEN NOW" : "CLOSED"}
                  </span>

                  <span className="absolute right-4 top-4 rounded-full bg-slate-950/80 px-3 py-1 text-[11px] font-bold text-orange-300 backdrop-blur-sm">
                    {badge}
                  </span>

                  <span className="absolute bottom-3.5 left-4 rounded-xl bg-white/95 px-3 py-1 text-xs font-extrabold text-slate-950 shadow-sm">
                    {restaurant.etaMinutes ?? 28} mins
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-6">
                  <div>
                    <h3 className="line-clamp-1 font-serif text-2xl font-black tracking-tight text-slate-950 transition-colors group-hover:text-orange-600 sm:text-[28px] sm:leading-tight">
                      {restaurant.name}
                    </h3>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                        ★ {restaurant.rating ?? "4.3"}
                      </span>
                      <span className="text-slate-300">•</span>
                      <span className="truncate text-xs font-semibold text-slate-600">
                        {restaurant.city || "Patna, IN"}
                        {restaurant.distanceKm ? ` (${restaurant.distanceKm} km)` : ""}
                      </span>
                    </div>

                    <p className="mt-3 line-clamp-1 text-sm font-semibold text-slate-700">
                      {cuisines}
                    </p>
                  </div>

                  <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <span className="text-xs font-bold text-slate-500">
                      ₹{restaurant.costForTwo ?? 350} for two
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenMenu(restaurant);
                      }}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold tracking-wide text-white shadow-md shadow-emerald-600/25 transition hover:bg-emerald-700 sm:text-sm"
                    >
                      <span>Open Menu</span>
                      <span className="transition-transform group-hover:translate-x-0.5">
                        →
                      </span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
