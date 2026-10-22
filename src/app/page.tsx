import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/shared/logo";

/** A simple entry for now. The full landing page is built in Phase 4. */
export default function Home() {
  return (
    <main id="content" className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-6 px-4 py-12">
      <Logo />
      <h1 className="text-4xl font-semibold">Run your restaurant from the table to the till</h1>
      <p className="max-w-prose text-lg text-text-muted">
        Guests scan a code and order from their phones. Your kitchen, your service team and your cashier see it at once.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild size="lg">
          <Link href="/sign-in">Sign in</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/sign-up">Create your restaurant</Link>
        </Button>
      </div>
    </main>
  );
}
