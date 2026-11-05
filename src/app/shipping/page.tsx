import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/public/legal-page";
import { BUSINESS } from "@/lib/business";

export const metadata: Metadata = {
  title: "Delivery policy",
  description:
    "Kaleva is an online service. Nothing is shipped. Access starts as soon as payment is confirmed.",
};

/** The shipping and delivery policy. Kaleva sells software access, so this says plainly that nothing is shipped. */
export default function ShippingPage() {
  return (
    <LegalPage
      title="Delivery policy"
      intro="Last updated 5 November 2026. Kaleva is an online service, so there is nothing to ship."
    >
      <LegalSection id="digital" title="What you receive">
        <p>
          You buy access to Kaleva for your outlet for a number of days. It is delivered online. We
          send no physical goods and charge no shipping.
        </p>
      </LegalSection>
      <LegalSection id="start" title="When access starts">
        <p>
          Access starts as soon as your payment is confirmed. You will see the new end date on your
          subscription page.
        </p>
      </LegalSection>
      <LegalSection id="late" title="If access does not start">
        <p>
          If money was taken and your outlet did not get access, email{" "}
          <a href={`mailto:${BUSINESS.email}`} className="underline underline-offset-4">
            {BUSINESS.email}
          </a>
          . We will fix it or refund you, as set out in the refund policy.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
