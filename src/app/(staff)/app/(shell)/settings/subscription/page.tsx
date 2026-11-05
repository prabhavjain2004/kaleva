import { redirect } from "next/navigation";

/** The plan and subscription screen moved to its own page, "Your plan". This keeps old links, bookmarks and emails working. */
export default function SubscriptionSettingsPage(): never {
  redirect("/app/plan");
}
