import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { devUiEnabled } from "@/lib/flags";
import {
  ACCENT_CHOICES,
  THEME_PRESETS,
  resolveTheme,
  themeStyle,
  type AccentId,
  type ThemePresetId,
} from "@/lib/restaurant-theme";
import { restaurantFontClasses } from "@/lib/fonts";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { EmptyState, ErrorState } from "@/components/shared/state-panels";
import { MoneyText } from "@/components/shared/money-text";
import { STATUS_PRESENTATION, StatusChip } from "@/components/shared/status-chip";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { TicketSlip } from "@/components/shared/ticket-slip";
import { InteractiveDemos } from "./interactive";

export const metadata: Metadata = {
  title: "Component gallery",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const swatches = [
  ["bg", "Page"],
  ["surface", "Surface"],
  ["surface-sunken", "Sunken"],
  ["border", "Border"],
  ["primary", "Primary"],
  ["accent", "Accent"],
  ["success", "Success"],
  ["warning", "Warning"],
  ["danger", "Danger"],
  ["info", "Info"],
] as const;

function Section({
  title,
  id,
  children,
}: {
  title: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="border-b border-border pb-2 text-2xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Gallery() {
  return (
    <div className="flex flex-col gap-12">
      <Section title="Colour" id="colour">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {swatches.map(([token, label]) => (
            <li key={token} className="flex flex-col gap-1.5">
              <span
                className="h-12 rounded-(--radius-control) border border-border"
                style={{ background: `var(--color-${token})` }}
              />
              <span className="text-sm">{label}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Type" id="type">
        <div className="flex flex-col gap-2">
          <p className="text-5xl font-semibold">Interface heading</p>
          <p className="text-2xl font-semibold">Section heading</p>
          <p className="text-base">
            Body text at 16 pixels, line height 1.5. Inputs stay at 16 pixels so phones do not zoom.
          </p>
          <p className="text-sm text-text-muted">Secondary text at 14 pixels</p>
          <p className="font-mono text-lg tabular">Order #042 · ₹1,24,350.00 · 12:07</p>
          <p className="font-display text-4xl font-bold">Landing display face</p>
        </div>
      </Section>

      <Section title="Buttons" id="buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Place order</Button>
          <Button variant="secondary">Save draft</Button>
          <Button variant="outline">Edit item</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger">Cancel order</Button>
          <Button variant="link">Read the terms</Button>
          <Button disabled>Place order</Button>
          <Button size="lg">
            <Plus /> Add to order
          </Button>
          <Button size="sm">Small</Button>
          <Button size="icon" aria-label="Add">
            <Plus />
          </Button>
        </div>
      </Section>

      <Section title="Fields" id="fields">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Restaurant name" htmlFor="g-name" hint="Shown on your public page.">
            <Input id="g-name" defaultValue="Hotel Deepali" aria-describedby="g-name-hint" />
          </Field>
          <Field
            label="Page address"
            htmlFor="g-handle"
            error="That address is taken. Try hoteldeepali-pune."
          >
            <Input
              id="g-handle"
              defaultValue="hoteldeepali"
              aria-invalid="true"
              aria-describedby="g-handle-error"
            />
          </Field>
          <Field label="Disabled" htmlFor="g-disabled">
            <Input id="g-disabled" disabled defaultValue="Cannot change" />
          </Field>
          <Field label="Notes for the kitchen" htmlFor="g-notes">
            <Textarea id="g-notes" placeholder="Less spicy, no onion" />
          </Field>
        </div>
      </Section>

      <Section title="Interactive" id="interactive">
        <InteractiveDemos />
      </Section>

      <Section title="Status" id="status">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(STATUS_PRESENTATION) as (keyof typeof STATUS_PRESENTATION)[]).map((s) => (
            <StatusChip key={s} state={s} />
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge>Neutral</Badge>
          <Badge tone="primary">Primary</Badge>
          <Badge tone="success">Success</Badge>
          <Badge tone="warning">Warning</Badge>
          <Badge tone="danger">Danger</Badge>
          <Badge tone="info">Info</Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Alert tone="info" title="Orders wait for approval">
            Staff confirm each order before it reaches the kitchen.
          </Alert>
          <Alert tone="success" title="Order confirmed">
            The kitchen has it.
          </Alert>
          <Alert tone="warning" title="Waiting for 6 minutes">
            Confirm or decline this order.
          </Alert>
          <Alert tone="danger" title="Payment not saved">
            The amount is more than the bill. Check the amount and try again.
          </Alert>
        </div>
      </Section>

      <Section title="Money and menu marks" id="money">
        <div className="flex flex-wrap items-center gap-6">
          <MoneyText paise={12345650} />
          <MoneyText paise={-5000} />
          <MoneyText paise={24900} trimZeroDecimals />
          <span className="flex items-center gap-2">
            <DietaryMark kind="veg" /> Veg
          </span>
          <span className="flex items-center gap-2">
            <DietaryMark kind="non_veg" /> Non-veg
          </span>
          <span className="flex items-center gap-2">
            <DietaryMark kind="egg" /> Egg
          </span>
        </div>
      </Section>

      <Section title="Ticket slip" id="ticket">
        <div className="grid max-w-3xl gap-6 sm:grid-cols-2">
          <TicketSlip>
            <TicketSlip.Header
              number="042"
              time="7:42 pm"
              trailing={<StatusChip state="in_preparation" />}
            />
            <TicketSlip.Body>
              <p className="flex justify-between">
                <span>2 × Masala dosa</span>
                <MoneyText paise={24000} />
              </p>
              <p className="flex justify-between">
                <span>1 × Filter coffee</span>
                <MoneyText paise={6000} />
              </p>
              <p className="text-sm text-text-muted">Less spicy</p>
            </TicketSlip.Body>
            <TicketSlip.Footer>
              <span className="text-sm text-text-muted">Table 4 · Arjun</span>
              <MoneyText paise={30000} className="font-medium" />
            </TicketSlip.Footer>
          </TicketSlip>
          <TicketSlip>
            <TicketSlip.Header
              number="043"
              time="7:45 pm"
              trailing={<StatusChip state="pending_confirmation" />}
            />
            <TicketSlip.Body>
              <p className="flex justify-between">
                <span>1 × Paneer tikka</span>
                <MoneyText paise={32000} />
              </p>
            </TicketSlip.Body>
          </TicketSlip>
        </div>
      </Section>

      <Section title="Table" id="table">
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Table</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Table 1</TableCell>
                <TableCell>
                  <StatusChip state="served" />
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText paise={84000} />
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell>Table 2</TableCell>
                <TableCell>
                  <StatusChip state="ready" />
                </TableCell>
                <TableCell className="text-right">
                  <MoneyText paise={129900} />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </Card>
      </Section>

      <Section title="Loading, empty and error" id="states">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Loading</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Empty</CardTitle>
              <CardDescription>Invite an action.</CardDescription>
            </CardHeader>
            <EmptyState
              title="No tables yet"
              body="Add your first table to get a QR code."
              action={<Button>Add table</Button>}
            />
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Error</CardTitle>
            </CardHeader>
            <ErrorState action={<Button variant="outline">Try again</Button>} />
          </Card>
        </div>
      </Section>
    </div>
  );
}

/** A compact dark-mode sample. It has no element ids so it can sit on the same page as the full gallery. */
function DarkPreview() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button>Place order</Button>
        <Button variant="outline">Edit item</Button>
        <Button variant="ghost">Cancel</Button>
        <Button variant="danger">Cancel order</Button>
        <Button disabled>Place order</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(STATUS_PRESENTATION) as (keyof typeof STATUS_PRESENTATION)[]).map((s) => (
          <StatusChip key={s} state={s} />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Alert tone="warning" title="Waiting for 6 minutes">
          Confirm or decline this order.
        </Alert>
        <Alert tone="danger" title="Payment not saved">
          Check the amount and try again.
        </Alert>
      </div>
      <div className="max-w-sm">
        <TicketSlip>
          <TicketSlip.Header number="042" time="7:42 pm" trailing={<StatusChip state="ready" />} />
          <TicketSlip.Body>
            <p className="flex justify-between">
              <span>2 × Masala dosa</span>
              <MoneyText paise={24000} />
            </p>
          </TicketSlip.Body>
        </TicketSlip>
      </div>
    </div>
  );
}

function RestaurantThemes() {
  const accents = Object.keys(ACCENT_CHOICES) as AccentId[];
  const presets = Object.keys(THEME_PRESETS) as ThemePresetId[];
  return (
    <div className={`grid gap-4 sm:grid-cols-2 ${restaurantFontClasses}`}>
      {presets.map((preset, i) => {
        const accent = accents[(i * 2) % accents.length] ?? "teal";
        const theme = resolveTheme(preset, accent);
        return (
          <div
            key={preset}
            style={themeStyle(theme)}
            className="rounded-(--card-radius) border border-border bg-surface p-4"
          >
            <p className="text-sm text-text-muted">
              {THEME_PRESETS[preset].label} · {ACCENT_CHOICES[accent].label}
            </p>
            <p
              style={{ fontFamily: "var(--font-restaurant-heading)" }}
              className="text-3xl font-bold"
            >
              Hotel Deepali
            </p>
            <p style={{ fontFamily: "var(--font-restaurant-body)" }} className="mb-3">
              Home-style thalis and dosas since 1994.
            </p>
            <span
              className="inline-flex h-11 items-center rounded-(--button-radius) px-4 font-medium"
              style={{
                background: "var(--color-restaurant-accent)",
                color: "var(--color-restaurant-on-accent)",
              }}
            >
              Scan to order
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function DevUiPage() {
  if (!devUiEnabled()) notFound();
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-12 px-4 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-semibold">Component gallery</h1>
          <p className="text-text-muted">
            Every shared component in every state. Development and preview only.
          </p>
        </div>
        <ThemeToggle />
      </header>

      <Gallery />

      <Section title="Restaurant themes" id="themes">
        <RestaurantThemes />
      </Section>

      <Section title="Dark" id="dark">
        <div
          data-theme="dark"
          className="rounded-(--sheet-radius) border border-border bg-bg p-4 text-text"
        >
          <DarkPreview />
        </div>
      </Section>
    </main>
  );
}
