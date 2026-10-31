import * as React from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Link,
  Preview,
  Section,
  Text,
  render,
} from "react-email";
import { serverEnv } from "../env";
import { formatInr } from "../money";
import type { EmailMessage } from "./index";

/**
 * Transactional and notification emails as React Email templates (Tech_7.6.2, UX_7.6.1).
 * Plain, one clear action button, restaurant name in the subject, sentence case, no images.
 * Security and billing emails say what happened and what to do next. User-supplied text is
 * rendered as text by React, never as HTML. Every message also carries a plain-text version.
 *
 * Non-critical mail (digests, reminders) includes an unsubscribe link. Critical mail (security,
 * billing, account lifecycle) does not (Tech_7.6.2).
 */

// Email clients need literal colours in inline styles. Tokens do not exist there.
const COLOR = {
  page: "#f4f6f8",
  card: "#ffffff",
  border: "#d5dae1",
  text: "#12161c",
  muted: "#4b5565",
  action: "#0f6e7d",
  onAction: "#ffffff",
} as const;

const styles = {
  body: {
    margin: 0,
    backgroundColor: COLOR.page,
    fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    color: COLOR.text,
  },
  wrap: { padding: "24px 12px" },
  card: {
    maxWidth: "480px",
    margin: "0 auto",
    backgroundColor: COLOR.card,
    border: `1px solid ${COLOR.border}`,
    borderRadius: "10px",
    padding: "24px",
  },
  title: { margin: "0 0 16px", fontSize: "20px", fontWeight: 600, color: COLOR.text },
  paragraph: { margin: "0 0 12px", fontSize: "16px", lineHeight: "1.5", color: COLOR.text },
  button: {
    display: "inline-block",
    backgroundColor: COLOR.action,
    color: COLOR.onAction,
    textDecoration: "none",
    padding: "12px 20px",
    borderRadius: "6px",
    fontWeight: 500,
    fontSize: "16px",
  },
  small: { margin: "12px 0 0", fontSize: "14px", lineHeight: "1.5", color: COLOR.muted },
  rows: { margin: "0 0 12px", fontSize: "16px", lineHeight: "1.6", color: COLOR.text },
} as const;

type Row = { label: string; value: string };

type Spec = {
  tag: string;
  to: string;
  subject: string;
  /** Hidden preview text some mail apps show next to the subject. */
  preview: string;
  title: string;
  paragraphs: string[];
  rows?: Row[];
  button?: { label: string; url: string };
  /** Present only on non-critical mail. */
  unsubscribeUrl?: string;
  dedupeKey?: string;
};

function Shell({ spec }: { spec: Spec }) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{spec.preview}</Preview>
      <Body style={styles.body}>
        <Section style={styles.wrap}>
          <Container style={styles.card}>
            <Heading as="h1" style={styles.title}>
              {spec.title}
            </Heading>
            {spec.paragraphs.map((p, i) => (
              <Text key={i} style={styles.paragraph}>
                {p}
              </Text>
            ))}
            {spec.rows?.length ? (
              <Text style={styles.rows}>
                {spec.rows.map((r) => (
                  <React.Fragment key={r.label}>
                    <strong>{r.label}:</strong> {r.value}
                    <br />
                  </React.Fragment>
                ))}
              </Text>
            ) : null}
            {spec.button ? (
              <>
                <Section style={{ margin: "20px 0" }}>
                  <Button href={spec.button.url} style={styles.button}>
                    {spec.button.label}
                  </Button>
                </Section>
                <Text style={styles.small}>
                  If the button does not work, copy this link into your browser:
                  <br />
                  {spec.button.url}
                </Text>
              </>
            ) : null}
            {spec.unsubscribeUrl ? (
              <Text style={styles.small}>
                You get this because you are an Admin of the restaurant.{" "}
                <Link href={spec.unsubscribeUrl} style={{ color: COLOR.muted }}>
                  Stop emails like this
                </Link>
                .
              </Text>
            ) : null}
          </Container>
        </Section>
      </Body>
    </Html>
  );
}

function plainText(spec: Spec): string {
  const lines: string[] = [...spec.paragraphs];
  if (spec.rows?.length) lines.push(spec.rows.map((r) => `${r.label}: ${r.value}`).join("\n"));
  if (spec.button) lines.push(spec.button.url);
  if (spec.unsubscribeUrl) lines.push(`Stop emails like this: ${spec.unsubscribeUrl}`);
  return lines.join("\n\n");
}

