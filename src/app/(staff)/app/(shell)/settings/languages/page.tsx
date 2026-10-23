import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { NoAccess } from "@/components/shared/page";
import { can, requireTenantContext } from "@/modules/access";
import { listTranslatable } from "@/modules/translations";
import { saveTranslationAction } from "./actions";

export const metadata: Metadata = { title: "Languages" };
export const dynamic = "force-dynamic";

/**
 * Hindi names for the menu (UX_9.7.1). Guests can switch the ordering screen to Hindi. Where a name
 * is left empty, they see the original, so nothing is ever blank. Orders and the kitchen keep the original names.
 */
export default async function LanguagesPage() {
  const ctx = await requireTenantContext();
  if (!can(ctx, "menu.view")) return <NoAccess area="Languages" />;
  const rows = await listTranslatable(ctx);
  const canManage = can(ctx, "menu.manage");
  const categories = rows.filter((r) => r.kind === "category");
  const items = rows.filter((r) => r.kind === "item");
  const translated = rows.filter((r) => r.translatedName).length;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Hindi menu</CardTitle>
          <CardDescription>
            {translated} of {rows.length} names have a Hindi version. Guests who choose हिन्दी on the ordering screen see these. Anything
            you leave empty shows in the original language.
          </CardDescription>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Categories</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          {categories.map((c) => (
            <ActionForm key={c.id} action={saveTranslationAction} submit="Save" pending="Saving" hideSubmit={!canManage} className="py-3 sm:flex-row sm:items-end">
              <input type="hidden" name="kind" value="category" />
              <input type="hidden" name="id" value={c.id} />
              <TextField name="name" label={c.name} lang="hi" defaultValue={c.translatedName} disabled={!canManage} className="flex-1" />
            </ActionForm>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Dishes</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          {items.map((i) => (
            <ActionForm key={i.id} action={saveTranslationAction} submit="Save" pending="Saving" hideSubmit={!canManage} className="py-3">
              <input type="hidden" name="kind" value="item" />
              <input type="hidden" name="id" value={i.id} />
              <TextField name="name" label={i.name} lang="hi" defaultValue={i.translatedName} disabled={!canManage} />
              <TextField name="description" label={i.description ? `Description: ${i.description}` : "Description"} lang="hi" defaultValue={i.translatedDescription} disabled={!canManage} />
            </ActionForm>
          ))}
          {items.length === 0 ? <p className="text-text-muted">No dishes yet.</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}
