import type { Metadata } from "next";
import { AccessLevelEditor } from "@/components/staff/access-level-editor";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { requireTenantContext } from "@/modules/access";
import { planLacks } from "../../../module-gate";
import { saveAccessLevelAction } from "../../../actions";

export const metadata: Metadata = { title: "New access level" };
export const dynamic = "force-dynamic";

export default async function NewAccessLevelPage() {
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="Access levels" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New access level" description="Choose what people with this level can do." />
      <AccessLevelEditor
        save={saveAccessLevelAction}
        initial={{ name: "", description: "", permissions: [], limits: {} }}
        memberCount={0}
        inventoryEnabled={!(await planLacks(ctx, "inventory"))}
      />
    </div>
  );
}