async function compose(spec: Spec): Promise<EmailMessage> {
  return {
    to: spec.to,
    tag: spec.tag,
    subject: spec.subject,
    html: await render(<Shell spec={spec} />),
    text: plainText(spec),
    ...(spec.dedupeKey ? { dedupeKey: spec.dedupeKey } : {}),
  };
}

/* ---------- Account and access (Phase 1) ---------- */

export function verifyEmailMessage(input: {
  to: string;
  name: string;
  url: string;
}): Promise<EmailMessage> {
  const sentence = `Hi ${input.name}, open the link to finish creating your account. It works once and expires in 24 hours.`;
  return compose({
    tag: "verify-email",
    to: input.to,
    subject: "Confirm your email for Kaleva",
    preview: "Confirm your email to finish creating your account.",
    title: "Confirm your email",
    paragraphs: [sentence],
    button: { label: "Confirm email", url: input.url },
  });
}

export function resetPasswordMessage(input: {
  to: string;
  name: string;
  url: string;
}): Promise<EmailMessage> {
  return compose({
    tag: "reset-password",
    to: input.to,
    subject: "Reset your Kaleva password",
    preview: "Choose a new password.",
    title: "Reset your password",
    paragraphs: [
      `Hi ${input.name}, open the link to choose a new password. It works once and expires in 1 hour. If you did not ask for this, ignore this email.`,
    ],
    button: { label: "Set new password", url: input.url },
  });
}

export function invitationMessage(input: {
  to: string;
  restaurant: string;
  inviter: string;
  accessLevel: string;
  url: string;
  expiresInDays: number;
}): Promise<EmailMessage> {
  return compose({
    tag: "invitation",
    to: input.to,
    subject: `${input.inviter} invited you to ${input.restaurant} on Kaleva`,
    preview: `Join ${input.restaurant} on Kaleva.`,
    title: `Join ${input.restaurant}`,
    paragraphs: [
      `${input.inviter} invited you to join ${input.restaurant} on Kaleva with the access level ${input.accessLevel}.`,
      `The invitation expires in ${input.expiresInDays} days and works once.`,
    ],
    button: { label: "Accept invitation", url: input.url },
  });
}

export function supportAccessMessage(input: {
  to: string;
  restaurant: string;
  adminName: string;
  reason: string;
  expiresAt: string;
}): Promise<EmailMessage> {
  return compose({
    tag: "support-access",
    to: input.to,
    subject: `Kaleva support is viewing ${input.restaurant}`,
    preview: "Read-only support access was opened.",
    title: "Support access to your restaurant",
    paragraphs: [
      `${input.adminName} from the Kaleva team has opened read-only access to ${input.restaurant} until ${input.expiresAt}.`,
      `Reason given: ${input.reason}`,
      "This is recorded in your activity log. You can see it under Activity.",
    ],
  });
}

/* ---------- Daily operations (Phase 7) ---------- */

export function dailyCloseMessage(input: {
  to: string;
  restaurant: string;
  outlet: string;
  businessDate: string;
  netSalesPaise: number;
  billedPaise: number;
  cashVariancePaise: number;
  openTables: number;
  reopened?: boolean;
  unsubscribeUrl: string;
  dedupeKey?: string;
}): Promise<EmailMessage> {
  const reopened = input.reopened === true;
  return compose({
    tag: reopened ? "day-reopened" : "day-closed",
    to: input.to,
    subject: `${input.restaurant}: ${input.outlet} ${reopened ? "day reopened" : "day closed"} for ${input.businessDate}`,
    preview: reopened
      ? `An Admin reopened ${input.businessDate}.`
      : `Sales and cash for ${input.businessDate}.`,
    title: reopened ? "A closed day was reopened" : "Day closed",
    paragraphs: [
      reopened
        ? `${input.outlet} was reopened for ${input.businessDate}. Close it again when the corrections are done.`
        : `${input.outlet} was closed for ${input.businessDate}. Here is the summary.`,
    ],
    rows: reopened
      ? []
      : [
          { label: "Net sales", value: formatInr(input.netSalesPaise) },
          { label: "Billed", value: formatInr(input.billedPaise) },
          { label: "Cash difference", value: formatInr(input.cashVariancePaise) },
          { label: "Tables still open", value: String(input.openTables) },
        ],
    button: { label: "Open reports", url: `${appUrl()}/app/reports` },
    unsubscribeUrl: input.unsubscribeUrl,
    dedupeKey: input.dedupeKey,
  });
}

