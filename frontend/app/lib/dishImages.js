const DISH_IMAGE_MAP = [
  { match: ["dosa"], url: "https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=900&q=85" },
  { match: ["idli"], url: "https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&w=900&q=85" },
  { match: ["vada", "medu"], url: "https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=900&q=85" },
  { match: ["upma"], url: "https://images.unsplash.com/photo-1606491956689-2ea866880c84?auto=format&fit=crop&w=900&q=85" },
  { match: ["biryani", "rice"], url: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=85" },
  { match: ["chicken", "chettinad"], url: "https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&w=900&q=85" },
  { match: ["paneer", "tikka"], url: "https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=900&q=85" },
  { match: ["pizza"], url: "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=900&q=85" },
  { match: ["burger"], url: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=85" },
];

const FALLBACKS = [
  "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=900&q=85",
  "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85",
  "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85",
];

export function getDishImage(dish, index = 0) {
  if (dish?.image && typeof dish.image === "string" && dish.image.trim()) {
    return dish.image;
  }
  const name = (dish?.name || "").toLowerCase();
  for (const item of DISH_IMAGE_MAP) {
    if (item.match.some((k) => name.includes(k))) return item.url;
  }
  return FALLBACKS[index % FALLBACKS.length];
}
