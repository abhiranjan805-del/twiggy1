import crypto from "crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import {
  extractPromptExclusions,
  getDishDiet,
  inspectDishSafety,
  isDishSafe,
  normalizeAllergens,
  sanitizeUntrustedText,
} from "./guardrails.js";

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const GUEST_EMAIL = "agent-guest@twiggy.local";

const TOOL_DEFINITIONS = [
  {
    name: "search_restaurants",
    description: "Search open/closed restaurants by city, cuisine, rating, or max ETA.",
    inputSchema: {
      type: "object",
      properties: {
        city: { type: "string" },
        cuisine: { type: "string" },
        minRating: { type: "number" },
        maxEtaMinutes: { type: "number" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "recommend_dishes",
    description:
      "Recommend dishes across restaurants matching prompt/diet (veg, nonveg, jain, eggetarian), maxPrice, allergens, and excluded ingredients.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string" },
        city: { type: "string" },
        diet: { type: "string", enum: ["all", "veg", "nonveg", "jain", "eggetarian"] },
        maxPrice: { type: "number" },
        allergens: { type: "array", items: { type: "string" } },
        exclude: { type: "array", items: { type: "string" } },
        query: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "select_dishes",
    description:
      "Select one or more dishes with quantities after diet/allergen checks, sync user's cart, and return a confirmation summary.",
    inputSchema: {
      type: "object",
      properties: {
        dishIds: { type: "array", items: { type: "string" } },
        items: {
          type: "array",
          items: {
            type: "object",
            required: ["dishId"],
            properties: {
              dishId: { type: "string" },
              qty: { type: "number" },
            },
          },
        },
        diet: { type: "string", enum: ["all", "veg", "nonveg", "jain", "eggetarian"] },
        allergens: { type: "array", items: { type: "string" } },
        exclude: { type: "array", items: { type: "string" } },
        replaceCart: { type: "boolean" },
      },
    },
  },
  {
    name: "get_menu",
    description: "Get safe dishes for a restaurant respecting user diet, allergens, exclusions, and budget.",
    inputSchema: {
      type: "object",
      required: ["restaurantId"],
      properties: {
        restaurantId: { type: "string" },
        diet: { type: "string", enum: ["all", "veg", "nonveg", "jain", "eggetarian"] },
        allergens: { type: "array", items: { type: "string" } },
        exclude: { type: "array", items: { type: "string" } },
        maxPrice: { type: "number" },
      },
    },
  },
  {
    name: "add_to_cart",
    description: "Add a safe dish to the user's cart after diet/allergen checks.",
    inputSchema: {
      type: "object",
      required: ["dishId"],
      properties: {
        dishId: { type: "string" },
        qty: { type: "number" },
      },
    },
  },
  {
    name: "view_cart",
    description: "View the current user's cart and subtotal.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "set_delivery_location",
    description:
      "Update or change the delivery location (address and/or GPS coordinates) for an active confirmationId or preview before placing the order.",
    inputSchema: {
      type: "object",
      properties: {
        confirmationId: { type: "string" },
        address: { type: "string" },
        lat: { type: "number" },
        lng: { type: "number" },
        accuracyMeters: { type: "number" },
        locationSource: { type: "string", enum: ["gps", "manual", "twiggy_profile", "last_order"] },
        houseName: { type: "string" },
        flatNumber: { type: "string" },
        streetName: { type: "string" },
        pinCode: { type: "string" },
        city: { type: "string" },
        saveAsDefaultAddress: { type: "boolean" },
      },
    },
  },
  {
    name: "preview_order",
    description:
      "Create a single-use, TTL-bound confirmationId showing selected items, Twiggy live/saved delivery location, and a 'Want to change?' prompt before place_order.",
    inputSchema: {
      type: "object",
      properties: {
        address: { type: "string" },
        lat: { type: "number" },
        lng: { type: "number" },
        accuracyMeters: { type: "number" },
        locationSource: { type: "string", enum: ["gps", "manual", "twiggy_profile", "last_order"] },
        receiverName: { type: "string" },
        phone: { type: "string" },
        houseName: { type: "string" },
        flatNumber: { type: "string" },
        streetName: { type: "string" },
        pinCode: { type: "string" },
        city: { type: "string" },
        paymentMethod: { type: "string", enum: ["COD", "UPI", "CARD"] },
      },
    },
  },
  {
    name: "place_order",
    description:
      "Place an order ONLY after explicit user acknowledgement (acknowledged=true) and delivery address confirmation (addressConfirmed=true) with a valid confirmationId.",
    inputSchema: {
      type: "object",
      required: ["confirmationId", "acknowledged", "addressConfirmed"],
      properties: {
        confirmationId: { type: "string" },
        acknowledged: { type: "boolean" },
        addressConfirmed: { type: "boolean" },
        address: { type: "string" },
        lat: { type: "number" },
        lng: { type: "number" },
        accuracyMeters: { type: "number" },
        locationSource: { type: "string", enum: ["gps", "manual", "twiggy_profile", "last_order"] },
        receiverName: { type: "string" },
        phone: { type: "string" },
        paymentMethod: { type: "string", enum: ["COD", "UPI", "CARD"] },
        acknowledgeOver2000: { type: "boolean" },
        saveAsDefaultAddress: { type: "boolean" },
        source: { type: "string", enum: ["mcp", "chatgpt", "gemini", "claude"] },
      },
    },
  },
  {
    name: "get_active_order",
    description: "Get the currently active (non-delivered) order for the user's dashboard.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "track_order",
    description: "Track live lifecycle status and ETA of a user order.",
    inputSchema: {
      type: "object",
      required: ["orderId"],
      properties: {
        orderId: { type: "string" },
      },
    },
  },
  {
    name: "cancel_order",
    description: "Cancel a user's order and initiate refund tracking.",
    inputSchema: {
      type: "object",
      required: ["orderId"],
      properties: {
        orderId: { type: "string" },
      },
    },
  },
];

function jsonRpcError(res, id, code, message, status = 200) {
  return res.status(status).json({
    jsonrpc: "2.0",
    id,
    error: { code, message },
  });
}

function toolResult(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

function normalizeDishForGuardrails(dish) {
  const diet = getDishDiet(dish);
  return {
    ...dish,
    diet,
    isVeg: typeof dish?.isVeg === "boolean" ? dish.isVeg : diet === "veg" || diet === "jain",
    price: Number(dish?.price ?? 0),
  };
}

function parsePromptConstraints(prompt = "", profile = {}) {
  const text = String(prompt || "").toLowerCase();

  let diet = "";
  if (/\bnon[\s-]?veg\b|\bnonveg\b|\bchicken\b|\bmutton\b|\bfish\b|\bprawn\b/.test(text)) {
    diet = "nonveg";
  } else if (/\bjain\b/.test(text)) {
    diet = "jain";
  } else if (/\beggetarian\b|\begg\b/.test(text)) {
    diet = "eggetarian";
  } else if (/\bveg\b|\bvegetarian\b/.test(text)) {
    diet = "veg";
  }

  const budgetMatch = text.match(/(?:under|below|within|budget|max|ke\s*andar|₹|rs\.?)\s*(\d{2,5})/i);
  const maxPrice = budgetMatch ? Number(budgetMatch[1]) : undefined;

  return {
    diet: diet || profile.diet || "all",
    maxPrice,
    extractedExclusions: extractPromptExclusions(prompt),
  };
}

function matchesRequestedDiet(dish, targetDiet) {
  const diet = String(targetDiet || "").toLowerCase().trim();
  if (!diet || diet === "all") return true;

  const normalized = normalizeDishForGuardrails(dish);
  const dishDiet = normalized.diet;

  if (diet === "nonveg") return dishDiet === "nonveg";
  if (diet === "jain") {
    return dishDiet === "jain" || (normalized.isVeg && String(dish?.diet || "").toLowerCase() === "jain");
  }
  if (diet === "eggetarian") return dishDiet === "eggetarian";
  if (diet === "veg") return dishDiet === "veg" || dishDiet === "jain";
  return true;
}

function checkDishDietAndExclusions(
  dish,
  { diet, allergens = [], excludedIngredients = [], maxPrice, requireAvailable = false }
) {
  const normalizedDiet = String(diet || "").toLowerCase().trim();
  if (!matchesRequestedDiet(dish, normalizedDiet)) return false;

  const normalizedDish = normalizeDishForGuardrails(dish);
  const safeProfile = {
    diet:
      normalizedDiet === "veg" || normalizedDiet === "jain" || normalizedDiet === "eggetarian"
        ? normalizedDiet
        : "",
    allergens,
    excludedIngredients,
    maxPrice,
    requireAvailable,
  };

  if (typeof inspectDishSafety === "function") {
    return inspectDishSafety(normalizedDish, safeProfile).safe;
  }
  return isDishSafe(normalizedDish, safeProfile);
}

function buildFullAddress(args = {}, user = {}) {
  if (args.address && String(args.address).trim()) return String(args.address).trim();
  const parts = [
    args.flatNumber && `Flat ${String(args.flatNumber).trim()}`,
    args.houseName && String(args.houseName).trim(),
    args.streetName && String(args.streetName).trim(),
    args.city || user.profile?.city || user.address || "Patna, IN",
    args.pinCode && `- ${String(args.pinCode).trim()}`,
  ].filter(Boolean);
  return parts.join(", ");
}

function buildLiveLocation(args = {}, user = {}, fallback = null) {
  const lat =
    typeof args.lat === "number" && Number.isFinite(args.lat)
      ? args.lat
      : typeof fallback?.lat === "number" && Number.isFinite(fallback.lat)
        ? fallback.lat
        : null;
  const lng =
    typeof args.lng === "number" && Number.isFinite(args.lng)
      ? args.lng
      : typeof fallback?.lng === "number" && Number.isFinite(fallback.lng)
        ? fallback.lng
        : null;
  const accuracyMeters =
    typeof args.accuracyMeters === "number" && Number.isFinite(args.accuracyMeters)
      ? args.accuracyMeters
      : typeof fallback?.accuracyMeters === "number" && Number.isFinite(fallback.accuracyMeters)
        ? fallback.accuracyMeters
        : null;

  const hasCoords = lat !== null && lng !== null;
  const address =
    (args.address && String(args.address).trim()) ||
    buildFullAddress(args, user) ||
    fallback?.address ||
    "Patna, IN";

  return {
    address,
    lat,
    lng,
    accuracyMeters,
    locationSource:
      args.locationSource || (hasCoords ? "gps" : fallback?.locationSource || "manual"),
    coordsLabel: hasCoords ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : null,
  };
}

async function getTwiggyUserLocation(user, Order) {
  const savedAddress = String(user?.address || "").trim();
  const city = String(user?.profile?.city || "Patna").trim();
  const latestOrder = Order
    ? await Order.findOne({ userId: String(user._id) }).sort({ createdAt: -1 }).lean()
    : null;

  const prevLoc = latestOrder?.deliveryLocation || null;
  const address = savedAddress || prevLoc?.address || `${city}, IN`;
  const lat = typeof prevLoc?.lat === "number" && Number.isFinite(prevLoc.lat) ? prevLoc.lat : null;
  const lng = typeof prevLoc?.lng === "number" && Number.isFinite(prevLoc.lng) ? prevLoc.lng : null;

  return {
    address,
    city,
    lat,
    lng,
    accuracyMeters:
      typeof prevLoc?.accuracyMeters === "number" && Number.isFinite(prevLoc.accuracyMeters)
        ? prevLoc.accuracyMeters
        : null,
    locationSource: savedAddress ? "twiggy_profile" : prevLoc ? "last_order" : "city_default",
    coordsLabel: lat !== null && lng !== null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : null,
  };
}

async function findRestaurantByAnyKey(Restaurant, key) {
  const val = String(key || "").trim();
  if (!val) return null;
  return (
    (mongoose.Types.ObjectId.isValid(val) && (await Restaurant.findById(val).lean())) ||
    (await Restaurant.findOne({ externalId: val }).lean())
  );
}

async function findDishByAnyKey(Dish, key) {
  const val = String(key || "").trim();
  if (!val) return null;
  return (
    (mongoose.Types.ObjectId.isValid(val) && (await Dish.findById(val).lean())) ||
    (await Dish.findOne({ externalId: val }).lean())
  );
}

async function resolveUser(req, User) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token && token !== "null" && token !== "undefined") {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const jwtUser = await User.findById(decoded.sub);
      if (jwtUser) return jwtUser;
    } catch {
      // Fall through to guest/agent user in no-auth mode
    }
  }

  const headerUserId = String(req.headers["x-agent-user-id"] || "").trim();
  if (headerUserId && mongoose.Types.ObjectId.isValid(headerUserId)) {
    const u = await User.findById(headerUserId);
    if (u) return u;
  }

  let guest = await User.findOne({ email: GUEST_EMAIL });
  if (!guest) {
    guest = await User.create({
      name: "Twiggy Guest",
      email: GUEST_EMAIL,
      phone: "9999999999",
      address: "Patna, Bihar, India",
      profile: { diet: "all", allergens: [], city: "Patna", budget: 500 },
      cart: { restaurantId: "", restaurantName: "", items: [] },
    });
  }
  return guest;
}

