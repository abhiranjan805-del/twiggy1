import { Suspense } from "react";
import RestaurantClient from "./RestaurantClient";

async function RestaurantLoader({ params }) {
  const { id } = await params;
  return <RestaurantClient id={id} />;
}

export default function RestaurantPage({ params }) {
  return (
    <Suspense fallback={<div className="p-6">Loading restaurant...</div>}>
      <RestaurantLoader params={params} />
    </Suspense>
  );
}
