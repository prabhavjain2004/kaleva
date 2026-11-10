# ADR 0004: How autopay and one-time payments work together

Date: 2026-11-10 · Status: **proposed, needs the owner's decision** · Refs: issue #102, ADR 0003, braindump A154, A169 and A203, glossary "Mandate"

## Context

Autopay is a Razorpay subscription per restaurant: one plan, a fixed amount, every 30 days (`startAutopay`, `AUTOPAY_DAYS` in `src/modules/subscriptions/payments.ts`). The amount and the list of outlets and products are frozen when the owner approves it. Entitlements (ADR 0003) are dates per outlet and product, so access never depends on autopay. Autopay only decides **when days are added**.

Three mechanisms can add days or switch renewal on and off today:

1. The autopay schedule, driven by Razorpay's signed webhook.
2. One-time payments, allowed while autopay is on.
3. Per-add-on "renew / will not renew" switches (`setAddonRenewal`), which an autopay charge switches back on.

The gap: a restaurant keeps changing (a new outlet, an add-on switched on, a trial ending on another day) and the autopay does not follow.

## Options

| Option | Good | Bad |
|---|---|---|
| **A. One subscription per restaurant (today)** | Easy to explain. One approval, one charge. Already built and tested. | Any change to what it covers means stop, then approve again. |
| B. One subscription per outlet | Adding an outlet leaves the others alone. | An approval per outlet and several charges a month. Worse for owners with many outlets. |
| C. Update the existing subscription (Razorpay update API) | No new approval, if Razorpay allows it. | **Not verified** for UPI mandates. May still need a new approval. |
| D. A mandate with a maximum amount, and Kaleva decides the amount each cycle | The amount follows the outlets with no new approval. | A different integration (token-based recurring). **Not verified** for our account and for UPI. |

## Recommendation

**Keep A for now, make its edges safe, and check C and D with Razorpay before building either.** A is the only option that works today. B makes the owner's life worse to fix ours. C and D could remove the stop-and-approve step, but nobody has confirmed they work for UPI on our account, and a design built on an unverified capability is a guess.

Defaults for the six problems in the issue. Each is reversible and is a default until the owner decides.

| # | Problem | Default |
|---|---|---|
| 1 | Add an outlet or add-on while autopay is on | The owner pays once for the new outlet or add-on (a one-time payment limited to what autopay does not cover, see 2). The plan page then says that autopay does not cover it yet and offers "Change what autopay covers", which is stop plus set up again in one guided flow. Under A this is the cost of a change. Under C or D it becomes one step. |
| 2 | Pay once while autopay is on | **Allowed only for outlets and products autopay does not cover.** Paying once for something autopay already covers is refused with "Autopay already covers this. It will charge on <date>." This keeps the rule "you never pay twice for the same days". Paying early for a covered line is not offered. |
| 3 | The gap between stop and the new approval | The stop and the new set-up are one flow. Stop is not offered on its own as "change". If the owner leaves in the middle, paid days stay, nothing is charged and the normal renewal reminders (`billing_notices`) still go out. They are told clearly that autopay is off. |
| 4 | Mid-cycle changes | **Align to the existing end date and charge a full 30 days when it next falls due.** A newly added outlet pays its own 30 days at once (one-time), then joins the autopay on the next set-up and runs on its own end date. No proration. Proration needs per-day prices and refund rules that nothing else in Kaleva has. |
| 5 | Trial outlets and different end dates | The first charge stays at the **earliest end** of the chosen lines (today's rule). Lines that end later get paid early on that date, which adds 30 days to each line. The owner is shown "Autopay charges Rs X on <date> for these outlets" before approving. Lines with later dates are not delayed to wait for their own end date, because one subscription has one date. This is the main weakness of A and the strongest argument for checking C and D. |
| 6 | Overlap of three mechanisms | **One rule: an outlet and product is covered by autopay or paid by hand, never both.** While a line is covered, its renew switch is shown as "Covered by autopay" and cannot be changed on its own. The webhook is still the only thing that applies a charge. Stop returns the line to the manual switch. |

Two rules hold under every option:

- Money moves only on a verified webhook, once, under a row lock. Nothing in this ADR changes that.
- Autopay shows as on only when Razorpay says so. The plan page also asks Razorpay when it opens, so one lost message cannot leave an approved autopay stuck at "created" (already built).

## Questions for the owner

1. Is A, with the defaults above, acceptable as the model until Razorpay answers? (Recommended: yes.)
2. Is "one approval per restaurant" a product rule, or may an owner approve more than once? This decides whether B is ever allowed.
3. Mid-cycle change: align and pay a full 30 days, as proposed? Or prorate?
4. Should a one-time payment for a covered line ever be allowed, for example to pay early before a holiday?

## Checks with Razorpay (open items, not done)

- Does the update-subscription API change the plan or amount of a subscription created with a UPI mandate, and does that need the owner to approve again?
- Can our account use token-based recurring payments with a maximum amount, and does it support UPI?
- What is the behaviour when a charge date has several lines and one outlet is added between authentication and the first charge?
- What notice does Razorpay send for a pre-debit notification, and does a changed amount reset it?

Until these are answered, no code depends on C or D.

## Consequences if the defaults are accepted

Code changes, each its own small task with a cross-tenant negative test (project rule) and none in this PR:

- `createPayment`: refuse a one-time payment for a line that a live autopay covers (default 2).
- Plan page: show covered lines as "Covered by autopay", and add "Change what autopay covers" (defaults 1, 3 and 6).
- `setAddonRenewal`: refuse a change for a covered line (default 6).
- Pre-approval summary of the first charge date and amount (default 5).

## Rollback

This PR adds a document and a braindump note. Nothing in code or data changes, so there is nothing to roll back.
