import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import crypto from "crypto";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { connectDB } from "./db.js";
import {
  extractPromptExclusions,
  getDishDiet,
  inspectDishSafety,
  normalizeAllergens,
  sanitizeUntrustedText,
} from "./guardrails.js";
import { startOrderSimulator } from "./simulator.js";
import { createMcpRouter } from "./mcp.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, ".env") });

mongoose.set("strictQuery", true);

const cleanEnv = (v, fallback = "") =>
  String(v ?? fallback).trim().replace(/^["']|["']$/g, "");

const PORT =
  Number(cleanEnv(process.env.PORT || process.env.MCP_SERVER_PORT, "4100")) || 4100;
const GEMINI_API_KEY = cleanEnv(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
const GEMINI_MODEL = cleanEnv(process.env.GEMINI_MODEL, "gemini-2.5-flash");
const GEMINI_BASE_URL = cleanEnv(
  process.env.GEMINI_BASE_URL,
  "https://generativelanguage.googleapis.com/v1beta"
);
const FRONTEND_URL = cleanEnv(process.env.FRONTEND_URL, "https://twiggy-urxm.onrender.com");

const DEFAULT_ALLOWED_ORIGINS = [
  "https://twiggy-urxm.onrender.com",
  "http://localhost:3000",
  "http://localhost:3005",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3005",
];

const envOrigins = cleanEnv(process.env.ALLOWED_ORIGINS)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const allowedOrigins = new Set([
  ...DEFAULT_ALLOWED_ORIGINS,
  FRONTEND_URL,
  ...envOrigins,
]);

const app = express();

const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin not allowed by CORS: ${origin}`));
  },
  credentials: true,
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-MCP-API-Key", "mcp-session-id"],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "3mb" }));

// Shared MongoDB Models
const UserSchema = new mongoose.Schema(
  {
    name: String,
    email: String,
    passwordHash: String,
    phone: String,
    address: String,
    profile: {
      diet: { type: String, default: "all" },
      allergens: { type: [String], default: [] },
      city: { type: String, default: "Patna" },
      budget: { type: Number, default: 500 },
    },
    cart: {
      restaurantId: String,
      restaurantName: String,
      items: { type: Array, default: [] },
    },
  },
  { timestamps: true }
);

const RestaurantSchema = new mongoose.Schema({}, { strict: false, collection: "restaurants" });
const DishSchema = new mongoose.Schema({}, { strict: false, collection: "dishes" });

const ConfirmationSchema = new mongoose.Schema(
  {
    confirmationId: { type: String, unique: true },
    userId: String,
    restaurantId: String,
    items: Array,
    total: Number,
    requiresBudgetAck: Boolean,
    deliveryAddress: String,
    deliveryLocation: { type: Object, default: null },
    expiresAt: Date,
    used: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const OrderSchema = new mongoose.Schema(
  {
    orderId: {
      type: String,
      unique: true,
      sparse: true,
      default: () => `ORD-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
    },
    userId: String,
    restaurantId: String,
    restaurantName: String,
    items: Array,
    total: Number,
    address: String,
    deliveryLocation: { type: Object, default: null },
    receiverName: String,
    phone: String,
    paymentMethod: { type: String, default: "COD" },
    status: { type: String, default: "PLACED" },
    etaMinutes: { type: Number, default: 28 },
    placedAt: { type: Number, default: () => Date.now() },
    expiresAt: { type: Number, default: () => Date.now() + 28 * 60 * 1000 },
    source: { type: String, default: "gemini-agent" },
    refundStatus: String,
  },
  { timestamps: true }
);

const User = mongoose.models.User || mongoose.model("User", UserSchema);
const Restaurant = mongoose.models.Restaurant || mongoose.model("Restaurant", RestaurantSchema);
const Dish = mongoose.models.Dish || mongoose.model("Dish", DishSchema);
const Confirmation =
  mongoose.models.Confirmation || mongoose.model("Confirmation", ConfirmationSchema);
const Order = mongoose.models.Order || mongoose.model("Order", OrderSchema);

const GUEST_EMAIL = "agent-guest@twiggy.local";

async function getOrCreateAgentUser() {
  let user = await User.findOne({ email: GUEST_EMAIL });
  if (!user) {
    user = await User.create({
      name: "Twiggy Guest",
      email: GUEST_EMAIL,
      phone: "9999999999",
      address: "Patna, Bihar, India",
      profile: { diet: "all", allergens: [], city: "Patna", budget: 500 },
      cart: { restaurantId: "", restaurantName: "", items: [] },
    });
  }
  return user;
}

