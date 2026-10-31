import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ActionForm,
  SelectField,
  SwitchField,
  TextAreaField,
} from "@/components/shared/action-form";
import { ChoiceCards } from "@/components/shared/choice-cards";
import { PageHeader } from "@/components/shared/page";
import { serverEnv } from "@/lib/env";
import {
  DEFAULT_GEMINI_MODELS,
  DEFAULT_MODELS,
  effectiveProvider,
  providerKeys,
} from "@/modules/menu-extract";
import {
  AI_PROVIDER_LABEL,
  AI_PROVIDERS,
  currentPlatformAdmin,
  readAnnouncement,
  readSystemConfig,
} from "@/modules/platform";
import { setAiProviderAction, setAnnouncementAction } from "../../actions";

export const metadata: Metadata = {
  title: "System config | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

function models(listed: string | undefined, fallback: readonly string[]): string {
  const names = (listed ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return (names.length > 0 ? names : [...fallback]).slice(0, 4).join(", ");
}

/** System config (Super Admin): choices that apply to the whole app at once. Today, which AI provider reads menu pictures. */
export default async function PlatformSystemPage() {
  const admin = await currentPlatformAdmin();
  if (!admin) redirect("/platform/login");

  const [config, announcement] = await Promise.all([readSystemConfig(), readAnnouncement()]);
  const keys = providerKeys();
  const env = serverEnv();
  const inUse = effectiveProvider(config.aiProvider);
  const modelNames = {
    openrouter: models(env.OPENROUTER_MODEL, DEFAULT_MODELS),
    gemini: models(env.GEMINI_MODEL, DEFAULT_GEMINI_MODELS),
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="System config"
        description="Choices that apply to every restaurant at once. A change takes effect on the next request, with no restart."
      />

      <Card>
        <CardHeader>
          <CardTitle>AI provider</CardTitle>
          <CardDescription>
            Which service reads menu photos and PDFs when a restaurant imports a menu. API keys stay
            in the server environment and are never shown here.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-text-muted">In use now:</span>
            <Badge tone="success">{AI_PROVIDER_LABEL[inUse]}</Badge>
            {config.aiProvider === null ? (
              <span className="text-text-muted">The default until you choose one below.</span>
            ) : config.changedAt ? (
              <span className="text-text-muted">Chosen {dateFormat.format(config.changedAt)}.</span>
            ) : null}
            {!keys[inUse] ? <Badge tone="danger">No key set: menu reading is off</Badge> : null}
          </p>

          <ActionForm action={setAiProviderAction} submit="Use this provider" pending="Switching">
            <ChoiceCards
              name="provider"
              legend="Provider"
              columns={2}
              defaultValue={inUse}
              options={AI_PROVIDERS.map((p) => ({
                value: p,
                label: AI_PROVIDER_LABEL[p],
                description: `${keys[p] ? "Key is set" : "Key missing in the environment"} · Models: ${modelNames[p]}`,
              }))}
            />
          </ActionForm>
          <p className="text-sm text-text-muted">
            Model names come from <span className="font-mono">OPENROUTER_MODEL</span> and{" "}
            <span className="font-mono">GEMINI_MODEL</span> in the environment, tried in order. A
            provider without a key cannot be chosen.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Announcement</CardTitle>
          <CardDescription>
            A message shown at the top of the staff app for every restaurant, for example planned
            maintenance. It appears on the next page load and stays until you switch it off.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={setAnnouncementAction} submit="Save announcement" pending="Saving">
            <SwitchField
              name="enabled"
              label="Show the announcement"
              description="Off hides it from every restaurant straight away."
              defaultChecked={announcement.enabled}
            />
            <SelectField
              name="tone"
              label="Style"
              defaultValue={announcement.tone}
              options={[
                { value: "info", label: "Information" },
                { value: "warning", label: "Warning" },
              ]}
            />
            <TextAreaField
              name="message"
              label="Message"
              hint="Up to 300 characters. Plain words, no links needed."
              defaultValue={announcement.message}
              rows={3}
              maxLength={300}
            />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
