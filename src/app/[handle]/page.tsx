import type { Metadata } from "next";
import { RestaurantRoute, restaurantMetadata } from "@/components/public/restaurant-route";

type Params = { handle: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  return restaurantMetadata((await params).handle, null);
}

/** A restaurant's public page (PRD_4.3). Cached and rebuilt when its menu or page settings change. */
export default async function RestaurantHandlePage({ params }: { params: Promise<Params> }) {
  return <RestaurantRoute handle={(await params).handle} />;
}
