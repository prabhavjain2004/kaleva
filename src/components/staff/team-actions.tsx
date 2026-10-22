"use client";

import { useActionState, useEffect, useState } from "react";
import { MoreHorizontal, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormMessage, SubmitButton, fieldError, fieldValue } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;
type Level = { id: string; name: string };
type Outlet = { id: string; name: string };

/** Choose all outlets or specific ones (UX_1.5.2). */
function OutletScope({
  outlets,
  allBranches,
  branchIds,
}: {
  outlets: Outlet[];
  allBranches: boolean;
  branchIds: string[];
}) {
  const [scope, setScope] = useState<"all" | "some">(
    allBranches || outlets.length <= 1 ? "all" : "some",
  );
  if (outlets.length <= 1) return <input type="hidden" name="branchScope" value="all" />;
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="pb-1 text-sm font-medium">Outlets</legend>
      <RadioGroup
        value={scope}
        onValueChange={(v) => setScope(v as "all" | "some")}
        name="branchScope"
        aria-label="Outlets"
      >
        <div className="flex items-center">
          <RadioGroupItem value="all" id="scope-all" />
          <Label htmlFor="scope-all">All outlets</Label>
        </div>
        <div className="flex items-center">
          <RadioGroupItem value="some" id="scope-some" />
          <Label htmlFor="scope-some">Choose outlets</Label>
        </div>
      </RadioGroup>
      {scope === "some" ? (
        <div className="flex flex-col pl-4">
          {outlets.map((o) => (
            <div key={o.id} className="flex items-center">
              <Checkbox
                id={`outlet-${o.id}`}
                name="branchIds"
                value={o.id}
                defaultChecked={branchIds.includes(o.id)}
              />
              <Label htmlFor={`outlet-${o.id}`}>{o.name}</Label>
            </div>
          ))}
        </div>
      ) : null}
    </fieldset>
  );
}