export function staleSessionMessage(input: {
  to: string;
  restaurant: string;
  outlet: string;
  table: string;
  openForHours: number;
  unsubscribeUrl: string;
  dedupeKey?: string;
}): Promise<EmailMessage> {
  return compose({
    tag: "stale-session",
    to: input.to,
    subject: `${input.restaurant}: ${input.table} has been open a long time`,
    preview: `${input.table} at ${input.outlet} has been open for ${input.openForHours} hours.`,
    title: "A table has been open a long time",
    paragraphs: [
      `${input.table} at ${input.outlet} has been open for about ${input.openForHours} hours. Nothing was closed for you. Check whether the guests have left and the bill was paid.`,
    ],
    button: { label: "Open the table board", url: `${appUrl()}/app/tables` },
    unsubscribeUrl: input.unsubscribeUrl,
    dedupeKey: input.dedupeKey,
  });
}

/* ---------- Subscription and account lifecycle (Phase 8). Critical: no unsubscribe link. ---------- */

export type SubscriptionNoticeKind =
  | "payment_failed"
  | "trial_ended"
  | "grace"
  | "suspended"
  | "reactivated"
  | "payment_received"
  | "renewal_reminder"
  | "payment_overdue"
  | "final_warning"
  | "access_restricted"
  | "autopay_failed"
  | "autopay_cancelled"
  | "autopay_active";

export function subscriptionNoticeMessage(input: {
  to: string;
  restaurant: string;
  kind: SubscriptionNoticeKind;
  /** Plain date text such as "30 Nov 2026". */
  deadline?: string;
  dedupeKey?: string;
}): Promise<EmailMessage> {
  const manage = { label: "Open billing", url: `${appUrl()}/app/settings/subscription` };
  const copy: Record<
    SubscriptionNoticeKind,
    { subject: string; title: string; body: string[]; tag: string }
  > = {
    payment_failed: {
      tag: "subscription-payment-failed",
      subject: `${input.restaurant}: your Kaleva payment did not go through`,
      title: "Your payment did not go through",
      body: [
        "We could not take your subscription payment. Orders and payments in your restaurant keep working.",
        `Please update your payment details${input.deadline ? ` before ${input.deadline}` : ""} so there is no interruption.`,
      ],
    },
    trial_ended: {
      tag: "subscription-trial-ended",
      subject: `${input.restaurant}: your Kaleva free trial has ended`,
      title: "Your free trial has ended",
      body: [
        "Your restaurant keeps working for now. Choose a plan so there is no interruption.",
        `If no plan is chosen${input.deadline ? ` by ${input.deadline}` : " soon"}, new guest orders will be paused. Tables that are already open can still be billed and closed.`,
      ],
    },
    grace: {
      tag: "subscription-grace",
      subject: `${input.restaurant}: your Kaleva account is in a grace period`,
      title: "Your account is in a grace period",
      body: [
        "Your payment is still outstanding. Your restaurant keeps working during the grace period.",
        `If it is not paid${input.deadline ? ` by ${input.deadline}` : " soon"}, new guest orders will be paused. Tables that are already open can still be billed and closed.`,
      ],
    },
    suspended: {
      tag: "subscription-suspended",
      subject: `${input.restaurant}: new guest orders are paused`,
      title: "New guest orders are paused",
      body: [
        "Your subscription is suspended because the payment is still outstanding.",
        "Tables that are already open can still be billed and closed, so no money is stranded. Pay the outstanding amount to start taking orders again.",
      ],
    },
    reactivated: {
      tag: "subscription-reactivated",
      subject: `${input.restaurant}: your Kaleva account is active again`,
      title: "Your account is active again",
      body: ["Guests can place orders again. Nothing was lost while your account was paused."],
    },
    payment_received: {
      tag: "subscription-payment-received",
      subject: `${input.restaurant}: we received your Kaleva payment`,
      title: "Payment received",
      body: ["Thank you. Your subscription is active. Your invoice is under Plan and subscription."],
    },
    renewal_reminder: {
      tag: "subscription-renewal-reminder",
      subject: `${input.restaurant}: your Kaleva subscription ends soon`,
      title: "Your subscription ends soon",
      body: [
        `Your Kaleva subscription is paid until ${input.deadline ?? "the date shown in Billing"}.`,
        "Renew before then so your restaurant is not interrupted. It takes a minute.",
      ],
    },
    payment_overdue: {
      tag: "subscription-overdue",
      subject: `${input.restaurant}: your Kaleva subscription has expired`,
      title: "Your subscription has expired",
      body: [
        "Your Kaleva subscription has expired. Please renew within the payment window shown in Billing to avoid interruption to your restaurant.",
        `The deadline is ${input.deadline ?? "shown in Billing"}. Optional modules such as Inventory are paused until you pay.`,
      ],
    },
    final_warning: {
      tag: "subscription-final-warning",
      subject: `${input.restaurant}: last chance to renew Kaleva`,
      title: "Renew now to keep taking orders",
      body: [
        `Your payment deadline is ${input.deadline ?? "very soon"}. After that, new orders and the POS are paused.`,
        "Your records, bills and invoices stay safe and you can still sign in and renew.",
      ],
    },
    access_restricted: {
      tag: "subscription-restricted",
      subject: `${input.restaurant}: your Kaleva account is in restricted mode`,
      title: "New orders are paused",
      body: [
        "The payment window has ended, so new orders and the POS are paused. Open tables can still be billed and closed.",
        "Nothing was deleted. You can sign in, view and export your history, and renew at any time to start again.",
      ],
    },
    autopay_failed: {
      tag: "subscription-autopay-failed",
      subject: `${input.restaurant}: your Kaleva AutoPay payment failed`,
      title: "Your AutoPay payment failed",
      body: [
        "We could not collect your subscription through UPI AutoPay. Your restaurant keeps working for now.",
        `Pay manually in Billing${input.deadline ? ` before ${input.deadline}` : ""} to avoid interruption.`,
      ],
    },
    autopay_cancelled: {
      tag: "subscription-autopay-cancelled",
      subject: `${input.restaurant}: UPI AutoPay was cancelled`,
      title: "UPI AutoPay was cancelled",
      body: [
        "Your AutoPay mandate is no longer active, so we will not charge you automatically. The time you already paid for is not affected.",
        "Renew manually in Billing when your subscription is due, or set up AutoPay again.",
      ],
    },
    autopay_active: {
      tag: "subscription-autopay-active",
      subject: `${input.restaurant}: UPI AutoPay is on`,
      title: "UPI AutoPay is on",
      body: ["You approved UPI AutoPay. Your subscription renews automatically. You can cancel it any time in Billing."],
    },
  };
  const c = copy[input.kind];
  return compose({
    tag: c.tag,
    to: input.to,
    subject: c.subject,
    preview: c.title,
    title: c.title,
    paragraphs: c.body,
    button: manage,
    dedupeKey: input.dedupeKey,
  });
}

