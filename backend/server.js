import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import crypto from "crypto";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { connectDB } from "./db.js";
import { startOrderSimulator } from "./simulator.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, ".env") });

mongoose.set("strictQuery", true);

const cleanEnv = (v, fallback = "") =>
  String(v ?? fallback).trim().replace(/^["']|["']$/g, "");

const PORT = Number(cleanEnv(process.env.PORT, "4000")) || 4000;
const getJwtSecret = () => cleanEnv(process.env.JWT_SECRET, "dev-secret-change-me");
const FRONTEND_URL = cleanEnv(process.env.FRONTEND_URL, "https://twiggy-urxm.onrender.com");
const BACKEND_URL = cleanEnv(process.env.BACKEND_URL, `http://127.0.0.1:${PORT}`);

const DEFAULT_ALLOWED_ORIGINS = [
  "https://twiggy-urxm.onrender.com",
  "https://twiggy-app.vercel.app",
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
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "4mb" }));

function generateOrderId() {
  return `ORD-${Date.now()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

function toSafeUser(userDoc) {
  if (!userDoc) return null;
  const obj = typeof userDoc.toObject === "function" ? userDoc.toObject() : { ...userDoc };
  delete obj.passwordHash;
  return obj;
}

function resolveAddress(user, liveLocation, fallbackAddress = "") {
  return (
    liveLocation?.address ||
    fallbackAddress ||
    user?.address ||
    user?.profile?.city ||
    "Patna, IN"
  );
}

const UserSchema = new mongoose.Schema(
  {
    name: String,
    email: { type: String, unique: true, sparse: true },
    passwordHash: String,
    googleId: String,
    avatar: String,
    phone: { type: String, default: "" },
    address: { type: String, default: "Patna, IN" },
    profile: {
      diet: { type: String, default: "veg" },
      allergens: { type: [String], default: [] },
      city: { type: String, default: "Patna" },
      budget: { type: Number, default: 500 },
    },
    cart: {
      restaurantId: String,
      restaurantName: String,
      items: { type: Array, default: [] },
    },
    isEvalUser: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const RestaurantSchema = new mongoose.Schema({}, { strict: false, collection: "restaurants" });
const DishSchema = new mongoose.Schema({}, { strict: false, collection: "dishes" });

const OrderSchema = new mongoose.Schema(
  {
    orderId: {
      type: String,
      unique: true,
      sparse: true,
      default: generateOrderId,
    },
    userId: String,
    restaurantId: String,
    restaurantName: String,
    items: Array,
    total: Number,
    address: String,
    location: String,
    deliveryLocation: { type: Object, default: null },
    houseName: String,
    flatNumber: String,
    houseNumber: String,
    streetName: String,
    pinCode: String,
    deliveryDetails: { type: Object, default: null },
    receiverName: String,
    phone: String,
    paymentMethod: { type: String, default: "COD" },
    status: { type: String, default: "PLACED" },
    etaMinutes: { type: Number, default: 28 },
    placedAt: { type: Number, default: () => Date.now() },
    expiresAt: { type: Number, default: () => Date.now() + 28 * 60 * 1000 },
    source: { type: String, default: "web" },
    refundStatus: String,
  },
  { timestamps: true }
);

const User = mongoose.models.User || mongoose.model("User", UserSchema);
const Restaurant = mongoose.models.Restaurant || mongoose.model("Restaurant", RestaurantSchema);
const Dish = mongoose.models.Dish || mongoose.model("Dish", DishSchema);
const Order = mongoose.models.Order || mongoose.model("Order", OrderSchema);

function signToken(user) {
  return jwt.sign({ sub: String(user._id), email: user.email || "" }, getJwtSecret(), {
    expiresIn: "7d",
  });
}

async function getUserFromReq(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  try {
    const payload = jwt.verify(token, getJwtSecret());
    return await User.findById(payload.sub);
  } catch {
    return null;
  }
}

async function requireAuth(req, res, next) {
  try {
    const user = await getUserFromReq(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });
    req.user = user;
    next();
  } catch (err) {
    console.error("Auth middleware error:", err);
    res.status(500).json({ error: "Authentication service error" });
  }
}

// Health
app.get("/health", (_req, res) =>
  res.json({
    ok: true,
    service: "twiggy-backend",
    dbState: mongoose.connection.readyState,
  })
);

// Auth routes
app.post("/api/auth/signup", async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: "Email & password required" });
    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) return res.status(409).json({ error: "Email already registered" });

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await User.create({
      name: name || normalizedEmail.split("@")[0],
      email: normalizedEmail,
      passwordHash,
    });
    res.status(201).json({ token: signToken(user), user: toSafeUser(user) });
  } catch (err) {
    console.error("POST /api/auth/signup failed:", err);
    res.status(500).json({ error: "Could not register account" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail = String(email || "").toLowerCase().trim();
    if (!normalizedEmail || !password) {
      return res.status(400).json({ error: "Email & password required" });
    }
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) return res.status(401).json({ error: "Invalid credentials" });
    if (!user.passwordHash && user.googleId) {
      return res.status(400).json({
        error: "This email is linked to Google Sign-In. Continue with Google or set a password.",
        code: "GOOGLE_ONLY_ACCOUNT",
      });
    }
    if (!user.passwordHash) return res.status(401).json({ error: "Invalid credentials" });

    const ok = await bcrypt.compare(String(password), user.passwordHash);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });

    res.json({ token: signToken(user), user: toSafeUser(user) });
  } catch (err) {
    console.error("POST /api/auth/login failed:", err);
    res.status(500).json({ error: "Login failed due to server error" });
  }
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: toSafeUser(req.user) });
});

app.patch("/api/auth/avatar", requireAuth, async (req, res) => {
  try {
    req.user.avatar = req.body?.avatar || "";
    await req.user.save();
    res.json({ user: toSafeUser(req.user) });
  } catch (err) {
    console.error("PATCH /api/auth/avatar failed:", err);
    res.status(500).json({ error: "Could not update avatar" });
  }
});

app.patch("/api/auth/profile", requireAuth, async (req, res) => {
  try {
    const { name, phone, address, profile } = req.body || {};
    if (typeof name === "string" && name.trim()) req.user.name = name.trim();
    if (typeof phone === "string") req.user.phone = phone.trim();
    if (typeof address === "string" && address.trim()) req.user.address = address.trim();
    if (profile && typeof profile === "object") {
      req.user.profile = {
        diet: profile.diet ?? req.user.profile?.diet ?? "veg",
        allergens: Array.isArray(profile.allergens)
          ? profile.allergens
          : req.user.profile?.allergens || [],
        city: profile.city ?? req.user.profile?.city ?? "Patna",
        budget: Number(profile.budget ?? req.user.profile?.budget ?? 500),
      };
    }
    await req.user.save();
    res.json({ user: toSafeUser(req.user) });
  } catch (err) {
    console.error("PATCH /api/auth/profile failed:", err);
    res.status(500).json({ error: "Could not update profile" });
  }
});

app.get("/api/auth/google", (_req, res) => {
  const clientId = cleanEnv(process.env.GOOGLE_CLIENT_ID);
  const redirectUri =
    cleanEnv(process.env.GOOGLE_CALLBACK_URL) || `${BACKEND_URL}/api/auth/google/callback`;
  if (!clientId) return res.status(501).json({ error: "GOOGLE_CLIENT_ID not configured" });
  const url =
    "https://accounts.google.com/o/oauth2/v2/auth?" +
    new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      access_type: "offline",
      prompt: "consent",
    });
  res.redirect(url);
});

app.get("/api/auth/google/callback", async (req, res) => {
  try {
    const redirectUri =
      cleanEnv(process.env.GOOGLE_CALLBACK_URL) || `${BACKEND_URL}/api/auth/google/callback`;
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(req.query.code || ""),
        client_id: cleanEnv(process.env.GOOGLE_CLIENT_ID),
        client_secret: cleanEnv(process.env.GOOGLE_CLIENT_SECRET),
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenJson = await tokenRes.json();
    if (!tokenJson.access_token) {
      throw new Error(tokenJson.error_description || tokenJson.error || "Google token exchange failed");
    }

    const infoRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const profile = await infoRes.json();

    const email = String(profile.email || "").toLowerCase();
    let user = email ? await User.findOne({ email }) : null;
    if (!user) {
      user = await User.create({
        name: profile.name || "Google User",
        email,
        googleId: profile.sub,
        avatar: profile.picture || "",
      });
    } else {
      let dirty = false;
      if (!user.googleId && profile.sub) {
        user.googleId = profile.sub;
        dirty = true;
      }
      if (!user.avatar && profile.picture) {
        user.avatar = profile.picture;
        dirty = true;
      }
      if (dirty) await user.save();
    }

    res.redirect(`${FRONTEND_URL}?token=${encodeURIComponent(signToken(user))}`);
  } catch (err) {
    res.redirect(`${FRONTEND_URL}?authError=${encodeURIComponent(err?.message || "OAuth failed")}`);
  }
});

app.post("/api/eval/token", async (req, res) => {
  try {
    const { diet = "veg", allergens = [], city = "Patna", budget = 500 } = req.body || {};
    const id = crypto.randomUUID();
    const user = await User.create({
      name: `Eval User ${id.slice(0, 6)}`,
      email: `eval-${id}@twiggy.local`,
      address: `${city}, IN`,
      isEvalUser: true,
      profile: {
        diet,
        allergens: Array.isArray(allergens) ? allergens : [],
        city,
        budget: Number(budget) || 500,
      },
    });
    res.status(201).json({ token: signToken(user), userId: String(user._id) });
  } catch (err) {
    console.error("POST /api/eval/token failed:", err);
    res.status(500).json({ error: "Could not issue eval token" });
  }
});

// Restaurants & menus
app.get("/api/restaurants", async (req, res) => {
  try {
    const { city, q, diet } = req.query;
    const filter = {};
    if (city && String(city).toLowerCase() !== "all") {
      filter.city = new RegExp(String(city).trim(), "i");
    }
    if (q && String(q).trim()) {
      const rx = new RegExp(String(q).trim(), "i");
      filter.$or = [{ name: rx }, { cuisines: rx }];
    }

    let rows = await Restaurant.find(filter).limit(120).lean();
    if (rows.length === 0 && city && !q) rows = await Restaurant.find({}).limit(40).lean();
    if (!diet || diet === "all") return res.json({ restaurants: rows });

    const ids = rows.map((r) => String(r.externalId || r._id));
    const matchingDishes = await Dish.find({
      restaurantExternalId: { $in: ids },
      ...(diet === "veg" ? { isVeg: true } : {}),
      ...(diet === "nonveg" ? { diet: "nonveg" } : {}),
      ...(diet === "jain" ? { isJain: true } : {}),
    }).distinct("restaurantExternalId");

    const set = new Set(matchingDishes.map(String));
    res.json({ restaurants: rows.filter((r) => set.has(String(r.externalId || r._id))) });
  } catch (err) {
    console.error("GET /api/restaurants failed:", err);
    res.status(500).json({ error: "Could not load restaurants" });
  }
});

app.get("/api/restaurants/:id/menu", async (req, res) => {
  try {
    const rest =
      (mongoose.Types.ObjectId.isValid(req.params.id) &&
        (await Restaurant.findById(req.params.id).lean())) ||
      (await Restaurant.findOne({ externalId: req.params.id }).lean());

    if (!rest) return res.status(404).json({ error: "Restaurant not found" });
    const key = String(rest.externalId || rest._id);
    const dishes = await Dish.find({ restaurantExternalId: key }).lean();
    res.json({ restaurant: rest, dishes });
  } catch (err) {
    console.error("GET /api/restaurants/:id/menu failed:", err);
    res.status(500).json({ error: "Could not load menu" });
  }
});

// Orders
app.get("/api/orders/active", requireAuth, async (req, res) => {
  try {
    const order = await Order.findOne({
      userId: String(req.user._id),
      status: { $nin: ["DELIVERED", "CANCELLED"] },
    })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ order: order || null });
  } catch (err) {
    console.error("GET /api/orders/active failed:", err);
    res.status(500).json({ error: "Could not load active order" });
  }
});

app.get("/api/orders/me", requireAuth, async (req, res) => {
  try {
    const orders = await Order.find({ userId: String(req.user._id) })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ orders });
  } catch (err) {
    console.error("GET /api/orders/me failed:", err);
    res.status(500).json({ error: "Could not load orders" });
  }
});

app.get("/api/orders/:id", async (req, res) => {
  try {
    const lookup = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { _id: req.params.id }
      : { orderId: req.params.id };
    const order = await Order.findOne(lookup).lean();
    if (!order) return res.status(404).json({ error: "Order not found" });
    res.json({ order });
  } catch (err) {
    console.error("GET /api/orders/:id failed:", err);
    res.status(500).json({ error: "Could not load order" });
  }
});

app.post("/api/orders", requireAuth, async (req, res) => {
  try {
    const {
      orderId,
      address,
      location,
      deliveryLocation,
      houseName,
      flatNumber,
      houseNumber,
      streetName,
      pinCode,
      deliveryDetails,
      receiverName,
      phone,
      paymentMethod = "COD",
      cart,
      items,
      restaurantId: bodyRestaurantId,
      restaurantName: bodyRestaurantName,
      total,
      source = "web",
    } = req.body || {};

    const normalizedItems = Array.isArray(items)
      ? items
      : Array.isArray(cart?.items)
        ? cart.items
        : Array.isArray(cart)
          ? cart
          : [];

    const restId = String(
      bodyRestaurantId ||
        cart?.restaurantId ||
        normalizedItems[0]?.restaurantId ||
        normalizedItems[0]?.restaurantExternalId ||
        ""
    );

    const rest =
      (restId &&
        mongoose.Types.ObjectId.isValid(restId) &&
        (await Restaurant.findById(restId).lean())) ||
      (restId && (await Restaurant.findOne({ externalId: restId }).lean()));

    if (rest && rest.isOpen === false) {
      return res.status(400).json({ error: "Restaurant is currently closed" });
    }

    const computedTotal =
      total !== undefined && total !== null
        ? Number(total)
        : normalizedItems.reduce(
            (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 1),
            0
          );

    const etaMinutes = Number(rest?.etaMinutes || 28);
    const placedAt = Date.now();
    const resolvedAddress = resolveAddress(
      req.user,
      deliveryLocation,
      address || deliveryDetails?.address
    );

    const order = await Order.create({
      orderId: orderId || generateOrderId(),
      userId: String(req.user._id),
      restaurantId: restId,
      restaurantName: bodyRestaurantName || cart?.restaurantName || rest?.name || "Twiggy Kitchen",
      items: normalizedItems,
      total: Number.isFinite(computedTotal) ? computedTotal : 0,
      address: resolvedAddress,
      location: location || req.user.profile?.city || "Patna, IN",
      deliveryLocation: deliveryLocation || {
        address: resolvedAddress,
        lat: null,
        lng: null,
        locationSource: source,
      },
      houseName: houseName || deliveryDetails?.houseName || "",
      flatNumber: flatNumber || deliveryDetails?.flatNumber || houseNumber || "",
      houseNumber: houseNumber || flatNumber || "",
      streetName: streetName || deliveryDetails?.streetName || "",
      pinCode: pinCode || deliveryDetails?.pinCode || "",
      deliveryDetails: deliveryDetails || null,
      receiverName: receiverName || deliveryDetails?.receiverName || req.user.name || "Customer",
      phone: phone || deliveryDetails?.receiverPhone || req.user.phone || "",
      paymentMethod,
      status: "PLACED",
      etaMinutes,
      placedAt,
      expiresAt: placedAt + Math.max(1, etaMinutes) * 60 * 1000,
      source,
    });

    req.user.cart = { restaurantId: "", restaurantName: "", items: [] };
    await req.user.save();
    res.status(201).json({ order });
  } catch (err) {
    console.error("POST /api/orders failed:", err);
    res.status(500).json({ error: err?.message || "Could not place order" });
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

async function startServer() {
  await connectDB();
  try {
    await Order.syncIndexes();
  } catch (err) {
    console.warn("Order index sync note:", err?.message || err);
  }
  startOrderSimulator(Order);
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Twiggy backend running on 0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start backend:", err);
  process.exit(1);
});
