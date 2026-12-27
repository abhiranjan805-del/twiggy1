import "dotenv/config";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { connectDB } from "./db.js";

const Restaurant = mongoose.model(
  "Restaurant",
  new mongoose.Schema({}, { strict: false, collection: "restaurants" })
);
const Dish = mongoose.model(
  "Dish",
  new mongoose.Schema({}, { strict: false, collection: "dishes" })
);

function readJson(file) {
  const full = path.resolve("data", file);
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

async function run() {
  await connectDB();
  const restaurants = readJson("restaurants.json");
  const dishes = readJson("dishes.json");

  for (const r of restaurants) {
    const key = r.id || r.restaurant_id || r.name;
    await Restaurant.updateOne(
      { externalId: String(key) },
      {
        $set: {
          externalId: String(key),
          name: r.name,
          city: r.city || "Patna",
          cuisines: Array.isArray(r.cuisines)
            ? r.cuisines
            : String(r.cuisine || "Multi-cuisine")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
          rating: Number(r.rating ?? 4.2),
          prepTime: Number(r.prep_time_min ?? r.prepTime ?? 20),
          distanceKm: Number(r.distance_km ?? 3),
          etaMinutes: Number(r.prep_time_min ?? 20) + Math.round(Number(r.distance_km ?? 3) * 3),
          isOpen: r.is_open === false ? false : true,
          description: r.description || "",
          image: r.image || "",
        },
      },
      { upsert: true }
    );
  }

  for (const d of dishes) {
    const key = d.id || d.dish_id || `${d.restaurant_id}-${d.name}`;
    const restKey = String(d.restaurant_id || d.restaurantId || "");
    const diet = String(d.diet || (d.is_veg === false ? "nonveg" : "veg")).toLowerCase();
    const allergens = Array.isArray(d.allergens)
      ? d.allergens.map((a) => String(a).toLowerCase().trim())
      : String(d.allergens || "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);

    await Dish.updateOne(
      { externalId: String(key) },
      {
        $set: {
          externalId: String(key),
          restaurantExternalId: restKey,
          name: d.name,
          price: Number(d.price ?? 199),
          diet,
          isVeg: diet !== "nonveg",
          isJain: Boolean(d.jain_friendly ?? d.isJain ?? diet === "jain"),
          spiceLevel: d.spice_level || d.spiceLevel || "medium",
          allergens,
          ingredientsText: String(d.ingredients || d.description || "").toLowerCase(),
          prepTime: Number(d.prep_time_min ?? 15),
          rating: Number(d.rating ?? 4.2),
        },
      },
      { upsert: true }
    );
  }

  console.log(`Seeded ${restaurants.length} restaurants and ${dishes.length} dishes.`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
