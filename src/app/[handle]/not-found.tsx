import Link from "next/link";
import { Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPage } from "@/components/shared/public-hero";

/** A page that is off, or never existed, says the same thing (UX_4.3.4). */
export default function RestaurantNotFound() {
  return (
    <StatusPage
      icon={Store}
      title="We could not find that restaurant."
      action={
        <Button asChild shape="pill">
          <Link href="/">Go to Kaleva</Link>
        </Button>
      }
    >
      <p>Check the address, or ask the restaurant for their link.</p>
    </StatusPage>
  );
}
