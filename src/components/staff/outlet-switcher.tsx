"use client";

import { useActionState, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { switchOutletAction } from "@/app/(staff)/app/actions";
import { IDLE } from "@/lib/http/action";

/**
 * Shown only in multi-outlet mode (UX_1.2.3). The current outlet is always visible. The choice is stored
 * in a cookie and checked against the person's reachable outlets on every use, so it carries no authority.
 */
const ALL = "__all__";

export function OutletSwitcher({
  outlets,
  activeId,
  showAll = false,
}: {
  outlets: { id: string; name: string }[];
  activeId: string;
  /** Adds "All outlets", which opens the read-only view across outlets. */
  showAll?: boolean;
}) {
  const router = useRouter();
  const onAll = usePathname().startsWith("/app/business");
  const [, action] = useActionState(switchOutletAction, IDLE);
  const formRef = useRef<HTMLFormElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  return (
    <form ref={formRef} action={action}>
      <input ref={valueRef} type="hidden" name="branchId" defaultValue={activeId} />
      <Select
        value={showAll && onAll ? ALL : activeId}
        onValueChange={(v) => {
          if (v === ALL) {
            router.push("/app/business");
            return;
          }
          if (valueRef.current) valueRef.current.value = v;
          formRef.current?.requestSubmit();
        }}
      >
        <SelectTrigger aria-label="Outlet">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {showAll ? <SelectItem value={ALL}>All outlets</SelectItem> : null}
          {outlets.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </form>
  );
}
