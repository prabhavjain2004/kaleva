import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { SignInForm } from "@/components/auth/sign-in-form";
import { signInAction } from "../actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const { next, reset } = await searchParams;
  return (
    <>
      <h1 className="text-3xl font-semibold">Sign in to Kaleva</h1>
      {reset ? <Alert tone="success">Your password is changed. Sign in with the new one.</Alert> : null}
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
