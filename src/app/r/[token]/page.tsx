import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { Receipt } from "lucide-react";
import { LOCALE_COOKIE, parseLocale } from "@/lib/i18n";
import { clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { readReceiptToken, getReceiptViewData } from "@/modules/billing";
import { StatusPage } from "@/components/shared/public-hero";
import { CustomerReceiptView } from "@/components/public/customer-receipt";
import { LocaleProvider } from "@/components/public/locale-context";
import { FeedbackForm } from "@/components/public/feedback-form";
import { submitFeedbackAction } from "./actions";

/** Customer receipts are private expiring links: never indexed and never sent in referrer (Tech_6.6.3). */
export const metadata: Metadata = {
  title: "Receipt",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

function InvalidReceipt() {
  return (
    <StatusPage icon={Receipt} title="This receipt is unavailable.">
      <p>
        The link may have expired or is invalid. Please request a copy from the restaurant staff.
      </p>
    </StatusPage>
  );
}

export default async function CustomerReceiptPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  try {
    await enforceRateLimit(RULES.scan, clientIp(await headers()) ?? "unknown");
  } catch {
    return <InvalidReceipt />;
  }

  const payload = readReceiptToken(token);
  if (!payload) {
    return <InvalidReceipt />;
  }

  let receipt: Awaited<ReturnType<typeof getReceiptViewData>>;
  try {
    receipt = await getReceiptViewData(payload.billId, payload.organizationId, payload.exp);
  } catch {
    return <InvalidReceipt />;
  }
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return (
    <LocaleProvider locale={locale}>
      <CustomerReceiptView
        receipt={receipt}
        feedback={<FeedbackForm token={token} action={submitFeedbackAction} />}
      />
    </LocaleProvider>
  );
}
