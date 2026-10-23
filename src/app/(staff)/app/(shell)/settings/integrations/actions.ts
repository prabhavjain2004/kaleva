"use server";

import { revalidatePath } from "next/cache";
import { formStrings, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  createApiKey,
  createWebhookEndpoint,
  revokeApiKey,
  sendTestWebhook,
  setWebhookEndpointActive,
} from "@/modules/integrations";

const PATH = "/app/settings/integrations";

/** Returns the new key once. It is never shown again, so the screen must show it now. */
export const createApiKeyAction = staffFormAction<{ secret: string }>("integrations.createApiKeyAction", async (ctx, fd) => {
  const created = await createApiKey(ctx, {
    name: formText(fd, "name"),
    scopes: formStrings(fd, "scopes"),
    branchId: formText(fd, "branchId") || undefined,
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Key created. Copy it now: it is shown only once.", data: { secret: created.secret } };
});

export const revokeApiKeyAction = staffFormAction("integrations.revokeApiKeyAction", async (ctx, fd) => {
  await revokeApiKey(ctx, formText(fd, "keyId"));
  revalidatePath(PATH);
  return { status: "ok", message: "Key revoked." };
});

export const createWebhookAction = staffFormAction<{ secret: string }>("integrations.createWebhookAction", async (ctx, fd) => {
  const created = await createWebhookEndpoint(ctx, {
    url: formText(fd, "url"),
    events: formStrings(fd, "events"),
    description: formText(fd, "description"),
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Address added. Copy the signing secret now: it is shown only once.", data: { secret: created.secret } };
});

export const setWebhookActiveAction = staffFormAction("integrations.setWebhookActiveAction", async (ctx, fd) => {
  await setWebhookEndpointActive(ctx, formText(fd, "endpointId"), formText(fd, "active") === "yes");
  revalidatePath(PATH);
  return { status: "ok", message: "Saved." };
});

export const testWebhookAction = staffFormAction("integrations.testWebhookAction", async (ctx, fd) => {
  await sendTestWebhook(ctx, formText(fd, "endpointId"));
  return { status: "ok", message: "A test event is queued. It is sent within a couple of minutes." };
});
