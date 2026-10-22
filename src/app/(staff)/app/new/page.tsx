import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CreateRestaurantForm } from "@/components/staff/restaurant-forms";
import { Logo } from "@/components/shared/logo";
import { resolveStaffRequest } from "@/modules/access";
import { createRestaurantAction } from "../actions";

export const metadata: Metadata = { title: "Create your restaurant" };
export const dynamic = "force-dynamic";

export default async function NewRestaurantPage() {
  const req = await resolveStaffRequest();
  if (!req) redirect("/sign-in");
  return (
    <main id="content" className="mx-auto flex min-h-dvh w-full max-w-100 flex-col gap-6 px-4 py-10">
      <Logo />
      <h1 className="text-3xl font-semibold">Create your restaurant</h1>
      <p className="text-text-muted">Start with the name guests will know. You can add outlets, tables and a menu next.</p>
      <CreateRestaurantForm action={createRestaurantAction} />
    </main>
  );
}