async function analyzePromptWithGemini(prompt) {
  const cleanPrompt = sanitizeUntrustedText(prompt, 500);
  const priceMatch = cleanPrompt.match(/(?:under|below|within|budget|max|₹|rs\.?)\s*(\d{2,5})/i);
  const fallbackMaxPrice = priceMatch ? Number(priceMatch[1]) : 500;
  const lower = cleanPrompt.toLowerCase();
  const fallbackDiet = /\bnon[\s-]?veg\b|\bnonveg\b|\bchicken\b|\bmutton\b|\bfish\b/.test(lower)
    ? "nonveg"
    : /\bjain\b/.test(lower)
      ? "jain"
      : /\beggetarian\b|\begg\b/.test(lower)
        ? "eggetarian"
        : /\bveg\b|\bvegetarian\b/.test(lower)
          ? "veg"
          : "all";
  const fallbackExclude = extractPromptExclusions(cleanPrompt);

  if (!GEMINI_API_KEY) {
    return {
      diet: fallbackDiet,
      maxPrice: fallbackMaxPrice,
      exclude: fallbackExclude,
      query: "",
      summary: `${fallbackDiet} dishes under ₹${fallbackMaxPrice}`,
      provider: "heuristic-no-key",
    };
  }

  const url = `${GEMINI_BASE_URL.replace(/\/$/, "")}/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  const systemInstruction = `You are a food prompt analyzer. Return strict JSON only:
{"diet":"veg|nonveg|jain|eggetarian|all","maxPrice":number,"exclude":["string"],"query":"string","summary":"short 1-line summary"}
Rules:
- Parse budget (default 500 if absent).
- Extract allergies/dislikes (e.g. peanut, onion, garlic, dairy, paneer) into exclude.
- Keep query short for dish search.`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: "user", parts: [{ text: cleanPrompt }] }],
        generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsed = JSON.parse(text);

    return {
      diet: ["veg", "nonveg", "jain", "eggetarian", "all"].includes(parsed.diet)
        ? parsed.diet
        : fallbackDiet,
      maxPrice: Number.isFinite(Number(parsed.maxPrice))
        ? Number(parsed.maxPrice)
        : fallbackMaxPrice,
      exclude: normalizeAllergens([
        ...fallbackExclude,
        ...(Array.isArray(parsed.exclude) ? parsed.exclude : []),
      ]),
      query: sanitizeUntrustedText(parsed.query || "", 80),
      summary:
        sanitizeUntrustedText(parsed.summary || "", 140) ||
        `${fallbackDiet} dishes under ₹${fallbackMaxPrice}`,
      provider: `gemini:${GEMINI_MODEL}`,
    };
  } catch {
    return {
      diet: fallbackDiet,
      maxPrice: fallbackMaxPrice,
      exclude: fallbackExclude,
      query: "",
      summary: `${fallbackDiet} dishes under ₹${fallbackMaxPrice}`,
      provider: "heuristic-fallback",
    };
  }
}

const mcpRouter = createMcpRouter({ User, Restaurant, Dish, Confirmation, Order });

function extractMcpPayload(rpcBody) {
  if (rpcBody?.error) throw new Error(rpcBody.error.message || "MCP error");
  const result = rpcBody?.result || {};
  if (result.structuredContent && typeof result.structuredContent === "object") {
    if (result.isError && result.structuredContent.error) {
      throw new Error(result.structuredContent.error);
    }
    return result.structuredContent;
  }
  const parsed = JSON.parse(result?.content?.[0]?.text || "{}");
  if (result.isError && parsed?.error) throw new Error(parsed.error);
  return parsed;
}

function callMcpTool(userId, name, args = {}) {
  return new Promise((resolve, reject) => {
    const fakeReq = {
      method: "POST",
      url: "/",
      originalUrl: "/mcp",
      headers: {
        "content-type": "application/json",
        "x-agent-user-id": String(userId),
      },
      body: {
        jsonrpc: "2.0",
        id: `${name}_${Date.now()}`,
        method: "tools/call",
        params: { name, arguments: args },
      },
    };

    let statusCode = 200;
    const fakeRes = {
      status(code) {
        statusCode = code;
        return this;
      },
      setHeader() {
        return this;
      },
      end() {
        resolve({});
      },
      json(payload) {
        if (statusCode >= 400) {
          return reject(
            new Error(payload?.error?.message || payload?.error || `MCP HTTP ${statusCode}`)
          );
        }
        try {
          resolve(extractMcpPayload(payload));
        } catch (err) {
          reject(err);
        }
      },
    };

    mcpRouter.handle(fakeReq, fakeRes, (err) => {
      if (err) reject(err);
    });
  });
}

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    authRequired: false,
    port: PORT,
    mcpEndpoint: "/mcp",
    geminiConfigured: Boolean(GEMINI_API_KEY),
    geminiModel: GEMINI_MODEL,
  });
});

app.use("/mcp", mcpRouter);

// 1. Prompt -> Gemini -> mcp.js (recommend_dishes) -> guardrails.js filter
app.post("/api/agent/recommend", async (req, res) => {
  try {
    const prompt = String(req.body?.message || req.body?.prompt || "").trim();
    if (!prompt) return res.status(400).json({ error: "message is required" });

    const user = await getOrCreateAgentUser();
    const intent = await analyzePromptWithGemini(prompt);

    const runRecommend = (args) => callMcpTool(user._id, "recommend_dishes", args);

    let mcpData = await runRecommend({
      prompt,
      diet: intent.diet,
      maxPrice: intent.maxPrice,
      exclude: intent.exclude,
      query: intent.query || undefined,
      limit: 20,
    });

    let rawDishes = Array.isArray(mcpData?.recommendations) ? mcpData.recommendations : [];

    // Fallback: relax budget/query if empty while keeping diet & guardrails exclusions
    if (rawDishes.length === 0) {
      mcpData = await runRecommend({
        prompt,
        city: "",
        diet: intent.diet,
        maxPrice: Math.max(Number(intent.maxPrice || 500), 5000),
        exclude: intent.exclude,
        limit: 20,
      });
      rawDishes = Array.isArray(mcpData?.recommendations) ? mcpData.recommendations : [];
    }

    const guardedDishes = rawDishes.filter((dish) => {
      const inferredDiet = getDishDiet(dish);
      if (intent.diet === "veg" && inferredDiet === "nonveg") return false;
      if (intent.diet === "nonveg" && inferredDiet !== "nonveg") return false;

      const effectiveDish = {
        ...dish,
        diet: inferredDiet,
        isVeg:
          typeof dish.isVeg === "boolean"
            ? dish.isVeg
            : inferredDiet === "veg" || inferredDiet === "jain",
        price: Number(dish.price ?? 0),
      };

      return inspectDishSafety(effectiveDish, {
        diet: intent.diet === "all" ? "" : intent.diet,
        excludedIngredients: intent.exclude,
        maxPrice: Math.max(Number(intent.maxPrice || 500), 5000),
      }).safe;
    });

    res.json({
      reply: guardedDishes.length
        ? `${intent.summary}. Tick the dishes you want and confirm.`
        : "No safe dishes matched your filters. Try another budget or diet.",
      intent,
      dishes: guardedDishes,
      toolsCalled: ["gemini_intent", "mcp:recommend_dishes", "guardrails.js"],
    });
  } catch (err) {
    res.status(500).json({ error: err.message || "Recommend failed" });
  }
});

// 2. Selected dishes + location -> mcp.js (select_dishes + set_delivery_location + preview_order)
app.post("/api/agent/select-and-preview", async (req, res) => {
  try {
    const { selectedItems = [], liveLocation = null, address = "", paymentMethod = "COD" } =
      req.body || {};
    if (!Array.isArray(selectedItems) || selectedItems.length === 0) {
      return res.status(400).json({ error: "Select at least one dish" });
    }

    const user = await getOrCreateAgentUser();
    const items = selectedItems.map((i) => ({
      dishId: String(i.dishId || i.externalId || i.id || ""),
      qty: Math.max(1, Number(i.qty || 1)),
    }));

    const selected = await callMcpTool(user._id, "select_dishes", {
      items,
      replaceCart: true,
    });

    const hasCoords =
      typeof liveLocation?.lat === "number" && typeof liveLocation?.lng === "number";
    const resolvedAddress = String(
      liveLocation?.address || address || user.address || "Patna, Bihar, India"
    ).trim();

    await callMcpTool(user._id, "set_delivery_location", {
      address: resolvedAddress,
      ...(hasCoords
        ? {
            lat: liveLocation.lat,
            lng: liveLocation.lng,
            accuracyMeters: liveLocation.accuracyMeters,
            locationSource: "gps",
          }
        : { locationSource: "manual" }),
    });

    const preview = await callMcpTool(user._id, "preview_order", {
      address: resolvedAddress,
      ...(hasCoords
        ? {
            lat: liveLocation.lat,
            lng: liveLocation.lng,
            accuracyMeters: liveLocation.accuracyMeters,
            locationSource: "gps",
          }
        : { locationSource: "manual" }),
      paymentMethod,
    });

    res.json({
      cart: selected?.cart,
      preview,
      toolsCalled: ["mcp:select_dishes", "mcp:set_delivery_location", "mcp:preview_order"],
    });
  } catch (err) {
    res.status(400).json({ error: err.message || "Preview failed" });
  }
});

// 3. Confirm order -> mcp.js (place_order with location) -> live banner
app.post("/api/agent/confirm", async (req, res) => {
  try {
    const {
      confirmationId,
      liveLocation = null,
      address = "",
      paymentMethod = "COD",
      acknowledgeOver2000 = true,
    } = req.body || {};

    if (!confirmationId) {
      return res.status(400).json({ error: "confirmationId is required" });
    }

    const user = await getOrCreateAgentUser();
    let activeConfirmationId = String(confirmationId);
    const hasCoords =
      typeof liveLocation?.lat === "number" && typeof liveLocation?.lng === "number";
    const resolvedAddress = String(liveLocation?.address || address || user.address || "").trim();

    if (hasCoords || resolvedAddress) {
      const locRes = await callMcpTool(user._id, "set_delivery_location", {
        confirmationId: activeConfirmationId,
        ...(resolvedAddress ? { address: resolvedAddress } : {}),
        ...(hasCoords
          ? {
              lat: liveLocation.lat,
              lng: liveLocation.lng,
              accuracyMeters: liveLocation.accuracyMeters,
              locationSource: "gps",
            }
          : {}),
      });
      if (locRes?.confirmationId) activeConfirmationId = locRes.confirmationId;
    }

    const placed = await callMcpTool(user._id, "place_order", {
      confirmationId: activeConfirmationId,
      acknowledged: true,
      addressConfirmed: true,
      ...(resolvedAddress ? { address: resolvedAddress } : {}),
      ...(hasCoords
        ? {
            lat: liveLocation.lat,
            lng: liveLocation.lng,
            accuracyMeters: liveLocation.accuracyMeters,
            locationSource: "gps",
          }
        : {}),
      paymentMethod,
      acknowledgeOver2000: Boolean(acknowledgeOver2000),
      source: "gemini",
    });

    const orderDoc =
      placed?.orderId && mongoose.Types.ObjectId.isValid(placed.orderId)
        ? await Order.findById(placed.orderId).lean()
        : null;
    const order = orderDoc || placed;

    res.json({
      order,
      liveBanner: {
        active: true,
        orderId: String(order._id || placed.orderId),
        orderNumber: order.orderId || placed.orderNumber,
        status: placed.status || order.status || "PLACED",
        etaMinutes: placed.etaMinutes || order.etaMinutes || 28,
        address: placed.address || order.address,
        deliveryLocation: placed.deliveryLocation || order.deliveryLocation || null,
        total: placed.total ?? order.total,
      },
      toolsCalled: ["mcp:place_order"],
    });
  } catch (err) {
    res.status(400).json({ error: err.message || "Confirm failed" });
  }
});

// 4. Live Banner endpoints (Polling + SSE + Cancel)
app.get("/api/orders/active", async (_req, res) => {
  const user = await getOrCreateAgentUser();
  const order = await Order.findOne({
    userId: String(user._id),
    status: { $nin: ["DELIVERED", "CANCELLED"] },
  })
    .sort({ createdAt: -1 })
    .lean();
  res.json({ order: order || null });
});

app.get("/api/orders/stream", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const user = await getOrCreateAgentUser();
  const push = async () => {
    const order = await Order.findOne({
      userId: String(user._id),
      status: { $nin: ["DELIVERED", "CANCELLED"] },
    })
      .sort({ createdAt: -1 })
      .lean();
    res.write(`data: ${JSON.stringify({ order: order || null })}\n\n`);
  };

  await push();
  const timer = setInterval(push, 4000);
  req.on("close", () => {
    clearInterval(timer);
    res.end();
  });
});

app.get("/api/orders/:id", async (req, res) => {
  const user = await getOrCreateAgentUser();
  const key = String(req.params.id || "");
  const query = mongoose.Types.ObjectId.isValid(key)
    ? { _id: key, userId: String(user._id) }
    : { orderId: key, userId: String(user._id) };
  const order = await Order.findOne(query).lean();
  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json({ order });
});

app.post("/api/agent/cancel", async (req, res) => {
  try {
    const orderId = String(req.body?.orderId || "").trim();
    if (!orderId) return res.status(400).json({ error: "orderId is required" });
    const user = await getOrCreateAgentUser();
    const cancelled = await callMcpTool(user._id, "cancel_order", { orderId });
    res.json({ cancelled });
  } catch (err) {
    res.status(400).json({ error: err.message || "Cancel failed" });
  }
});

app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err, _req, res, _next) => {
  console.error("Unhandled Express error:", err);
  const isCors = String(err?.message || "").startsWith("Origin not allowed by CORS");
  res.status(isCors ? 403 : 500).json({ error: err?.message || "Internal server error" });
});

async function start() {
  await connectDB();
  startOrderSimulator(Order);
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Simple Gemini + MCP server1 running on :${PORT} (no auth token required)`);
  });
}

start().catch((err) => {
  console.error("Failed to start server1.js:", err);
  process.exit(1);
});