export type TenantLifecycleKind =
  | "suspended_by_platform"
  | "reactivated_by_platform"
  | "deletion_requested"
  | "deletion_cancelled";

export function tenantLifecycleMessage(input: {
  to: string;
  restaurant: string;
  kind: TenantLifecycleKind;
  /** Plain date text. For `deletion_requested`, the day data will be removed. */
  date?: string;
  dedupeKey?: string;
}): Promise<EmailMessage> {
  const copy: Record<
    TenantLifecycleKind,
    { tag: string; subject: string; title: string; body: string[]; button?: boolean }
  > = {
    suspended_by_platform: {
      tag: "tenant-suspended",
      subject: `${input.restaurant}: your Kaleva account was suspended`,
      title: "Your account was suspended",
      body: [
        "The Kaleva team suspended your account. New guest orders are paused. Open tables can still be billed and closed.",
        "Reply to this email or contact support to find out why and how to restore it.",
      ],
    },
    reactivated_by_platform: {
      tag: "tenant-reactivated",
      subject: `${input.restaurant}: your Kaleva account is active again`,
      title: "Your account is active again",
      body: ["The suspension was lifted. Guests can place orders again."],
    },
    deletion_requested: {
      tag: "tenant-deletion-requested",
      subject: `${input.restaurant}: deletion requested`,
      title: "Deletion requested",
      body: [
        `Someone asked to delete ${input.restaurant}. Your data will be removed on ${input.date ?? "the date shown in Plan and billing"}. Financial records are kept for the period the law requires.`,
        "If this was not you, or you changed your mind, cancel it before that day.",
      ],
      button: true,
    },
    deletion_cancelled: {
      tag: "tenant-deletion-cancelled",
      subject: `${input.restaurant}: deletion cancelled`,
      title: "Deletion cancelled",
      body: ["Your restaurant will not be deleted. Everything stays as it was."],
    },
  };
  const c = copy[input.kind];
  return compose({
    tag: c.tag,
    to: input.to,
    subject: c.subject,
    preview: c.title,
    title: c.title,
    paragraphs: c.body,
    button: c.button
      ? { label: "Open Kaleva", url: `${appUrl()}/app` }
      : undefined,
    dedupeKey: input.dedupeKey,
  });
}

