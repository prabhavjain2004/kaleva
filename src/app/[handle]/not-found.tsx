import Link from "next/link";
import { Button } from "@/components/ui/button";

/** A page that is off, or never existed, says the same thing (UX_4.3.4). */
export default function RestaurantNotFound() {
  return (
    <main id="content" className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold">We could not find that restaurant.</h1>
      <p className="text-text-muted">Check the address, or ask the restaurant for their link.</p>
      <Button asChild>
        <Link href="/">Go to Kaleva</Link>
      </Button>
    </main>
  );
}
