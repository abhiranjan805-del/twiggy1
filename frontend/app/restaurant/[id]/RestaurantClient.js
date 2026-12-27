"use client";

import { useEffect, useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "https://twiggy-api-qkyw.onrender.com";

export default function RestaurantClient({ id }) {
  const [restaurant, setRestaurant] = useState(null);
  const [dishes, setDishes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    let active = true;

    async function loadData() {
      setLoading(true);
      setError("");
      try {
        const [resInfo, resDishes] = await Promise.all([
          fetch(`${API_URL}/api/restaurants/${id}`, { cache: "no-store" }),
          fetch(`${API_URL}/api/restaurants/${id}/dishes`, { cache: "no-store" }),
        ]);

        if (!resInfo.ok) throw new Error("Restaurant fetch failed");

        const infoData = await resInfo.json();
        const dishesData = resDishes.ok ? await resDishes.json() : [];

        if (!active) return;
        setRestaurant(infoData.restaurant || infoData);
        setDishes(Array.isArray(dishesData) ? dishesData : dishesData.dishes || []);
      } catch (err) {
        if (active) setError(err.message || "Failed to load restaurant");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadData();
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) return <div className="p-6">Loading restaurant & dishes...</div>;
  if (error) return <div className="p-6 text-red-500">{error}</div>;

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold">{restaurant?.name}</h1>
      <div className="mt-4 space-y-2">
        {dishes.map((dish) => (
          <div key={dish._id || dish.id} className="border p-3 rounded">
            {dish.name}
          </div>
        ))}
      </div>
    </div>
  );
}
