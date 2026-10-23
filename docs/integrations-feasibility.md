# Integrations: feasibility review

Date: 2026-10-23 · Refs: `PRD_9.6.1`, `Tech_9.6.1`, `UX_9.6.1`

The rule (`PRD_9.6.1`): build an integration only when it has a formal interface or partner programme, after a written commercial and technical review. **Zomato is excluded**, and no undocumented interface is used. This page records each review. "Built" means working and tested in this repository.

| Candidate | Interface | Commercial fit | Verdict |
|---|---|---|---|
| **Outbound webhooks** (Kaleva calls the restaurant's own address) | Ours. HTTPS POST, signed `t=<time>,v1=<hmac-sha256>`, retries with backoff. | Free. No third party. | **Built.** Orders, order changes, paid bills, closed days. Admin only. Addresses on the public internet only. |
| **API key and a sales feed** | Ours. `GET /api/v1/sales?date=YYYY-MM-DD` with `Authorization: Bearer`. | Free. | **Built.** Read-only, one scope (`read:sales`). |
| **Accounting export** | A CSV register of paid bills by invoice number, from Reports. | Free. Works with any accounting tool that imports CSV. | **Built.** Direct integrations with Tally, Zoho Books or QuickBooks are not built: each needs a partner agreement and a mapping of the accountant's chart of accounts, which we do not have. |
| **Payment gateway, subscriptions** | Razorpay Subscriptions is the candidate. | To be confirmed: recurring and UPI AutoPay fit, fees, onboarding. | **Behind an interface, not connected.** `BillingProvider` and a signed webhook route exist. Needs the owner's decision (braindump Q8). |
| **Payment gateway, customer payments** | Same family. | Each restaurant's own account, or Kaleva collecting and splitting: undecided. | **Behind an interface, not connected.** `OnlinePaymentProvider`, the signed webhook route and the sandbox exist. Off in production until a gateway is chosen. |
| **Email** | Resend (documented API). | Free tier, then per-email. | **Built behind an interface.** Needs an account and key (H.4). A local file stand-in works without. |
| **Realtime** | Ably (documented API). | Free tier, then per-connection. | **Built behind an interface**, with a polling fallback. Needs an account and key (H.4). |
| **Background jobs** | Inngest (documented API). | Free tier. | **Not connected.** Jobs are plain functions called from cron routes (`vercel.json`). An Inngest function can call the same functions once there is an account. |
| **SMS / WhatsApp messages** | MSG91, Twilio, WhatsApp Business. | Needs DLT registration for SMS in India, template approval, per-message cost. | **Not built.** Only consent is recorded (`customer_consents`). Marketing messages need the owner's provider decision. |
| **Thermal printers** | ESC/POS through a local bridge. | Hardware the restaurant already owns. | **Queue and bridge contract built.** See ADR 0002. The bridge program itself is not in this repository. |
| **Zomato, Swiggy and other delivery apps** | Zomato: no public ordering interface for restaurants. Swiggy: partner programme only. | Not applicable. | **Excluded.** Zomato by decision (`PRD_9.6.1`). Delivery partners need a partner agreement first. |

## What every built integration must do

- Be switched off by default and need an Admin (`integrations.manage`).
- Show what data it moves and offer a way to disconnect (UX_9.6.1): the Integrations page lists keys and addresses, with Revoke and Switch off.
- Write to the audit log when it is connected or disconnected.
- Keep secrets out of logs: keys are stored as a hash, webhook secrets are encrypted, both are shown once.
