import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Camera, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionForm, SelectField, TextField } from "@/components/shared/action-form";
import { SubmitButton } from "@/components/shared/form";
import { ChoiceCards } from "@/components/shared/choice-cards";
import { QrCard } from "@/components/shared/qr-card";
import { HandleField } from "@/components/staff/handle-field";
import { HelpDialog } from "@/components/staff/help-dialog";
import { HoursEditor } from "@/components/staff/hours-editor";
import { SetupStepper } from "@/components/staff/setup-stepper";
import { TableGroupsEditor } from "@/components/staff/table-groups-editor";
import { AboutAnswers, KitchenAnswers, TaxAnswers } from "@/components/staff/setup-steps";
import { forTenant, requireTenantContext } from "@/modules/access";
import { getBuilderMenu } from "@/modules/menu";
import { TEAM_SIZES, getOnboarding, hasPublishedMenu, recordStepViewed, stepDefinition, suggestedCounters, wantsCounter, type StepId } from "@/modules/onboarding";
import { getOutletSettings, listOutlets } from "@/modules/outlets";
import { getCurrentHandle } from "@/modules/publicpage";
import { getCounterQr, listTables } from "@/modules/tables";
import { getTaxDetails } from "@/modules/taxes";
import { INDIAN_STATE_OPTIONS, matchIndianState } from "@/lib/indian-states";
import { publicHost } from "@/lib/public-url";
import { saveAboutStepAction, saveKitchenStepAction, saveMenuStepAction, saveOutletStepAction, saveTablesStepAction, saveTaxesStepAction, saveTeamStepAction, skipStepAction } from "./actions";

export const metadata: Metadata = { title: "Set up your restaurant" };
export const dynamic = "force-dynamic";

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const ctx = await requireTenantContext();
  const state = await getOnboarding(ctx);
  const { step: asked } = await searchParams;
  const requested = asked && state.steps.some((s) => s.id === asked) ? (asked as StepId) : null;
  const current = requested ?? state.currentStep;
  if (!current) redirect("/app/dashboard");
  const def = stepDefinition(current);
  if (!def) redirect("/app/dashboard");
  await recordStepViewed(ctx, current);

  const shown = state.steps.find((s) => s.id === current);
  const status = shown?.status ?? "todo";
  // The tables step is worded for the way guests order (counter-service.md D1), so title and reason come from the step as shown.
  const title = shown?.title ?? def.title;
  const why = shown?.why ?? def.why;

  return (
    <div className="grid gap-6 md:grid-cols-[16rem_minmax(0,1fr)] md:gap-10">
      <aside>
        <SetupStepper state={state} current={current} />
      </aside>
      <section className="flex max-w-xl flex-col gap-5" aria-labelledby="step-title">
        {state.welcomeBack && !requested ? <p className="text-text-muted">Welcome back. You are on {title.toLowerCase()}.</p> : null}
        <div className="flex flex-col gap-1">
          <h1 id="step-title" className="text-2xl font-semibold">
            {title}
          </h1>
          <p className="text-text-muted">{why}</p>
          {def.requiredForGoLive ? <p className="text-sm text-text-muted">Needed before you can take orders.</p> : <p className="text-sm text-text-muted">You can skip this and finish it later.</p>}
        </div>
        {await stepBody(ctx, current, state, status)}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <HelpDialog step={title} />
          {!def.requiredForGoLive ? (
            <ActionForm action={skipStepAction} hideSubmit className="gap-0">
              <input type="hidden" name="step" value={current} />
              <SubmitButton variant="link" pendingLabel="Skipping">
                Skip for now
              </SubmitButton>
            </ActionForm>
          ) : null}
        </div>
      </section>
    </div>
  );
}

type Ctx = Awaited<ReturnType<typeof requireTenantContext>>;
type State = Awaited<ReturnType<typeof getOnboarding>>;