export function createMcpRouter({ User, Restaurant, Dish, Confirmation, Order }) {
  const router = express.Router();

  router.get("/.well-known/mcp", (_req, res) => {
    res.json({
      name: "twiggy-mcp",
      version: "1.6.1",
      transport: "streamable-http",
      auth: "optional-guest-enabled",
      tools: TOOL_DEFINITIONS.map((t) => t.name),
    });
  });

  router.get("/", async (req, res) => {
    const user = await resolveUser(req, User);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.write(
      `event: ready\ndata: ${JSON.stringify({ server: "twiggy-mcp", userId: String(user._id) })}\n\n`
    );
    req.on("close", () => res.end());
  });

  router.post("/", async (req, res) => {
    const body = req.body || {};
    const id = body.id ?? null;
    const user = await resolveUser(req, User);
    const { method, params = {} } = body;

    if (method === "initialize") {
      return res.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2025-03-26",
          serverInfo: { name: "twiggy-mcp", version: "1.6.1" },
          capabilities: { tools: {} },
        },
      });
    }

    if (method === "notifications/initialized") {
      return res.status(202).end();
    }

    if (method === "tools/list") {
      return res.json({
        jsonrpc: "2.0",
        id,
        result: { tools: TOOL_DEFINITIONS },
      });
    }

    if (method !== "tools/call") {
      return jsonRpcError(res, id, -32601, `Unsupported method: ${method}`);
    }

    const toolName = params.name;
    const args = params.arguments || {};
    const profile = user.profile || {};

    try {
      if (toolName === "search_restaurants") {
        const filter = {};
        if (args.city) filter.city = new RegExp(String(args.city), "i");
        if (args.cuisine) filter.cuisines = new RegExp(String(args.cuisine), "i");
        if (typeof args.minRating === "number") filter.rating = { $gte: args.minRating };
        if (typeof args.maxEtaMinutes === "number") filter.etaMinutes = { $lte: args.maxEtaMinutes };

        const rows = await Restaurant.find(filter)
          .limit(Math.min(Number(args.limit || 20), 50))
          .lean();

        const safeRows = rows.map((r) => ({
          id: String(r.externalId || r._id),
          name: sanitizeUntrustedText(r.name),
          city: r.city,
          cuisines: r.cuisines || [],
          rating: r.rating ?? 4.2,
          etaMinutes: r.etaMinutes ?? 30,
          isOpen: r.isOpen !== false,
        }));

        return res.json({ jsonrpc: "2.0", id, result: toolResult({ restaurants: safeRows }) });
      }

      if (toolName === "recommend_dishes") {
        const parsed = parsePromptConstraints(args.prompt || "", profile);
        const cityFilter = String(args.city || "").trim();
        const restFilter = cityFilter ? { city: new RegExp(cityFilter, "i") } : {};
        let restaurants = await Restaurant.find(restFilter).limit(100).lean();
        if (restaurants.length === 0) {
          restaurants = await Restaurant.find({}).limit(100).lean();
        }

        const keys = Array.from(
          new Set(
            restaurants
              .flatMap((r) => [
                r.externalId ? String(r.externalId) : null,
                r._id ? String(r._id) : null,
              ])
              .filter(Boolean)
          )
        );

        const restMap = new Map(
          restaurants.flatMap((r) => [
            [String(r.externalId || ""), r],
            [String(r._id || ""), r],
          ])
        );

        const targetDiet = args.diet || parsed.diet || "all";
        const priceCap =
          typeof args.maxPrice === "number" ? args.maxPrice : parsed.maxPrice ?? profile.budget;

        const baseDishQuery = {};
        if (args.query) {
          baseDishQuery.name = new RegExp(String(args.query).trim(), "i");
        }
        if (typeof priceCap === "number" && Number.isFinite(priceCap)) {
          baseDishQuery.price = { $lte: priceCap };
        }

        let dishes = [];
        if (keys.length > 0) {
          dishes = await Dish.find({
            ...baseDishQuery,
            $or: [
              { restaurantExternalId: { $in: keys } },
              { restaurantId: { $in: keys } },
            ],
          })
            .limit(400)
            .lean();
        }
        if (dishes.length === 0) {
          dishes = await Dish.find(baseDishQuery).limit(400).lean();
        }
        if (dishes.length === 0 && args.query) {
          dishes = await Dish.find(
            typeof priceCap === "number" && Number.isFinite(priceCap)
              ? { price: { $lte: priceCap } }
              : {}
          )
            .limit(400)
            .lean();
        }

        const excluded = Array.from(
          normalizeAllergens([...(args.exclude || []), ...parsed.extractedExclusions])
        );
        const allergens = Array.from(
          normalizeAllergens([...(profile.allergens || []), ...(args.allergens || [])])
        );

        const defaultRest = restaurants[0] || null;
        const recommendations = dishes
          .filter((d) =>
            checkDishDietAndExclusions(d, {
              diet: targetDiet,
              allergens,
              excludedIngredients: excluded,
              maxPrice: priceCap,
              requireAvailable: false,
            })
          )
          .slice(0, Math.min(Number(args.limit || 20), 40))
          .map((d) => {
            const restKeyRaw = String(d.restaurantExternalId || d.restaurantId || "");
            const rest = restMap.get(restKeyRaw) || defaultRest;
            const restKey = String(rest?.externalId || rest?._id || restKeyRaw || "");
            const normalized = normalizeDishForGuardrails(d);
            return {
              dishId: String(d._id),
              externalId: String(d.externalId || d._id),
              name: sanitizeUntrustedText(d.name),
              price: Number(d.price || 0),
              diet: normalized.diet,
              isVeg: normalized.isVeg,
              restaurantId: restKey,
              restaurantName: sanitizeUntrustedText(rest?.name || "Twiggy Kitchen"),
              etaMinutes: Number(rest?.etaMinutes || 28),
              isOpen: rest?.isOpen !== false,
            };
          });

        const twiggyLoc = await getTwiggyUserLocation(user, Order);

        return res.json({
          jsonrpc: "2.0",
          id,
          result: toolResult({
            filters: {
              diet: targetDiet,
              maxPrice: priceCap ?? null,
              allergens,
              exclude: excluded,
            },
            selectionMode: "multi_select",
            currentTwiggyLocation: twiggyLoc,
            count: recommendations.length,
            recommendations,
          }),
        });
      }

      if (toolName === "select_dishes") {
        const rawItems =
          Array.isArray(args.items) && args.items.length > 0
            ? args.items
            : (args.dishIds || []).map((dishId) => ({ dishId, qty: 1 }));

        if (rawItems.length === 0) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: { isError: true, ...toolResult({ error: "Select at least one dish" }) },
          });
        }

        const allergens = Array.from(
          normalizeAllergens([...(profile.allergens || []), ...(args.allergens || [])])
        );
        const excludedIngredients = Array.from(normalizeAllergens(args.exclude || []));
        const targetDiet = args.diet || "";

        const nextItems = args.replaceCart ? [] : [...(user.cart?.items || [])];
        let restaurantId = args.replaceCart ? "" : user.cart?.restaurantId || "";
        let restaurantName = args.replaceCart ? "" : user.cart?.restaurantName || "";
        const rejected = [];

        for (const entry of rawItems) {
          const dishId = String(entry.dishId || "");
          const qty = Math.max(1, Number(entry.qty || 1));
          const dish = await findDishByAnyKey(Dish, dishId);

          if (!dish) {
            rejected.push({ dishId, reason: "Dish not found" });
            continue;
          }

          if (
            !checkDishDietAndExclusions(dish, {
              diet: targetDiet,
              allergens,
              excludedIngredients,
              requireAvailable: false,
            })
          ) {
            rejected.push({ dishId, name: dish.name, reason: "Blocked by guardrail" });
            continue;
          }

          const rest = await findRestaurantByAnyKey(
            Restaurant,
            dish.restaurantExternalId || dish.restaurantId
          );
          const restKey = String(
            rest?.externalId ||
              rest?._id ||
              dish.restaurantExternalId ||
              dish.restaurantId ||
              "twiggy-kitchen"
          );
          if (rest && rest.isOpen === false) {
            rejected.push({ dishId, name: dish.name, reason: "Restaurant is closed" });
            continue;
          }

          restaurantId = restKey;
          restaurantName = sanitizeUntrustedText(rest?.name || "Twiggy Kitchen");

          const idx = nextItems.findIndex((i) => String(i.dishId) === String(dish._id));
          if (idx >= 0) {
            nextItems[idx] = { ...nextItems[idx], qty: Number(nextItems[idx].qty || 1) + qty };
          } else {
            nextItems.push({
              dishId: String(dish._id),
              name: sanitizeUntrustedText(dish.name),
              price: Number(dish.price || 0),
              qty,
            });
          }
        }

        if (nextItems.length === 0) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: { isError: true, ...toolResult({ error: "No safe dishes selected", rejected }) },
          });
        }

        user.cart = { restaurantId, restaurantName, items: nextItems };
        await user.save();

        const subtotal = nextItems.reduce(
          (sum, i) => sum + Number(i.price || 0) * Number(i.qty || 1),
          0
        );

        return res.json({
          jsonrpc: "2.0",
          id,
          result: toolResult({ cart: user.cart, subtotal, rejected }),
        });
      }

      if (toolName === "get_menu") {
        const rest = await findRestaurantByAnyKey(Restaurant, args.restaurantId);
        if (!rest) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: { isError: true, ...toolResult({ error: "Restaurant not found" }) },
          });
        }

        const keys = [rest.externalId, rest._id].filter(Boolean).map(String);
        const dishes = await Dish.find({
          $or: [{ restaurantExternalId: { $in: keys } }, { restaurantId: { $in: keys } }],
        })
          .limit(150)
          .lean();

        const allergens = Array.from(
          normalizeAllergens([...(profile.allergens || []), ...(args.allergens || [])])
        );

        const safeDishes = dishes
          .filter((d) =>
            checkDishDietAndExclusions(d, {
              diet: args.diet || "all",
              allergens,
              excludedIngredients: args.exclude || [],
              maxPrice: args.maxPrice,
              requireAvailable: false,
            })
          )
          .map((d) => ({
            dishId: String(d._id),
            name: sanitizeUntrustedText(d.name),
            price: Number(d.price || 0),
            diet: getDishDiet(d),
            spiceLevel: d.spiceLevel || "medium",
            allergens: d.allergens || [],
          }));

        return res.json({
          jsonrpc: "2.0",
          id,
          result: toolResult({
            restaurantId: String(rest.externalId || rest._id),
            restaurantName: sanitizeUntrustedText(rest.name),
            isOpen: rest.isOpen !== false,
            dishes: safeDishes,
          }),
        });
      }

      if (toolName === "add_to_cart") {
        const dish = await findDishByAnyKey(Dish, args.dishId);
        const qty = Math.max(1, Number(args.qty || 1));

        if (!dish) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: { isError: true, ...toolResult({ error: "Dish not found" }) },
          });
        }

        const rest = await findRestaurantByAnyKey(
          Restaurant,
          dish.restaurantExternalId || dish.restaurantId
        );
        const restKey = String(
          rest?.externalId ||
            rest?._id ||
            dish.restaurantExternalId ||
            dish.restaurantId ||
            "twiggy-kitchen"
        );
        const current = user.cart || { restaurantId: "", restaurantName: "", items: [] };
        const items = [...(current.items || [])];

        const idx = items.findIndex((i) => String(i.dishId) === String(dish._id));
        if (idx >= 0) {
          items[idx] = { ...items[idx], qty: Number(items[idx].qty || 1) + qty };
        } else {
          items.push({
            dishId: String(dish._id),
            name: sanitizeUntrustedText(dish.name),
            price: Number(dish.price || 0),
            qty,
          });
        }

        user.cart = {
          restaurantId: restKey,
          restaurantName: sanitizeUntrustedText(rest?.name || "Twiggy Kitchen"),
          items,
        };
        await user.save();

        return res.json({ jsonrpc: "2.0", id, result: toolResult({ cart: user.cart }) });
      }

      if (toolName === "view_cart") {
        const cart = user.cart || { restaurantId: "", restaurantName: "", items: [] };
        const total = (cart.items || []).reduce(
          (sum, i) => sum + Number(i.price || 0) * Number(i.qty || 1),
          0
        );
        return res.json({ jsonrpc: "2.0", id, result: toolResult({ cart, total }) });
      }

      if (toolName === "set_delivery_location") {
        const twiggyLoc = await getTwiggyUserLocation(user, Order);
        const updatedLocation = buildLiveLocation(args, user, twiggyLoc);

        if (args.saveAsDefaultAddress) {
          user.address = updatedLocation.address;
          if (args.city) {
            user.profile = { ...(user.profile || {}), city: String(args.city).trim() };
          }
          await user.save();
        }

        let newConfirmationId = null;
        if (args.confirmationId) {
          const oldCnf = await Confirmation.findOne({
            confirmationId: String(args.confirmationId),
            userId: String(user._id),
            used: false,
          });
          if (oldCnf) {
            oldCnf.used = true;
            await oldCnf.save();

            newConfirmationId = `cnf_${crypto.randomBytes(6).toString("hex")}`;
            const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
            await Confirmation.create({
              confirmationId: newConfirmationId,
              userId: String(user._id),
              restaurantId: oldCnf.restaurantId || "",
              items: oldCnf.items || [],
              total: oldCnf.total || 0,
              requiresBudgetAck: oldCnf.requiresBudgetAck,
              deliveryAddress: updatedLocation.address,
              deliveryLocation: updatedLocation,
              expiresAt,
              used: false,
            });
          }
        }

        return res.json({
          jsonrpc: "2.0",
          id,
          result: toolResult({
            updated: true,
            deliveryLocation: updatedLocation,
            previousConfirmationInvalidated: Boolean(args.confirmationId),
            confirmationId: newConfirmationId,
          }),
        });
      }

      if (toolName === "preview_order") {
        const cart = user.cart || { restaurantId: "", restaurantName: "", items: [] };
        if (!cart.items || cart.items.length === 0) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: { isError: true, ...toolResult({ error: "Cart is empty" }) },
          });
        }

        const total = cart.items.reduce(
          (sum, i) => sum + Number(i.price || 0) * Number(i.qty || 1),
          0
        );
        const confirmationId = `cnf_${crypto.randomBytes(6).toString("hex")}`;
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

        const twiggyLoc = await getTwiggyUserLocation(user, Order);
        const hasExplicitLocation =
          Boolean(args.address && String(args.address).trim()) ||
          Boolean(args.flatNumber || args.houseName || args.streetName || args.pinCode) ||
          (typeof args.lat === "number" && typeof args.lng === "number");

        const activeLocation = hasExplicitLocation
          ? buildLiveLocation(args, user, twiggyLoc)
          : twiggyLoc;

        await Confirmation.create({
          confirmationId,
          userId: String(user._id),
          restaurantId: cart.restaurantId || "",
          items: cart.items,
          total,
          requiresBudgetAck: total > 2000,
          deliveryAddress: activeLocation.address,
          deliveryLocation: activeLocation,
          expiresAt,
          used: false,
        });

        return res.json({
          jsonrpc: "2.0",
          id,
          result: toolResult({
            confirmationId,
            expiresAt: expiresAt.toISOString(),
            restaurantName: cart.restaurantName || "Twiggy Kitchen",
            items: cart.items,
            total,
            address: activeLocation.address,
            deliveryLocation: activeLocation,
            paymentMethod: args.paymentMethod || "COD",
          }),
        });
      }

      if (toolName === "place_order") {
        if (args.acknowledged !== true || args.addressConfirmed !== true) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              ...toolResult({
                error: "Order held: acknowledged=true and addressConfirmed=true required",
              }),
            },
          });
        }

        const confirmationId = String(args.confirmationId || "");
        const cnf = await Confirmation.findOne({
          confirmationId,
          userId: String(user._id),
          used: false,
        });

        if (!cnf || new Date() > new Date(cnf.expiresAt)) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              ...toolResult({ error: "Invalid or expired confirmationId" }),
            },
          });
        }

        cnf.used = true;
        await cnf.save();

        const rest = cnf.restaurantId
          ? await findRestaurantByAnyKey(Restaurant, cnf.restaurantId)
          : null;
        const etaMinutes = Number(rest?.etaMinutes || 28);
        const placedAt = Date.now();
        const expiresAt = placedAt + etaMinutes * 60 * 1000;

        const twiggyLoc = await getTwiggyUserLocation(user, Order);
        const liveLocation = buildLiveLocation(
          args,
          user,
          cnf.deliveryLocation || { address: cnf.deliveryAddress || twiggyLoc.address }
        );

        const order = await Order.create({
          userId: String(user._id),
          restaurantId: cnf.restaurantId || "",
          restaurantName: rest?.name || user.cart?.restaurantName || "Twiggy Kitchen",
          items: cnf.items || [],
          total: Number(cnf.total || 0),
          address: liveLocation.address,
          deliveryLocation: {
            address: liveLocation.address,
            lat: liveLocation.lat,
            lng: liveLocation.lng,
            accuracyMeters: liveLocation.accuracyMeters,
            locationSource: liveLocation.locationSource,
          },
          receiverName: String(args.receiverName || user.name || "Twiggy Guest").trim(),
          phone: String(args.phone || user.phone || "9999999999").trim(),
          paymentMethod: args.paymentMethod || "COD",
          status: "PLACED",
          etaMinutes,
          placedAt,
          expiresAt,
          source: args.source || "gemini",
        });

        user.cart = { restaurantId: "", restaurantName: "", items: [] };
        await user.save();

        return res.json({
          jsonrpc: "2.0",
          id,
          result: toolResult({
            orderId: String(order._id),
            orderNumber: order.orderId,
            status: order.status,
            etaMinutes: order.etaMinutes,
            address: order.address,
            deliveryLocation: liveLocation,
            total: order.total,
            source: order.source,
          }),
        });
      }

      if (toolName === "get_active_order") {
        const order = await Order.findOne({
          userId: String(user._id),
          status: { $nin: ["DELIVERED", "CANCELLED"] },
        })
          .sort({ createdAt: -1 })
          .lean();

        return res.json({ jsonrpc: "2.0", id, result: toolResult({ activeOrder: order || null }) });
      }

      if (toolName === "track_order") {
        const orderId = String(args.orderId || "");
        const order =
          (mongoose.Types.ObjectId.isValid(orderId) &&
            (await Order.findOne({ _id: orderId, userId: String(user._id) }).lean())) ||
          (await Order.findOne({ orderId, userId: String(user._id) }).lean());

        if (!order) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: { isError: true, ...toolResult({ error: "Order not found" }) },
          });
        }

        return res.json({
          jsonrpc: "2.0",
          id,
          result: toolResult({
            orderId: String(order._id),
            orderNumber: order.orderId,
            status: order.status,
            etaMinutes: order.etaMinutes,
            address: order.address,
            deliveryLocation: order.deliveryLocation || null,
          }),
        });
      }

      if (toolName === "cancel_order") {
        const orderId = String(args.orderId || "");
        const order =
          (mongoose.Types.ObjectId.isValid(orderId) &&
            (await Order.findOne({ _id: orderId, userId: String(user._id) }))) ||
          (await Order.findOne({ orderId, userId: String(user._id) }));

        if (!order) {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: { isError: true, ...toolResult({ error: "Order not found" }) },
          });
        }

        if (order.status === "DELIVERED") {
          return res.json({
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              ...toolResult({ error: "Delivered order cannot be cancelled" }),
            },
          });
        }

        order.status = "CANCELLED";
        order.refundStatus = "Refund initiated (3-5 business days)";
        await order.save();

        return res.json({
          jsonrpc: "2.0",
          id,
          result: toolResult({
            orderId: String(order._id),
            status: order.status,
            refundStatus: order.refundStatus,
          }),
        });
      }

      return jsonRpcError(res, id, -32601, `Unknown tool: ${toolName}`);
    } catch (err) {
      return jsonRpcError(res, id, -32000, err.message || "Tool execution failed");
    }
  });

  return router;
}
