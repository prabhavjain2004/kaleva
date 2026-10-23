import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { NoAccess } from "@/components/shared/page";
import { SecretOnceForm } from "@/components/staff/secret-once-form";
import { Field } from "@/components/ui/field";
import { formatInZone } from "@/lib/time";
import { requireTenantContext } from "@/modules/access";
import { API_KEY_SCOPES, WEBHOOK_EVENTS, listApiKeys, listWebhookEndpoints } from "@/modules/integrations";
import { listOutlets } from "@/modules/outlets";
import {
  createApiKeyAction,
  createWebhookAction,
  revokeApiKeyAction,
  setWebhookActiveAction,
  testWebhookAction,
} from "./actions";

export const metadata: Metadata = { title: "Integrations" };
export const dynamic = "force-dynamic";

const SCOPE_LABEL: Record<string, string> = {
  "read:sales": "Read payments, for accounting tools",
  "print:bridge": "Collect print jobs, for the print bridge",
};
const EVENT_LABEL: Record<string, string> = {
  "order.created": "An order is placed",
  "order.status_changed": "An order changes state",
  "bill.paid": "A bill is paid",
  "daily_close.closed": "A day is closed",
};

/** Integrations (UX_9.6.1): what is connected, what data moves, and a way to switch each one off. Admin only. */
export default async function IntegrationsPage() {
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="Integrations" />;
  const [keys, endpoints, outlets] = await Promise.all([listApiKeys(ctx), listWebhookEndpoints(ctx), listOutlets(ctx)]);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>API keys</CardTitle>
          <CardDescription>
            A key lets another program read your payments (for accounting) or collect print jobs (for the print bridge). It is shown once. Keep it
            secret: anyone with it can use what it allows.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {keys.length === 0 ? <p className="text-text-muted">No keys yet.</p> : null}
          <ul className="flex flex-col divide-y divide-border">
            {keys.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="font-medium">{k.name}</span> <span className="font-mono text-sm text-text-muted">{k.prefix}…</span>
                  <span className="block text-sm text-text-muted">
                    {k.scopes.map((s) => SCOPE_LABEL[s] ?? s).join(", ")}
                    {k.lastUsedAt ? ` · last used ${formatInZone(k.lastUsedAt)}` : " · never used"}
                  </span>
                </span>
                {k.revokedAt ? (
                  <Badge>Revoked</Badge>
                ) : (
                  <ActionForm action={revokeApiKeyAction} submit="Revoke" pending="Revoking" submitVariant="outline">
                    <input type="hidden" name="keyId" value={k.id} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          <SecretOnceForm action={createApiKeyAction} submit="Create key" pending="Creating">
            <TextField name="name" label="Name" placeholder="Accounting export" required />
            <Field label="What it may do" htmlFor="scopes">
              <div id="scopes" className="flex flex-col gap-2">
                {API_KEY_SCOPES.map((s) => (
                  <label key={s} className="flex items-center gap-2">
                    <input type="checkbox" name="scopes" value={s} className="size-5" />
                    {SCOPE_LABEL[s]}
                  </label>
                ))}
              </div>
            </Field>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Outlet (needed for a printer key)
              <select name="branchId" className="h-(--input-height) rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text">
                <option value="">All outlets</option>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          </SecretOnceForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Webhooks</CardTitle>
          <CardDescription>
            Kaleva sends a signed message to your web address when something happens. The address must start with https:// and be on the public
            internet. We retry a failed message, and switch the address off after 10 failures in a row.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {endpoints.length === 0 ? <p className="text-text-muted">No webhook addresses yet.</p> : null}
          <ul className="flex flex-col divide-y divide-border">
            {endpoints.map((e) => (
              <li key={e.id} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="break-all font-mono text-sm">{e.url}</span>
                  <Badge tone={e.active ? "success" : "warning"}>{e.active ? "On" : "Off"}</Badge>
                </div>
                <p className="text-sm text-text-muted">
                  {e.events.map((ev) => EVENT_LABEL[ev] ?? ev).join(", ")}
                  {e.consecutiveFailures > 0 ? ` · ${e.consecutiveFailures} failed in a row` : ""}
                </p>
                <div className="flex flex-wrap gap-3">
                  <ActionForm action={setWebhookActiveAction} submit={e.active ? "Switch off" : "Switch on"} pending="Saving" submitVariant="outline">
                    <input type="hidden" name="endpointId" value={e.id} />
                    <input type="hidden" name="active" value={e.active ? "no" : "yes"} />
                  </ActionForm>
                  <ActionForm action={testWebhookAction} submit="Send a test" pending="Queueing" submitVariant="outline">
                    <input type="hidden" name="endpointId" value={e.id} />
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
          <SecretOnceForm action={createWebhookAction} submit="Add address" pending="Adding">
            <TextField name="url" label="Web address" placeholder="https://example.com/kaleva" required />
            <TextField name="description" label="What it is for" />
            <Field label="Send me a message when" htmlFor="events">
              <div id="events" className="flex flex-col gap-2">
                {WEBHOOK_EVENTS.map((ev) => (
                  <label key={ev} className="flex items-center gap-2">
                    <input type="checkbox" name="events" value={ev} className="size-5" />
                    {EVENT_LABEL[ev]}
                  </label>
                ))}
              </div>
            </Field>
          </SecretOnceForm>
        </CardContent>
      </Card>
    </div>
  );
}

