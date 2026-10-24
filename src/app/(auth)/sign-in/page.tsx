import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { GoogleButton, OrDivider } from "@/components/auth/google-button";
import { SignInForm } from "@/components/auth/sign-in-form";
import { googleSignInEnabled } from "@/modules/identity";
import { googleAction, signInAction } from "../actions";

export const metadata: Metadata = { title: "Sign in" };

/** What to say when Google sends the person back with a problem. The codes are Better Auth's. */
function googleProblem(error: string | undefined): string | null {
  if (!error) return null;
  if (error === "unable_to_link_account" || error === "account_not_linked") {
    return "That email already has a Kaleva account. Sign in with your email and password instead.";
  }
  if (error === "access_denied") return "Google sign-in was cancelled. You can try again.";
  return "We could not sign you in with Google. Try again, or use your email and password.";
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string; error?: string }>;
}) {
  const { next, reset, error } = await searchParams;
  const google = googleSignInEnabled();
  const problem = google ? googleProblem(error) : null;
  return (
    <>
      <h1 className="text-3xl font-semibold">Sign in to Kaleva</h1>
      {reset ? <Alert tone="success">Your password is changed. Sign in with the new one.</Alert> : null}
      {problem ? <Alert tone="danger">{problem}</Alert> : null}
      {google ? (
        <>
          <GoogleButton action={googleAction} {...(next ? { next } : {})} />
          <OrDivider />
        </>
      ) : null}
      <SignInForm action={signInAction} {...(next ? { next } : {})} />
      <p className="text-center text-text-muted">
        New to Kaleva?{" "}
        <Link href="/sign-up" className="font-medium text-primary underline underline-offset-4">
          Create an account
        </Link>
      </p>
    </>
  );
}
