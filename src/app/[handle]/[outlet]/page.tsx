import type { Metadata } from "next";
import { RestaurantRoute, restaurantMetadata } from "@/components/public/restaurant-route";

type Params = { handle: string; outlet: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { handle, outlet } = await params;
  return restaurantMetadata(handle, outlet);
}

/** One outlet's public page: its own menu, hours and address (Tech_4.3.4). */
export default async function OutletPage({ params }: { params: Promise<Params> }) {
  const { handle, outlet } = await params;
  return <RestaurantRoute handle={handle} outlet={outlet} />;
}
