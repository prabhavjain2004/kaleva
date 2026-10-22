import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { ResendEmail } from "@/components/auth/auth-forms";
import { resendVerificationAction } from "../actions";

export const metadata: Metadata = { title: "Check your email", robots: { index: false } };

export default async function CheckEmailPage({ searchParams }: { searchParams: Promise<{ email?: string; resent?: string }> }) {
  const { email = "", resent } = await searchParams;
  return (
    <>
      <MailCheck className="size-10 text-primary" aria-hidden="true" />
      <h1 className="text-3xl font-semibold">Check your email</h1>
      <p>
        We sent a link to <strong className="break-all">{email || "your email address"}</strong>. Open it to finish creating your account.
      </p>
      <ResendEmail action={resendVerificationAction} email={email} startsLocked={Boolean(resent) || true} />
      <p className="text-center text-sm">
        <Link href="/sign-up" className="text-primary underline underline-offset-4">
          Use a different email
        </Link>
      </p>
    </>
  );
}
