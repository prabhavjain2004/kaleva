import type { EmailMessage } from "./index";

/**
 * Plain, accessible transactional emails. User-supplied text is escaped before it goes into HTML.
 * Phase 7 moves these into React Email templates (Tech_7.6.2) without changing the wording.
 */
function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function layout(title: string, body: string, button?: { label: string; url: string }): string {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f4f6f8;font-family:system-ui,sans-serif;color:#12161c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border:1px solid #d5dae1;border-radius:10px"><tr><td style="padding:24px">
<p style="margin:0 0 16px;font-size:20px;font-weight:600">${esc(title)}</p>
<div style="font-size:16px;line-height:1.5">${body}</div>
${button ? `<p style="margin:24px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#0f6e7d;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:500">${esc(button.label)}</a></p><p style="font-size:14px;color:#4b5565">If the button does not work, copy this link into your browser:<br>${esc(button.url)}</p>` : ""}
</td></tr></table></td></tr></table></body></html>`;
}

export function verifyEmailMessage(input: { to: string; name: string; url: string }): EmailMessage {
  return {
    to: input.to,
    tag: "verify-email",
    subject: "Confirm your email for Kaleva",
    html: layout(
      "Confirm your email",
      `<p>Hi ${esc(input.name)}, open the link to finish creating your account. It works once and expires in 24 hours.</p>`,
      {
        label: "Confirm email",
        url: input.url,
      },
    ),
    text: `Hi ${input.name}, open this link to finish creating your Kaleva account. It works once and expires in 24 hours.\n\n${input.url}`,
  };
}

export function resetPasswordMessage(input: {
  to: string;
  name: string;
  url: string;
}): EmailMessage {
  return {
    to: input.to,
    tag: "reset-password",
    subject: "Reset your Kaleva password",
    html: layout(
      "Reset your password",
      `<p>Hi ${esc(input.name)}, open the link to choose a new password. It works once and expires in 1 hour. If you did not ask for this, ignore this email.</p>`,
      {
        label: "Set new password",
        url: input.url,
      },
    ),
    text: `Hi ${input.name}, open this link to choose a new password. It works once and expires in 1 hour. If you did not ask for this, ignore this email.\n\n${input.url}`,
  };
}

export function invitationMessage(input: {
  to: string;
  restaurant: string;
  inviter: string;
  accessLevel: string;
  url: string;
  expiresInDays: number;
}): EmailMessage {
  return {
    to: input.to,
    tag: "invitation",
    subject: `${input.inviter} invited you to ${input.restaurant} on Kaleva`,
    html: layout(
      `Join ${input.restaurant}`,
      `<p>${esc(input.inviter)} invited you to join ${esc(input.restaurant)} on Kaleva with the access level <strong>${esc(input.accessLevel)}</strong>.</p><p>The invitation expires in ${input.expiresInDays} days and works once.</p>`,
      { label: "Accept invitation", url: input.url },
    ),
    text: `${input.inviter} invited you to join ${input.restaurant} on Kaleva with the access level ${input.accessLevel}. The invitation expires in ${input.expiresInDays} days and works once.\n\n${input.url}`,
  };
}

export function supportAccessMessage(input: {
  to: string;
  restaurant: string;
  adminName: string;
  reason: string;
  expiresAt: string;
}): EmailMessage {
  return {
    to: input.to,
    tag: "support-access",
    subject: `Kaleva support is viewing ${input.restaurant}`,
    html: layout(
      "Support access to your restaurant",
      `<p>${esc(input.adminName)} from the Kaleva team has opened read-only access to ${esc(input.restaurant)} until ${esc(input.expiresAt)}.</p><p><strong>Reason given:</strong> ${esc(input.reason)}</p><p>This is recorded in your activity log. You can see it under Activity.</p>`,
    ),
    text: `${input.adminName} from the Kaleva team has opened read-only access to ${input.restaurant} until ${input.expiresAt}.\nReason given: ${input.reason}\nThis is recorded in your activity log.`,
  };
}
