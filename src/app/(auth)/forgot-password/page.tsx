import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/auth-forms";
import { forgotPasswordAction } from "../actions";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-3xl font-semibold">Reset your password</h1>
      <p className="text-text-muted">Enter your email and we will send you a link to choose a new password.</p>
      <ForgotPasswordForm action={forgotPasswordAction} />
    </>
  );
}