async function stepBody(ctx: Ctx, step: StepId, state: State, status: string) {
  const profile = state.profile;
  const submit = status === "done" ? "Save and continue" : "Continue";
  switch (step) {
    case "about": {
      const handle = await getCurrentHandle(ctx);
      return (
        <ActionForm action={saveAboutStepAction} submit={submit} pending="Saving">
          <TextField name="name" label="Restaurant name" defaultValue={profile.name} autoComplete="organization" required />
          <AboutAnswers venueType={profile.venueType} outletBand={profile.outletBand} menuSameness={profile.menuSameness} serviceStyle={profile.serviceStyle} />
          <HandleField prefix={publicHost()} defaultValue={handle ?? ""} changing={Boolean(handle)} />
        </ActionForm>
      );
    }
    case "outlet": {
      const outlet = (await listOutlets(ctx))[0];
      if (!outlet) return null;
      const view = await getOutletSettings(ctx, outlet.id);
      const d = view.details;
      return (
        <ActionForm action={saveOutletStepAction} submit={submit} pending="Saving">
          <TextField name="name" label="Outlet name" defaultValue={d.name} required />
          <TextField name="addressLine1" label="Address" defaultValue={d.addressLine1} autoComplete="address-line1" />
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField name="city" label="City" defaultValue={d.city} autoComplete="address-level2" />
            <SelectField name="state" label="State" defaultValue={matchIndianState(d.state) ?? ""} options={INDIAN_STATE_OPTIONS} autoComplete="address-level1" />
            <TextField name="postalCode" label="PIN code" defaultValue={d.postalCode} autoComplete="postal-code" inputMode="numeric" />
          </div>
          <input type="hidden" name="timezone" value={d.timezone} />
          <div className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">Opening hours</h2>
            <p className="text-sm text-text-muted">Leave empty to take orders at any time. Use &ldquo;Open every day&rdquo; for the same hours all week.</p>
            <HoursEditor branchId={d.id} initial={view.hours} />
          </div>
        </ActionForm>
      );
    }
    case "kitchen": {
      const outlet = (await listOutlets(ctx))[0];
      if (!outlet) return null;
      const view = await getOutletSettings(ctx, outlet.id);
      return (
        <ActionForm action={saveKitchenStepAction} submit={submit} pending="Saving">
          <KitchenAnswers prepStyle={profile.prepStyle} suggested={suggestedCounters(profile.venueType)} confirmation={view.settings.orderConfirmationRequired} />
        </ActionForm>
      );
    }
    case "tables": {
      const outlet = (await listOutlets(ctx))[0];
      if (!outlet) return null;
      const style = profile.serviceStyle;
      const [tableList, counterQr] = await Promise.all([
        listTables(ctx, outlet.id),
        wantsCounter(style) ? getCounterQr(ctx, outlet.id) : Promise.resolve(null),
      ]);
      // Only real tables count here: the Counter QR is not a table.
      const live = tableList.filter((t) => t.hasLiveQr).length;
      if (style === "counter") {
        return (
          <div className="flex flex-col gap-4">
            <p>
              {counterQr
                ? "This is your Counter QR code. Print it and stick it where guests queue. Each guest who scans it gets their own order and a token number."
                : "We make your Counter QR code when you continue. Print it from the Counter screen and stick it where guests queue."}
            </p>
            {counterQr ? (
              <div className="flex flex-col items-start gap-3">
                <QrCard label={counterQr.label} svg={counterQr.svg} className="w-full max-w-xs" />
                <Button asChild variant="outline">
                  <a href={`/app/tables/print?table=${counterQr.tableId}`} target="_blank" rel="noreferrer">
                    <Printer aria-hidden="true" />
                    Print the Counter QR code
                  </a>
                </Button>
              </div>
            ) : null}
            <ActionForm action={saveTablesStepAction} submit="Continue" pending="Saving" />
          </div>
        );
      }
      if (live > 0) {
        return (
          <div className="flex flex-col gap-4">
            <p>
              You have {live} {live === 1 ? "table" : "tables"} with QR codes. Print them now or add more any time on the Tables screen.
              {style === "both" ? " Your Counter QR code is made when you continue." : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <a href="/app/tables/print" target="_blank" rel="noreferrer">
                  <Printer aria-hidden="true" />
                  Print QR codes
                </a>
              </Button>
              <Button asChild variant="outline">
                <Link href="/app/tables">Manage tables</Link>
              </Button>
            </div>
            <ActionForm action={saveTablesStepAction} submit="Continue" pending="Saving" />
          </div>
        );
      }
      return (
        <ActionForm action={saveTablesStepAction} submit="Create tables" pending="Creating">
          <p className="text-sm text-text-muted">Not every table seats the same? Add a row for each size, for example 5 tables with 4 seats and 6 tables with 6 seats.</p>
          <TableGroupsEditor />
          <p className="text-sm text-text-muted">Areas are for example Indoor, Rooftop or Garden. You can add more areas later.</p>
          {style === "both" ? <p className="text-sm text-text-muted">Your Counter QR code is made for you when you continue.</p> : null}
        </ActionForm>
      );
    }
    case "taxes": {
      const outlet = (await listOutlets(ctx))[0];
      if (!outlet) return null;
      const [details, view] = await Promise.all([getTaxDetails(ctx), getOutletSettings(ctx, outlet.id)]);
      return (
        <ActionForm action={saveTaxesStepAction} submit={submit} pending="Saving">
          <TaxAnswers registered={details.gstRegistered} legalName={details.legalName} gstin={details.gstin} includesTax={view.settings.pricesIncludeTax} />
        </ActionForm>
      );
    }
    case "menu": {
      const [ready, menu] = await Promise.all([forTenant(ctx, (tx) => hasPublishedMenu(tx)), getBuilderMenu(ctx)]);
      if (ready) {
        const published = menu.items.filter((i) => i.status === "published").length;
        return (
          <div className="flex flex-col gap-4">
            <p>
              Your menu has {published} {published === 1 ? "item" : "items"} guests can order. Add more or change prices any time on the Menu screen.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href="/app/menu">Open the menu</Link>
              </Button>
            </div>
            <ActionForm action={saveMenuStepAction} submit="Continue" pending="Saving" />
          </div>
        );
      }
      return (
        <div className="flex flex-col gap-4">
          <p>
            {menu.items.length > 0
              ? "You have added items, but none is published yet. Publish an item so guests can see it."
              : "Take photos of your menu or upload a PDF. We read every dish for you, and you check them before anything is added. Come back to this page when at least one item is published."}
          </p>
          <div className="flex flex-col items-start gap-2">
            <Button asChild>
              <Link href="/app/menu/import/photo">
                <Camera aria-hidden="true" />
                Upload photos or a PDF
              </Link>
            </Button>
            <Button asChild variant="link">
              <Link href="/app/menu?manual=1">I want to add my menu manually</Link>
            </Button>
          </div>
          <p className="text-sm text-text-muted">
            You can find this step again from the Continue setup button on the overview.
          </p>
        </div>
      );
    }
    case "team":
      return (
        <ActionForm action={saveTeamStepAction} submit={submit} pending="Saving">
          <ChoiceCards name="teamSize" legend="Who will use Kaleva?" defaultValue={profile.teamSize ?? "small"} options={TEAM_SIZES.map((t) => ({ value: t.value, label: t.label }))} />
          <p className="text-sm text-text-muted">
            We suggest the right access levels for your team. You can invite people from the{" "}
            <Link href="/app/team" className="font-medium text-primary underline underline-offset-4">
              Team screen
            </Link>{" "}
            whenever you are ready.
          </p>
        </ActionForm>
      );
    default:
      return null;
  }
}
