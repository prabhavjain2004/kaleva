import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccessLevelEditor } from "@/components/staff/access-level-editor";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { getPermissionSet, requireTenantContext } from "@/modules/access";
import { isAppError } from "@/lib/errors";
import { isUuid } from "@/lib/id";
import { planLacks } from "../../../module-gate";
import { deleteAccessLevelAction, saveAccessLevelAction } from "../../../actions";

export const metadata: Metadata = { title: "Access level" };
export const dynamic = "force-dynamic";

export default async function EditAccessLevelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="Access levels" />;
  if (!isUuid(id)) notFound();
  const set = await getPermissionSet(ctx, id).catch((e: unknown) => {
    if (isAppError(e) && e.code === "not_found") return null;
    throw e;
  });
  if (!set) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={set.name} description="Changes apply to everyone with this level on their next action." />
      <AccessLevelEditor
        save={saveAccessLevelAction}
        remove={deleteAccessLevelAction}
        initial={{
          id: set.id,
          name: set.name,
          description: set.description,
          permissions: set.permissions,
          limits: set.limits,
        }}
        memberCount={set.memberCount}
        inventoryEnabled={!(await planLacks(ctx, "inventory"))}
      />
    </div>
  );
}