function LevelSelect({
  levels,
  defaultValue,
  error,
}: {
  levels: Level[];
  defaultValue?: string;
  error?: string | undefined;
}) {
  return (
    <Field label="Access level" htmlFor="permissionSetId" error={error}>
      <Select name="permissionSetId" {...(defaultValue ? { defaultValue } : {})} required>
        <SelectTrigger
          id="permissionSetId"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "permissionSetId-error" : undefined}
        >
          <SelectValue placeholder="Choose an access level" />
        </SelectTrigger>
        <SelectContent>
          {levels.map((l) => (
            <SelectItem key={l.id} value={l.id}>
              {l.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function InviteDialog({
  action,
  levels,
  outlets,
  canInviteAdmin,
}: {
  action: Action;
  levels: Level[];
  outlets: Outlet[];
  canInviteAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(action, IDLE);
  const [kind, setKind] = useState<"staff" | "admin">("staff");
  useEffect(() => {
    if (state.status === "ok") {
      const t = setTimeout(() => setOpen(false), 1800);
      return () => clearTimeout(t);
    }
  }, [state]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus aria-hidden="true" /> Invite team member
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite team member</DialogTitle>
          <DialogDescription>
            They get an email with a link that works once and expires in 3 days.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="flex flex-col gap-4" noValidate>
          <FormMessage state={state} />
          <Field label="Email" htmlFor="invite-email" error={fieldError(state, "email")}>
            <Input
              id="invite-email"
              name="email"
              defaultValue={fieldValue(state, "email")}
              type="email"
              autoComplete="off"
              required
              aria-invalid={fieldError(state, "email") ? true : undefined}
              aria-describedby={fieldError(state, "email") ? "invite-email-error" : undefined}
            />
          </Field>
          {canInviteAdmin ? (
            <fieldset className="flex flex-col gap-1">
              <legend className="pb-1 text-sm font-medium">Role</legend>
              <RadioGroup
                value={kind}
                onValueChange={(v) => setKind(v as "staff" | "admin")}
                name="kind"
                aria-label="Role"
              >
                <div className="flex items-center">
                  <RadioGroupItem value="staff" id="kind-staff" />
                  <Label htmlFor="kind-staff">Team member with an access level</Label>
                </div>
                <div className="flex items-center">
                  <RadioGroupItem value="admin" id="kind-admin" />
                  <Label htmlFor="kind-admin">Admin, who can do everything</Label>
                </div>
              </RadioGroup>
            </fieldset>
          ) : null}
          {kind === "staff" ? (
            <>
              <LevelSelect levels={levels} error={fieldError(state, "permissionSetId")} />
              <OutletScope outlets={outlets} allBranches={false} branchIds={[]} />
            </>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <SubmitButton pendingLabel="Sending">Send invitation</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type MemberRow = {
  userId: string;
  name: string;
  kind: "admin" | "staff";
  isOwner: boolean;
  status: "active" | "inactive";
  isSelf: boolean;
  assignment: {
    id: string;
    permissionSetId: string;
    allBranches: boolean;
    branchIds: string[];
  } | null;
};

export function MemberMenu({
  member,
  levels,
  outlets,
  canManage,
  canMakeAdmin,
  change,
  deactivate,
  reactivate,
  setKind,
}: {
  member: MemberRow;
  levels: Level[];
  outlets: Outlet[];
  canManage: boolean;
  canMakeAdmin: boolean;
  change: Action;
  deactivate: Action;
  reactivate: Action;
  setKind: Action;
}) {
  const [dialog, setDialog] = useState<null | "access" | "deactivate">(null);
  const [reactivateState, reactivateAction] = useActionState(reactivate, IDLE);
  const [kindState, kindAction] = useActionState(setKind, IDLE);
  if (!canManage || member.isSelf || member.isOwner) return null;
  const inactive = member.status === "inactive";
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${member.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {member.kind === "staff" && !inactive ? (
            <DropdownMenuItem onSelect={() => setDialog("access")}>Change access</DropdownMenuItem>
          ) : null}
          {inactive ? (
            <form action={reactivateAction}>
              <input type="hidden" name="userId" value={member.userId} />
              <DropdownMenuItem asChild>
                <button type="submit" className="w-full">
                  Reactivate
                </button>
              </DropdownMenuItem>
            </form>
          ) : (
            <DropdownMenuItem onSelect={() => setDialog("deactivate")}>Deactivate</DropdownMenuItem>
          )}
          {canMakeAdmin && !inactive ? (
            <form action={kindAction}>
              <input type="hidden" name="userId" value={member.userId} />
              <input
                type="hidden"
                name="kind"
                value={member.kind === "admin" ? "staff" : "admin"}
              />
              <DropdownMenuItem asChild>
                <button type="submit" className="w-full">
                  {member.kind === "admin" ? "Make a team member" : "Make an Admin"}
                </button>
              </DropdownMenuItem>
            </form>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="sr-only" role="status">
        {reactivateState.status === "error" ? reactivateState.message : ""}
        {kindState.status === "error" ? kindState.message : ""}
      </div>

      <Dialog open={dialog === "access"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change access for {member.name}</DialogTitle>
            <DialogDescription>
              The change applies on their next action. They stay signed in.
            </DialogDescription>
          </DialogHeader>
          <ChangeAccessForm
            member={member}
            levels={levels}
            outlets={outlets}
            action={change}
            onDone={() => setDialog(null)}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "deactivate"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate {member.name}?</DialogTitle>
            <DialogDescription>
              They lose access right away, including on devices where they are signed in. You can
              reactivate them later.
            </DialogDescription>
          </DialogHeader>
          <DeactivateForm member={member} action={deactivate} onDone={() => setDialog(null)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function ChangeAccessForm({
  member,
  levels,
  outlets,
  action,
  onDone,
}: {
  member: MemberRow;
  levels: Level[];
  outlets: Outlet[];
  action: Action;
  onDone: () => void;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  useEffect(() => {
    if (state.status === "ok") onDone();
  }, [state, onDone]);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="userId" value={member.userId} />
      {member.assignment ? (
        <input type="hidden" name="assignmentId" value={member.assignment.id} />
      ) : null}
      <FormMessage state={state} />
      <LevelSelect
        levels={levels}
        {...(member.assignment ? { defaultValue: member.assignment.permissionSetId } : {})}
        error={fieldError(state, "permissionSetId")}
      />
      <OutletScope
        outlets={outlets}
        allBranches={member.assignment?.allBranches ?? false}
        branchIds={member.assignment?.branchIds ?? []}
      />
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="ghost">Cancel</Button>
        </DialogClose>
        <SubmitButton pendingLabel="Saving">Save access</SubmitButton>
      </DialogFooter>
    </form>
  );
}

function DeactivateForm({
  member,
  action,
  onDone,
}: {
  member: MemberRow;
  action: Action;
  onDone: () => void;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  useEffect(() => {
    if (state.status === "ok") onDone();
  }, [state, onDone]);
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="userId" value={member.userId} />
      <FormMessage state={state} />
      <Field label="Reason (optional)" htmlFor="deactivate-reason" hint="Kept in the activity log.">
        <Input
          id="deactivate-reason"
          name="reason"
          maxLength={200}
          aria-describedby="deactivate-reason-hint"
        />
      </Field>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="ghost">Keep on the team</Button>
        </DialogClose>
        <SubmitButton variant="danger" pendingLabel="Deactivating">
          Deactivate
        </SubmitButton>
      </DialogFooter>
    </form>
  );
}

export function CancelInvitation({
  action,
  invitationId,
  email,
}: {
  action: Action;
  invitationId: string;
  email: string;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction}>
      <input type="hidden" name="invitationId" value={invitationId} />
      <SubmitButton
        variant="ghost"
        size="sm"
        pendingLabel="Cancelling"
        aria-label={`Cancel invitation for ${email}`}
      >
        Cancel invitation
      </SubmitButton>
      {state.status === "error" ? (
        <span role="alert" className="text-sm text-danger">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
