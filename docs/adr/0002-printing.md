# ADR 0002: Printing goes through a queue, with the browser first and a local bridge for thermal printers

Date: 2026-10-23 · Status: accepted · Refs: `Tech_9.5.1`, `PRD_9.5.1`, `UX_9.5.1`

## Context

The kitchen screen is the primary way a kitchen works, so printers are optional (`PRD_9.5.1`). Some restaurants still want paper: a kitchen ticket next to the stove, a receipt at the counter. The spec asks us to evaluate three ways to reach a thermal printer: a small local bridge speaking ESC/POS, a cloud print service, or WebUSB.

## Options

| Option | Good | Bad |
|---|---|---|
| Browser printing (`window.print`) | No setup. Works on any computer or tablet with a printer attached. | A person must press Print. Cannot print by itself when an order arrives. Layout depends on the browser's print dialog. |
| Local bridge (a small program on a computer beside the printer that polls Kaleva and sends ESC/POS) | Prints by itself. Works with almost any thermal printer. No inbound firewall holes: the bridge calls out. | The restaurant must install and keep a program running. We have to ship and support it. |
| Cloud print service (a vendor's hosted queue) | Little to install. | Another account, another monthly cost, another company holding order data, and a vendor choice we have not made. |
| WebUSB / WebSerial in the browser | No extra program. | Only some browsers. The tab must stay open. Permission prompts on every launch. Poor on tablets. |

## Decision

1. **Browser printing first.** Receipts and tickets can be sent to `/app/print/<job>`, a page that shows exactly what will be on the paper in a narrow column, with a Print button and an "It printed" confirmation.
2. **A print queue decouples orders from printers.** A `print_jobs` row holds the laid-out document. An offline printer never delays an order, and a failure is shown, not hidden.
3. **A local bridge for thermal printers.** The bridge signs in with an API key that has the `print:bridge` scope and belongs to one outlet. It calls `GET /api/print/queue` for jobs (each is ready-made ESC/POS, base64) and `POST /api/print/ack` to say a job printed or failed. A job is not handed out again for 30 seconds, and is marked failed after 5 tries.
4. **Cloud print services and WebUSB are not built.** They can be added later behind the same queue.

## Consequences

- The bridge program itself is not in this repository. Its contract is the two routes above and is covered by tests. Until it exists, a thermal printer is "unverified without hardware", and the browser path is the verified one.
- ESC/POS output is limited to 7-bit text (rupee signs become `Rs`). Printing Hindi on a thermal printer would need a code page or a raster image; it is not attempted.
- Tickets print by themselves only for printers on the bridge, only from the moment the printer was added (not for tickets already in the kitchen), and once per ticket per printer.
