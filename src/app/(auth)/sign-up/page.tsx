import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "@/components/auth/auth-forms";
import { GoogleButton, OrDivider } from "@/components/auth/google-button";
import { googleSignInEnabled } from "@/modules/identity";
import { googleAction, signUpAction } from "../actions";

export const metadata: Metadata = { title: "Create account" };

export default function SignUpPage() {
  const google = googleSignInEnabled();
  return (
    <>
      <h1 className="text-3xl font-semibold">Create your Kaleva account</h1>
      {google ? (
        <>
          <GoogleButton action={googleAction} />
          <OrDivider />
        </>
      ) : null}
      <SignUpForm action={signUpAction} />
      <p className="text-center text-text-muted">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-primary underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </>
  );
}
