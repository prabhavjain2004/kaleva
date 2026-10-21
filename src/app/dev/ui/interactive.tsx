"use client";

import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, RadioGroup, RadioGroupItem, Switch } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConnectionBanner } from "@/components/shared/connection-banner";
import { QtyStepper } from "@/components/shared/qty-stepper";

export function InteractiveDemos() {
  const [qty, setQty] = useState(1);
  const [removable, setRemovable] = useState(2);
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(true);
  const [email, setEmail] = useState("");
  const showError = email.length > 0 && !email.includes("@");

  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-6 sm:grid-cols-2">
        <Field
          label="Email"
          htmlFor="demo-email"
          hint="We send a link to confirm it."
          error={showError ? "Enter an email address with an @ sign." : undefined}
        >
          <Input
            id="demo-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={showError}
            aria-describedby={showError ? "demo-email-error" : "demo-email-hint"}
          />
        </Field>
        <Field label="Table area" htmlFor="demo-area">
          <Select defaultValue="indoor">
            <SelectTrigger id="demo-area">
              <SelectValue placeholder="Choose an area" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="indoor">Indoor</SelectItem>
              <SelectItem value="rooftop">Rooftop</SelectItem>
              <SelectItem value="garden">Garden</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-6">
        <div className="flex items-center gap-1">
          <Checkbox
            id="demo-check"
            checked={checked}
            onCheckedChange={(v) => setChecked(v === true)}
          />
          <Label htmlFor="demo-check">Show on the page</Label>
        </div>
        <div className="flex items-center gap-1">
          <Switch
            id="demo-switch"
            checked={on}
            onCheckedChange={setOn}
            aria-label="Staff confirm orders"
          />
          <Label htmlFor="demo-switch">Staff confirm orders: {on ? "On" : "Off"}</Label>
        </div>
        <RadioGroup defaultValue="exclusive" aria-label="Prices" className="flex-row gap-4">
          <div className="flex items-center">
            <RadioGroupItem value="exclusive" id="r1" />
            <Label htmlFor="r1">Tax added at billing</Label>
          </div>
          <div className="flex items-center">
            <RadioGroupItem value="inclusive" id="r2" />
            <Label htmlFor="r2">Tax included</Label>
          </div>
        </RadioGroup>
      </div>

      <div className="flex flex-wrap items-center gap-6">
        <QtyStepper value={qty} onChange={setQty} min={1} itemName="Masala dosa" />
        <QtyStepper
          value={removable}
          onChange={setRemovable}
          min={0}
          removable
          itemName="Filter coffee"
        />
      </div>

      <Tabs defaultValue="items">
        <TabsList>
          <TabsTrigger value="items">Items</TabsTrigger>
          <TabsTrigger value="outlets">Outlet differences</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
        </TabsList>
        <TabsContent value="items">Items tab content.</TabsContent>
        <TabsContent value="outlets">Outlet differences tab content.</TabsContent>
        <TabsContent value="schedule">Schedule tab content.</TabsContent>
      </Tabs>

      <div className="flex flex-wrap items-center gap-3">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline">Open dialog</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Cancel this order?</DialogTitle>
              <DialogDescription>
                The kitchen has not started it yet. The guests are told it was cancelled.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost">Keep order</Button>
              </DialogClose>
              <Button variant="danger">Cancel order</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline">Open sheet</Button>
          </SheetTrigger>
          <SheetContent>
            <SheetTitle className="text-xl font-semibold">Your order</SheetTitle>
            <SheetDescription className="text-sm text-text-muted">
              Review the items before you place the order.
            </SheetDescription>
          </SheetContent>
        </Sheet>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="More actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>Table 4</DropdownMenuLabel>
            <DropdownMenuItem>Move to another table</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem>Close table</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline">Open popover</Button>
          </PopoverTrigger>
          <PopoverContent>Prices are entered in rupees and stored in paise.</PopoverContent>
        </Popover>

        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost">Hover or focus me</Button>
            </TooltipTrigger>
            <TooltipContent>Extra detail only</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      <div className="flex flex-col gap-2 overflow-hidden rounded-(--card-radius) border border-border">
        <ConnectionBanner state="reconnecting" />
        <ConnectionBanner state="offline" onRetry={() => undefined} />
      </div>
    </div>
  );
}
