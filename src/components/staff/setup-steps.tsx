"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Switch } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ChoiceCards } from "@/components/shared/choice-cards";
import { TextField } from "@/components/shared/action-form";
import { CounterPicker } from "@/components/staff/counter-picker";
import { MENU_SAMENESS, OUTLET_BANDS, PREP_STYLES, SERVICE_STYLES, VENUE_TYPES } from "@/modules/onboarding/client";

/**
 * Questions 1 to 4 of the wizard: the kind of place, how many outlets, (for several) whether the menu is the same, and how
 * guests get their order. The last one decides whether the setup makes tables, a Counter QR code, or both.
 */
export function AboutAnswers({
  venueType,
  outletBand,
  menuSameness,
  serviceStyle,
}: {
  venueType: string | null;
  outletBand: string | null;
  menuSameness: string | null;
  serviceStyle: string | null;
}) {
  const [band, setBand] = useState(outletBand ?? "one");
  return (
    <>
      <ChoiceCards
        name="venueType"
        legend="What kind of place is it?"
        columns={2}
        defaultValue={venueType ?? "restaurant"}
        options={VENUE_TYPES.map((v) => ({ value: v.value, label: v.label }))}
      />
      <ChoiceCards
        name="outletBand"
        legend="How many outlets do you run?"
        defaultValue={outletBand ?? "one"}
        onValueChange={setBand}
        options={OUTLET_BANDS.map((v) => ({ value: v.value, label: v.label }))}
      />
      <p className="-mt-2 text-sm text-text-muted">
        This sets up your dashboard the right way. You can add more later.
      </p>
      {band !== "one" ? (
        <ChoiceCards
          name="menuSameness"
          legend="Is the menu the same at every outlet?"
          defaultValue={menuSameness ?? "same"}
          options={MENU_SAMENESS.map((v) => ({ value: v.value, label: v.label }))}
        />
      ) : null}
      <ChoiceCards
        name="serviceStyle"
        legend="How do your guests get their order?"
        defaultValue={serviceStyle ?? "table"}
        options={SERVICE_STYLES.map((v) => ({ value: v.value, label: v.label, description: v.description }))}
      />
    </>
  );
}

/** The kitchen question, suggested counters for several, and the order confirmation switch with a sentence for each position. */
export function KitchenAnswers({
  prepStyle,
  suggested,
  confirmation,
}: {
  prepStyle: string | null;
  suggested: string[];
  confirmation: boolean;
}) {
  const [style, setStyle] = useState(prepStyle ?? "one_kitchen");
  const [confirm, setConfirm] = useState(confirmation);
  return (
    <>
      <ChoiceCards
        name="prepStyle"
        legend="How is food prepared?"
        defaultValue={prepStyle ?? "one_kitchen"}
        onValueChange={setStyle}
        options={PREP_STYLES.map((v) => ({ value: v.value, label: v.label }))}
      />
      <p className="-mt-2 text-sm text-text-muted">
        If you have one kitchen, we keep things simple. If you have several counters, orders go to
        the right one.
      </p>
      {style === "several_counters" ? <CounterPicker suggested={suggested} /> : null}
      <div className="flex items-start gap-3">
        <input type="hidden" name="orderConfirmationRequired" value={confirm ? "on" : ""} />
        <Switch
          id="setup-confirm"
          checked={confirm}
          onCheckedChange={setConfirm}
          aria-describedby="setup-confirm-desc"
        />
        <div className="flex flex-col gap-0.5 pt-2.5">
          <Label htmlFor="setup-confirm">Staff confirm orders before they go to the kitchen</Label>
          <p id="setup-confirm-desc" className="text-sm text-text-muted">
            {confirm
              ? "On: new customer orders wait for your team to confirm them."
              : "Off: orders go straight to the kitchen."}{" "}
            You can change this any time in Settings.
          </p>
        </div>
      </div>
    </>
  );
}

/**
 * The tax questions: GST registration with the fields it needs, then, only for a registered restaurant, whether menu
 * prices include tax with a live example. A restaurant that is not registered has no tax lines, so the second question
 * is not asked. Settings reuses this to turn GST on later, and asks the prices question only at that moment
 * (`askPrices`), because afterwards the Menu prices and tax card owns it.
 */
export function TaxAnswers({
  registered,
  legalName,
  gstin,
  includesTax,
  askPrices = true,
}: {
  registered: boolean | null;
  legalName: string | null;
  gstin: string | null;
  includesTax: boolean;
  askPrices?: boolean;
}) {
  const [yes, setYes] = useState(registered === true);
  const [mode, setMode] = useState(includesTax ? "include" : "exclude");
  return (
    <>
      <ChoiceCards
        name="gstRegistered"
        legend="Are you registered for GST?"
        columns={2}
        defaultValue={registered === true ? "yes" : "no"}
        onValueChange={(v) => setYes(v === "yes")}
        options={[
          { value: "yes", label: "Yes", description: "We add taxes to your bills." },
          { value: "no", label: "No", description: "Your bills have no tax lines." },
        ]}
      />
      {yes ? (
        <>
          <TextField
            name="legalName"
            label="Legal name on the registration"
            defaultValue={legalName}
            autoComplete="organization"
          />
          <TextField
            name="gstin"
            label="GSTIN"
            defaultValue={gstin}
            hint="15 characters, for example 27AAPFU0939F1ZV."
            autoCapitalize="characters"
            className="max-w-sm"
          />
        </>
      ) : null}
      {yes && askPrices ? (
        <>
          <ChoiceCards
            name="pricesIncludeTax"
            legend="Do your menu prices include tax?"
            defaultValue={mode}
            onValueChange={setMode}
            options={[
              {
                value: "exclude",
                label: "No, tax is added at billing",
                description: "Most restaurants choose this.",
              },
              { value: "include", label: "Yes, prices include tax" },
            ]}
          />
          <Alert tone="info" title="How a Rs 100 item looks">
            {mode === "include"
              ? "A Rs 100 item shows as Rs 100 including tax."
              : "A Rs 100 item shows as Rs 100 and tax is added at billing."}
          </Alert>
        </>
      ) : null}
    </>
  );
}
