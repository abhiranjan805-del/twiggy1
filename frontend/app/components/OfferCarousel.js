"use client";

import { useEffect, useState } from "react";

const SLIDES = [
  {
    src: "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1800&q=85",
    badge: "FLAT 50% OFF · GENIE50",
    title: "Wood-Fired Pizzas & Bowls",
    subtitle: "Hot crusts & chef specials crafted fresh for your table.",
  },
  {
    src: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=1800&q=85",
    badge: "CHEF'S SPECIAL",
    title: "Smoky Hyderabadi Biryani Feasts",
    subtitle: "Zero-peanut, Jain-safe & spice-checked automatically.",
  },
  {
    src: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1800&q=85",
    badge: "COMBO DEAL",
    title: "Smash Burgers & Crispy Fries",
    subtitle: "Juicy double patties paired with loaded dips.",
  },
  {
    src: "https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=1800&q=85",
    badge: "UNDER ₹299 · FAST",
    title: "Paneer Tikka Masala & Butter Naan",
    subtitle: "Filter by diet, allergens, and budget in one tap or via Genie.",
  },
  {
    src: "https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=1800&q=85",
    badge: "SOUTH INDIAN",
    title: "Crispy Dosas & Filter Kaapi",
    subtitle: "Authentic chutneys & sambar all day.",
  },
  {
    src: "https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=1800&q=85",
    badge: "DESSERTS",
    title: "Craft Shakes & Sweet Treats",
    subtitle: "Chilled endings delivered in minutes.",
  },
];

export default function OfferCarousel() {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setIdx((prev) => (prev + 1) % SLIDES.length);
    }, 4200);
    return () => clearInterval(timer);
  }, []);

  const current = SLIDES[idx];

  return (
    <section
      id="offers"
      aria-label="Featured dishes and offers"
      className="relative h-[70vh] min-h-[480px] max-h-[780px] w-full overflow-hidden bg-slate-950"
    >
      {SLIDES.map((slide, i) => (
        <img
          key={slide.title}
          src={slide.src}
          alt={slide.title}
          className={`twiggy-hero-anim absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
            i === idx ? "opacity-85" : "opacity-0"
          }`}
        />
      ))}

      <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/45 to-transparent" />

      <div className="relative z-10 mx-auto flex h-full w-full max-w-[1440px] flex-col justify-between px-4 py-8 sm:px-6 lg:px-8">
        <span className="w-fit rounded-full bg-orange-600 px-4 py-1.5 text-xs font-extrabold tracking-wide text-white shadow-sm">
          {current.badge}
        </span>

        <div className="flex items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl">
              {current.title}
            </h1>
            <p className="mt-3 text-base font-medium text-slate-200 sm:text-lg">
              {current.subtitle}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {SLIDES.map((s, i) => (
              <button
                key={s.title}
                type="button"
                aria-label={s.title}
                onClick={() => setIdx(i)}
                className={`h-2.5 rounded-full transition-all ${
                  i === idx ? "w-8 bg-orange-500" : "w-2.5 bg-white/60 hover:bg-white"
                }`}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
