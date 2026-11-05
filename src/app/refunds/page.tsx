import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/public/legal-page";
import { BUSINESS } from "@/lib/business";

export const metadata: Metadata = {
  title: "Refund and cancellation policy",
  description: "How to cancel a Kaleva subscription and when a payment is refunded.",
};

/** The refund and cancellation policy for Kaleva plan payments. It needs a legal review before real restaurants pay. */
export default function RefundsPage() {
  return (
    <LegalPage
      title="Refund and cancellation policy"
      intro="Last updated 5 November 2026. This covers what restaurants pay Kaleva for a subscription or add-on."
    >
      <LegalSection id="scope" title="What this covers">
        <p>
          A restaurant pays {BUSINESS.legalName} for Kaleva for each outlet, for a number of days it
          chooses. This page explains cancelling and refunds for those payments. What a guest pays a
          restaurant for food is between the guest and the restaurant.
        </p>
      </LegalSection>
      <LegalSection id="cancel" title="Cancelling">
        <p>
          You can stop using Kaleva at any time. If you pay once, you are not charged again unless
          you choose to buy another period. If you choose autopay, we charge every 30 days until you
          stop it, and you can stop it at any time under Your plan. Stopping autopay means no further
          charges. After you cancel, your outlet keeps working until the end of the period you
          already paid for.
        </p>
      </LegalSection>
      <LegalSection id="refund" title="Refunds">
        <p>
          Once a paid period has started, we do not refund the days in it, including days you did
          not use.
        </p>
        <p>We do refund in full when:</p>
        <ul className="list-disc pl-6">
          <li>you were charged more than once for the same purchase,</li>
          <li>an autopay charge was taken after you had already stopped autopay,</li>
          <li>money was taken but the period did not start on your outlet, or</li>
          <li>we charged an amount different from the one shown at checkout.</li>
        </ul>
      </LegalSection>
      <LegalSection id="how" title="How to ask for a refund">
        <p>
          Email{" "}
          <a href={`mailto:${BUSINESS.email}`} className="underline underline-offset-4">
            {BUSINESS.email}
          </a>{" "}
          from the address on your account. Tell us the outlet, the date and the amount. We reply
          within 3 working days.
        </p>
      </LegalSection>
      <LegalSection id="time" title="How long a refund takes">
        <p>
          An approved refund goes back to the card, UPI or bank account you paid from. It usually
          reaches you in 5 to 7 working days after we approve it. Your bank may take a little longer
          to show it.
        </p>
      </LegalSection>
      <LegalSection id="more" title="Questions">
        <p>
          See the{" "}
          <Link href="/pricing" className="underline underline-offset-4">
            prices
          </Link>{" "}
          or{" "}
          <Link href="/contact" className="underline underline-offset-4">
            contact us
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
