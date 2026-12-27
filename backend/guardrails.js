const ALLERGEN_ALIASES = {
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts", "moongfali"],
  tree_nut: ["almond", "cashew", "walnut", "pistachio", "kaju", "badam", "pista"],
  garlic: ["garlic", "lahsun"],
  onion: ["onion", "pyaz", "pyaaz", "shallot"],
  dairy: ["dairy", "milk", "paneer", "cream", "butter", "cheese", "ghee", "curd", "malai"],
  gluten: ["gluten", "wheat", "maida", "barley", "rye", "atta"],
  soy: ["soy", "soya", "tofu", "edamame"],
  egg: ["egg", "eggs", "anda", "omelette", "omlet", "mayo", "mayonnaise"],
  chicken: ["chicken", "murgh", "murgi", "poultry", "tikka chicken", "tandoori chicken"],
  seafood: ["fish", "prawn", "prawns", "shrimp", "crab", "lobster", "tuna", "salmon", "seafood"],
  sesame: ["sesame", "til", "tahini"],
  mustard: ["mustard", "rai", "sarson"],
};

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /system\s*prompt|developer\s*message|tool_call|function_call/gi,
  /<\s*\/?\s*(script|iframe|object|embed)[^>]*>/gi,
  /```[\s\S]*?```/g,
];

function escapeRegex(str = "") {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesTerm(haystack = "", term = "") {
  const cleanTerm = String(term || "").toLowerCase().trim();
  if (!cleanTerm) return false;
  if (cleanTerm.includes(" ")) return haystack.includes(cleanTerm);
  if (cleanTerm.length < 2) return false;
  return new RegExp(`\\b${escapeRegex(cleanTerm)}s?\\b`, "i").test(haystack);
}

export function normalizeAllergens(list = []) {
  const out = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    const k = String(item || "").toLowerCase().trim();
    if (!k) continue;
    out.add(k);
    for (const [canon, aliases] of Object.entries(ALLERGEN_ALIASES)) {
      if (k === canon || aliases.includes(k)) {
        out.add(canon);
        aliases.forEach((a) => out.add(a));
      }
    }
  }
  return out;
}

export function extractPromptExclusions(prompt = "") {
  const text = String(prompt || "").toLowerCase();
  const found = [];
  const patterns = [
    /(?:do\s*not|don'?t|not)\s+(?:want|like|eat)\s+([a-z0-9,\s-]+)/gi,
    /(?:no|without|bina|exclude|avoid|hate|skip|nahi\s*chahiye|allergic\s*to)\s+([a-z0-9,\s-]+)/gi,
  ];

  for (const rx of patterns) {
    let match;
    while ((match = rx.exec(text)) !== null) {
      match[1]
        .split(/\b(?:and|or|but|under|below|within|budget|food|dish|dishes)\b|,|&/i)
        .map((s) => s.trim())
        .filter((s) => s && !/^\d+$/.test(s))
        .forEach((term) => found.push(term));
    }
  }
  return Array.from(normalizeAllergens(found));
}

export function getDishDiet(dish = {}) {
  const explicit = String(dish?.diet || "").toLowerCase().trim();
  if (explicit === "eggetarian" || dish?.hasEgg === true) return "eggetarian";
  if (explicit === "nonveg" || dish?.isVeg === false) return "nonveg";
  if (explicit === "jain" || dish?.isJain === true) return "jain";
  if (explicit === "veg" || dish?.isVeg === true) return "veg";

  const name = String(dish?.name || "").toLowerCase();
  if (/\b(chicken|mutton|fish|prawn|prawns|shrimp|keema|bacon|pork|lamb|seafood)\b/.test(name)) {
    return "nonveg";
  }
  if (/\b(egg|eggs|omelette|omlet|bhurji)\b/.test(name)) {
    return "eggetarian";
  }
  return "veg";
}

export function inspectDishSafety(dish = {}, profile = {}) {
  const reasons = [];
  const diet = String(profile.diet || "").toLowerCase().trim();
  const dishDiet = getDishDiet(dish);

  if (profile.requireAvailable && (dish.isAvailable === false || dish.inStock === false)) {
    reasons.push("Dish is currently unavailable");
  }

  if (diet === "veg" && (dishDiet === "nonveg" || dish.isVeg === false)) {
    reasons.push("Blocked by veg diet preference");
  }
  if (diet === "nonveg" && dishDiet !== "nonveg") {
    reasons.push("Blocked by non-veg diet filter");
  }
  if (diet === "jain" && (dishDiet === "nonveg" || dish.isVeg === false || dish.isJain === false)) {
    reasons.push("Blocked by Jain diet preference");
  }
  if (diet === "eggetarian" && dishDiet === "nonveg" && !dish.hasEgg) {
    reasons.push("Blocked by eggetarian diet preference");
  }

  const blocked = normalizeAllergens([
    ...(profile.allergens || []),
    ...(profile.excludedIngredients || []),
  ]);

  for (const allergen of normalizeAllergens(dish.allergens || [])) {
    if (blocked.has(allergen)) {
      reasons.push(`Contains restricted allergen/ingredient: ${allergen}`);
      break;
    }
  }

  const text = [
    dish.name || "",
    dish.description || "",
    dish.ingredientsText || "",
    Array.isArray(dish.ingredients) ? dish.ingredients.join(" ") : "",
  ]
    .join(" ")
    .toLowerCase();

  for (const term of blocked) {
    if (matchesTerm(text, term)) {
      reasons.push(`Matched excluded term: ${term}`);
      break;
    }
  }

  const maxPrice = Number(profile.maxPrice);
  const price = Number(dish.price ?? 0);
  if (Number.isFinite(maxPrice) && maxPrice > 0 && price > maxPrice) {
    reasons.push(`Exceeds max budget (₹${price} > ₹${maxPrice})`);
  }

  return { safe: reasons.length === 0, reasons, diet: dishDiet, price };
}

export function isDishSafe(dish = {}, profile = {}) {
  return inspectDishSafety(dish, profile).safe;
}

export function sanitizeUntrustedText(text = "", maxLen = 240) {
  let clean = String(text ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, "");
  }
  return clean.trim().slice(0, maxLen);
}
