import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { ResetPasswordForm } from "@/components/auth/auth-forms";
import { resetPasswordAction } from "../actions";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  if (!token || error) {
    return (
      <>
        <h1 className="text-3xl font-semibold">This link has expired</h1>
        <Alert tone="warning">The link is no longer valid or was already used.</Alert>
        <Link href="/forgot-password" className="font-medium text-primary underline underline-offset-4">
          Ask for a new link
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 className="text-3xl font-semibold">Choose a new password</h1>
      <ResetPasswordForm action={resetPasswordAction} token={token} />
    </>
  );
}
