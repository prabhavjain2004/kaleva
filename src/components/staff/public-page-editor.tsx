"use client";

import { useId, useState } from "react";
import { ActionForm, SwitchField, TextAreaField, TextField } from "@/components/shared/action-form";
import Image from "next/image";
import { ImageUploader } from "@/components/menu/image-uploader";
import { PhoneFrame } from "@/components/shared/phone-frame";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import type { ActionState } from "@/lib/http/action";
import {
  ACCENT_CHOICES,
  THEME_PRESETS,
  THEME_PRESET_IDS,
  resolveTheme,
  themeStyle,
  validateCustomAccent,
  type AccentId,
  type ThemePresetId,
} from "@/lib/restaurant-theme";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export type PublicPageInitial = {
  published: boolean;
  tagline: string;
  about: string;
  cuisine: string[];
  themePreset: ThemePresetId;
  accent: AccentId | "custom";
  accentCustom: string | null;
  socialLinks: Record<string, string>;
  showContact: boolean;
  logo: { id: string; url: string } | null;
  cover: { id: string; url: string } | null;
};

const SOCIAL: Array<[string, string]> = [
  ["instagram", "Instagram"],
  ["facebook", "Facebook"],
  ["x", "X"],
  ["youtube", "YouTube"],
  ["website", "Website"],
];

/**
 * The public page editor (UX_2.3.2): edit on one side, a phone preview on the other, tabs on a phone. The accent colour is
 * checked for contrast here for a quick answer and again on the server, which is the authority.
 */
