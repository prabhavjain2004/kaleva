import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/public/legal-page";
import { BUSINESS } from "@/lib/business";

export const metadata: Metadata = {
  title: "Contact us",
  description: "How to reach NexGen FC, the company behind Kaleva, by email, phone or post.",
};

export default function ContactPage() {
  return (
    <LegalPage
      title="Contact us"
      intro="Questions about Kaleva, your subscription or a payment? Write or call us."
    >
      <LegalSection id="details" title={BUSINESS.legalName}>
        <dl className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <dt className="font-medium">Email</dt>
          <dd>
            <a href={`mailto:${BUSINESS.email}`} className="underline underline-offset-4">
              {BUSINESS.email}
            </a>
          </dd>
          <dt className="font-medium">Phone</dt>
          <dd>
            <a href={BUSINESS.phoneHref} className="underline underline-offset-4">
              {BUSINESS.phone}
            </a>
          </dd>
          <dt className="font-medium">Address</dt>
          <dd>
            <address className="not-italic">
              {BUSINESS.addressLines.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </address>
          </dd>
          <dt className="font-medium">Website</dt>
          <dd>
            <a
              href={BUSINESS.website}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              {BUSINESS.websiteLabel}
            </a>
          </dd>
        </dl>
      </LegalSection>
      <LegalSection id="payments" title="About a payment">
        <p>
          For a payment or refund, email us from the address on your account and tell us the outlet,
          the date and the amount. We reply within 3 working days.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