export function exportReadyMessage(input: {
  to: string;
  restaurant: string;
  what: string;
  url: string;
  expiresAt: string;
  dedupeKey?: string;
}): Promise<EmailMessage> {
  return compose({
    tag: "export-ready",
    to: input.to,
    subject: `${input.restaurant}: your export is ready`,
    preview: `${input.what} is ready to download.`,
    title: "Your export is ready",
    paragraphs: [
      `${input.what} is ready. The link works until ${input.expiresAt}. It is private to you: sign in before you open it.`,
    ],
    button: { label: "Download the file", url: input.url },
    dedupeKey: input.dedupeKey,
  });
}

export function serviceInvoiceMessage(input: {
  to: string;
  restaurant: string;
  invoiceNumber: string;
  totalPaise: number;
  periodLabel: string;
  dedupeKey?: string;
}): Promise<EmailMessage> {
  return compose({
    tag: "service-invoice",
    to: input.to,
    subject: `${input.restaurant}: Kaleva invoice ${input.invoiceNumber}`,
    preview: `Invoice ${input.invoiceNumber} for ${input.periodLabel}.`,
    title: "Your Kaleva invoice",
    paragraphs: ["Here is the invoice for your subscription."],
    rows: [
      { label: "Invoice", value: input.invoiceNumber },
      { label: "Period", value: input.periodLabel },
      { label: "Total", value: formatInr(input.totalPaise) },
    ],
    button: { label: "Open Kaleva", url: `${appUrl()}/app` },
    dedupeKey: input.dedupeKey,
  });
}

/* ---------- Billing ---------- */

/** A guest paid online but the payment could not be recorded on the bill, so the money must be given back (issue #54). */
export function onlineRefundNeededMessage(input: {
  to: string;
  restaurant: string;
  outlet: string;
  amountPaise: number;
  reason: string;
  unsubscribeUrl: string;
  dedupeKey?: string;
}): Promise<EmailMessage> {
  return compose({
    tag: "online-refund-needed",
    to: input.to,
    subject: `${input.restaurant}: an online payment of ${formatInr(input.amountPaise)} needs a refund`,
    preview: "A guest paid online, but the payment could not be recorded.",
    title: "An online payment needs a refund",
    paragraphs: [
      `A guest paid ${formatInr(input.amountPaise)} online at ${input.outlet}, but the payment could not be recorded on the bill. The money was taken, so it has to be refunded at the payment gateway.`,
      input.reason,
    ],
    button: { label: "Open billing", url: `${appUrl()}/app/billing` },
    unsubscribeUrl: input.unsubscribeUrl,
    dedupeKey: input.dedupeKey,
  });
}

/* ---------- Back office (Phase 9) ---------- */

export function lowStockMessage(input: {
  to: string;
  restaurant: string;
  outlet: string;
  items: { name: string; onHand: string; unit: string }[];
  unsubscribeUrl: string;
  dedupeKey?: string;
}): Promise<EmailMessage> {
  return compose({
    tag: "low-stock",
    to: input.to,
    subject: `${input.restaurant}: ${input.items.length} item${input.items.length === 1 ? " is" : "s are"} running low at ${input.outlet}`,
    preview: "Stock is below the level you set.",
    title: "Stock is running low",
    paragraphs: [`These items at ${input.outlet} are at or below the level you set.`],
    rows: input.items.map((i) => ({ label: i.name, value: `${i.onHand} ${i.unit}` })),
    button: { label: "Open stock", url: `${appUrl()}/app/inventory` },
    unsubscribeUrl: input.unsubscribeUrl,
    dedupeKey: input.dedupeKey,
  });
}

function appUrl(): string {
  return serverEnv().APP_URL.replace(/\/$/, "");
}
