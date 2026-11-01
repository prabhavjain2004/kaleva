import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, SelectField, TextField } from "@/components/shared/action-form";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { can, requireTenantContext } from "@/modules/access";
import { getRecipe, listIngredients } from "@/modules/inventory";
import { getBuilderMenu } from "@/modules/menu";
import { planLacks, UpgradeNotice } from "../../../module-gate";
import { resolveActiveOutlet } from "../../../active-outlet";
import { saveRecipeAction } from "../actions";

export const metadata: Metadata = { title: "Recipes" };
export const dynamic = "force-dynamic";

const EXTRA_ROWS = 3;

/** What each dish uses (Tech_9.1.1). When stock deduction is on, a confirmed order takes these quantities off the shelf. */
export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active || !can(ctx, "inventory.view", { branchId: active.id })) return <NoAccess area="Recipes" />;
  if (await planLacks(ctx, "inventory")) return <UpgradeNotice what="Recipes" addon="inventory" />;

  const { item: selectedId } = await searchParams;
  const [menu, ingredients] = await Promise.all([getBuilderMenu(ctx), listIngredients(ctx, active.id)]);
  const selected = menu.items.find((i) => i.id === selectedId) ?? null;
  const recipe = selected ? await getRecipe(ctx, selected.id) : [];
  const canManage = can(ctx, "inventory.manage");
  const options = [{ value: "", label: "Choose an item" }, ...ingredients.filter((i) => i.active).map((i) => ({ value: i.id, label: `${i.name} (${i.unit})` }))];
  const rows = recipe.length + EXTRA_ROWS;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Recipes"
        description="Say what one portion of a dish uses. Stock follows orders only when automatic deduction is switched on for your restaurant."
        actions={
          <Link href="/app/inventory" className="text-primary underline underline-offset-4">
            Back to stock
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Dishes</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex max-h-[60vh] flex-col overflow-y-auto">
              {menu.items.map((i) => (
                <li key={i.id}>
                  <Link
                    href={`/app/inventory/recipes?item=${i.id}`}
                    aria-current={i.id === selected?.id ? "page" : undefined}
                    className={`block min-h-11 rounded-(--button-radius) px-3 py-2 hover:bg-surface-sunken ${i.id === selected?.id ? "bg-primary-soft font-medium text-primary" : ""}`}
                  >
                    {i.name}
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{selected ? selected.name : "Choose a dish"}</CardTitle>
            <CardDescription>Quantities are for one portion, in the unit each item is counted in.</CardDescription>
          </CardHeader>
          <CardContent>
            {!selected ? (
              <p className="text-text-muted">Pick a dish on the left.</p>
            ) : ingredients.length === 0 ? (
              <p className="text-text-muted">Add stock items first, then come back to write the recipe.</p>
            ) : (
              <ActionForm action={saveRecipeAction} submit="Save recipe" pending="Saving" hideSubmit={!canManage}>
                <input type="hidden" name="menuItemId" value={selected.id} />
                {Array.from({ length: rows }, (_, i) => (
                  <div key={i} className="grid gap-3 sm:grid-cols-[1fr_9rem]">
                    <SelectField name={`ingredient_${i}`} label={i === 0 ? "Item" : `Item ${i + 1}`} options={options} defaultValue={recipe[i]?.ingredientId ?? ""} disabled={!canManage} />
                    <TextField name={`quantity_${i}`} label="Quantity" type="number" step="0.001" min="0" defaultValue={recipe[i] ? recipe[i]!.quantityMilli / 1000 : ""} disabled={!canManage} />
                  </div>
                ))}
              </ActionForm>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
