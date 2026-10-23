import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { UnsubscribeForm } from "@/components/auth/unsubscribe-form";
import { readUnsubscribeToken } from "@/modules/mail";
import { unsubscribeAction } from "./actions";

export const metadata: Metadata = {
  title: "Stop emails",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

/** A page with a button, not a link that acts on its own, so a mail scanner opening the link changes nothing. */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = readUnsubscribeToken(token) !== null;
  if (!valid) {
    return (
      <>
        <h1 className="text-3xl font-semibold">This link has expired</h1>
        <Alert tone="warning">
          The link is not valid any more. You can change which emails you get from the sign-in screen of your restaurant.
        </Alert>
        <Link href="/sign-in" className="font-medium text-primary underline underline-offset-4">
          Go to sign in
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 className="text-3xl font-semibold">Stop these emails?</h1>
      <p>You will stop getting summaries and reminders for this restaurant. Emails about your account, billing and security still arrive.</p>
      <UnsubscribeForm action={unsubscribeAction} token={token} />
    </>
  );
}
