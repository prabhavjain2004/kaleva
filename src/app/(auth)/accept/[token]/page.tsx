import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Alert } from "@/components/ui/alert";
import { AcceptInvitationForm, AcceptExistingForm } from "@/components/auth/accept-forms";
import { GoogleButton, OrDivider } from "@/components/auth/google-button";
import { getStaffSessionFromHeaders, googleSignInEnabled } from "@/modules/identity";
import { previewInvitation } from "@/modules/access";
import { isAppError } from "@/lib/errors";
import { googleAction } from "../../actions";
import { acceptExistingAction, acceptNewAccountAction } from "./actions";

export const metadata: Metadata = { title: "Accept invitation", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** The accept page (UX_1.5.3): the restaurant, who invited the person, and what they will be able to do. */
export default async function AcceptPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const preview = await previewInvitation(token).catch((e: unknown) => {
    if (isAppError(e)) return null;
    throw e;
  });
  if (!preview) {
    return (
      <>
        <h1 className="text-3xl font-semibold">This invitation has expired</h1>
        <Alert tone="warning">The link was already used, cancelled or is older than 3 days. Ask the person who invited you to send a new one.</Alert>
        <Link href="/sign-in" className="font-medium text-primary underline underline-offset-4">
          Go to sign in
        </Link>
      </>
    );
  }
  const session = await getStaffSessionFromHeaders(await headers());
  const signedInAsInvited = session?.user.email.toLowerCase() === preview.email.toLowerCase();
  return (
    <>
      <h1 className="text-3xl font-semibold">Join {preview.restaurant}</h1>
      <p>
        {preview.inviter ? `${preview.inviter} invited` : "You are invited"} <strong className="break-all">{preview.email}</strong> to join {preview.restaurant} as <strong>{preview.accessLevel}</strong>.
      </p>
      <section aria-labelledby="can-title" className="rounded-(--card-radius) border border-border bg-surface p-4">
        <h2 id="can-title" className="text-lg font-semibold">
          What you will be able to do
        </h2>
        <ul className="flex list-disc flex-col gap-1 pt-2 pl-5">
          {preview.can.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </section>
      {signedInAsInvited ? (
        <AcceptExistingForm action={acceptExistingAction} token={token} />
      ) : session ? (
        <Alert tone="warning" title="Signed in with a different email">
          This invitation is for {preview.email}. Sign out, then open the link again.
        </Alert>
      ) : (
        <>
          {googleSignInEnabled() ? (
            <>
              {/* Signing in lands on /app, which accepts every invitation waiting for the Google address. */}
              <GoogleButton action={googleAction} next="/app" />
              <OrDivider />
            </>
          ) : null}
          <AcceptInvitationForm action={acceptNewAccountAction} token={token} email={preview.email} />
        </>
      )}
      {!session ? (
        <p className="text-center text-sm text-text-muted">
          Already have an account?{" "}
          <Link href={`/sign-in?next=${encodeURIComponent(`/accept/${token}`)}`} className="text-primary underline underline-offset-4">
            Sign in first
          </Link>
          , then open this link again.
        </p>
      ) : null}
    </>
  );
}