export function PublicPageEditor({
  action,
  restaurantName,
  initial,
  canEdit,
}: {
  action: Action;
  restaurantName: string;
  initial: PublicPageInitial;
  canEdit: boolean;
}) {
  const uid = useId();
  const [tagline, setTagline] = useState(initial.tagline);
  const [about, setAbout] = useState(initial.about);
  const [cuisine, setCuisine] = useState(initial.cuisine.join(", "));
  const [preset, setPreset] = useState<ThemePresetId>(initial.themePreset);
  const [accent, setAccent] = useState<AccentId | "custom">(initial.accent);
  const [custom, setCustom] = useState(initial.accentCustom ?? "");
  const [logo, setLogo] = useState(initial.logo);
  const [cover, setCover] = useState(initial.cover);

  const customCheck = accent === "custom" ? validateCustomAccent(custom) : null;
  let style: React.CSSProperties = {};
  try {
    const theme = resolveTheme(preset, accent === "custom" ? { custom } : accent);
    style = themeStyle(theme) as React.CSSProperties;
  } catch {
    style = themeStyle(resolveTheme(preset, "teal")) as React.CSSProperties;
  }
  const tags = cuisine
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean)
    .slice(0, 6);

  const preview = (
    <PhoneFrame label="Preview of your public page" style={style}>
      <div
        className="flex flex-1 flex-col gap-3 p-4"
        style={{ fontFamily: "var(--font-restaurant-body)" }}
      >
        <div className="-mx-4 -mt-1 flex flex-col gap-2 bg-restaurant-accent px-4 py-6 text-restaurant-on-accent">
          {logo ? (
            <Image
              src={logo.url}
              alt=""
              width={48}
              height={48}
              className="size-12 rounded-full bg-surface object-cover"
            />
          ) : null}
          <p
            className="text-2xl font-semibold"
            style={{ fontFamily: "var(--font-restaurant-heading)" }}
          >
            {restaurantName}
          </p>
          {tagline ? <p className="mt-1 text-base">{tagline}</p> : null}
        </div>
        {tags.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <li
                key={t}
                className="rounded-(--chip-radius) border border-border-strong px-2.5 py-0.5 text-sm"
              >
                {t}
              </li>
            ))}
          </ul>
        ) : null}
        {about ? (
          <p className="text-base">{about}</p>
        ) : (
          <p className="text-sm text-text-muted">Your story shows here.</p>
        )}
        <span className="mt-auto inline-flex h-11 items-center justify-center rounded-(--button-radius) bg-restaurant-accent px-4 text-base font-medium text-restaurant-on-accent">
          View menu
        </span>
      </div>
    </PhoneFrame>
  );

  return (
    <Tabs defaultValue="edit" className="flex flex-col gap-4">
      <TabsList className="md:hidden">
        <TabsTrigger value="edit">Edit</TabsTrigger>
        <TabsTrigger value="preview">Preview</TabsTrigger>
      </TabsList>
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_18rem]">
        <TabsContent
          value="edit"
          forceMount
          className="data-[state=inactive]:hidden md:data-[state=inactive]:block"
        >
          <ActionForm action={action} hideSubmit={!canEdit} submit="Save public page">
            <SwitchField
              name="published"
              label="Show my public page"
              description="When off, guests who open your address are told the restaurant could not be found."
              defaultChecked={initial.published}
              disabled={!canEdit}
            />
            <TextField
              name="tagline"
              label="Tagline"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              maxLength={100}
              hint="One line under your name."
              disabled={!canEdit}
            />
            <TextAreaField
              name="about"
              label="About"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              maxLength={1000}
              disabled={!canEdit}
            />
            <TextField
              name="cuisine"
              label="Cuisine tags"
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              hint="Up to 6, separated by commas. For example: South Indian, Coffee."
              disabled={!canEdit}
            />

            <div className="grid gap-6 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Logo</p>
                <ImageUploader
                  value={logo}
                  onChange={setLogo}
                  purpose="brand"
                  shape="logo"
                  noun="logo"
                  disabled={!canEdit}
                />
                <input type="hidden" name="logoMediaId" value={logo?.id ?? ""} />
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Cover photo</p>
                <ImageUploader
                  value={cover}
                  onChange={setCover}
                  purpose="brand"
                  shape="cover"
                  noun="cover photo"
                  disabled={!canEdit}
                />
                <input type="hidden" name="coverMediaId" value={cover?.id ?? ""} />
              </div>
            </div>

            <fieldset className="flex flex-col gap-2" disabled={!canEdit}>
              <legend className="mb-1 text-sm font-medium">Style</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {THEME_PRESET_IDS.map((id) => (
                  <label key={id} className="relative block cursor-pointer">
                    <input
                      type="radio"
                      name="themePreset"
                      value={id}
                      checked={preset === id}
                      onChange={() => setPreset(id)}
                      className="peer sr-only"
                    />
                    <span className="flex min-h-14 flex-col justify-center rounded-(--card-radius) border border-border-strong bg-surface px-4 py-3 peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
                      <span className="text-base font-medium">{THEME_PRESETS[id].label}</span>
                      <span className="text-sm text-text-muted">{THEME_PRESETS[id].feel}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2" disabled={!canEdit}>
              <legend className="mb-1 text-sm font-medium">Accent colour</legend>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(ACCENT_CHOICES) as AccentId[]).map((id) => (
                  <label key={id} className="relative block cursor-pointer">
                    <input
                      type="radio"
                      name="accent"
                      value={id}
                      checked={accent === id}
                      onChange={() => setAccent(id)}
                      className="peer sr-only"
                    />
                    <span className="flex min-h-11 items-center gap-2 rounded-(--button-radius) border border-border-strong bg-surface px-3 peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
                      <span
                        className="size-5 rounded-full border border-border-strong"
                        style={{ backgroundColor: ACCENT_CHOICES[id].hex }}
                        aria-hidden="true"
                      />
                      <span className="text-base">{ACCENT_CHOICES[id].label}</span>
                    </span>
                  </label>
                ))}
                <label className="relative block cursor-pointer">
                  <input
                    type="radio"
                    name="accent"
                    value="custom"
                    checked={accent === "custom"}
                    onChange={() => setAccent("custom")}
                    className="peer sr-only"
                  />
                  <span className="flex min-h-11 items-center rounded-(--button-radius) border border-border-strong bg-surface px-3 text-base peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
                    My own colour
                  </span>
                </label>
              </div>
              {accent === "custom" ? (
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${uid}-custom`} className="text-sm font-medium">
                    Colour (six hex digits)
                  </label>
                  <input
                    id={`${uid}-custom`}
                    name="accentCustom"
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    aria-describedby={`${uid}-custom-note`}
                    className="h-(--input-height) w-48 rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text"
                  />
                  <p
                    id={`${uid}-custom-note`}
                    className={cn(
                      "text-sm",
                      customCheck && !customCheck.ok ? "text-danger" : "text-text-muted",
                    )}
                  >
                    {customCheck
                      ? customCheck.ok
                        ? "Readable. We pick the text colour for you."
                        : customCheck.reason
                      : ""}
                  </p>
                </div>
              ) : null}
            </fieldset>

            <SwitchField
              name="showContact"
              label="Show address, hours and phone"
              description="Taken from your outlet details."
              defaultChecked={initial.showContact}
              disabled={!canEdit}
            />

            <fieldset className="flex flex-col gap-3" disabled={!canEdit}>
              <legend className="mb-1 text-sm font-medium">Links</legend>
              {SOCIAL.map(([key, label]) => (
                <TextField
                  key={key}
                  name={`social_${key}`}
                  label={label}
                  defaultValue={initial.socialLinks[key] ?? ""}
                  type="url"
                  placeholder="https://"
                />
              ))}
            </fieldset>
          </ActionForm>
        </TabsContent>
        <aside className="hidden md:block">{preview}</aside>
        <TabsContent value="preview" className="md:hidden">
          {preview}
        </TabsContent>
      </div>
    </Tabs>
  );
}
