import { registerOperation } from "@/lib/http/pipeline";
import { resolveStaffRequest } from "@/modules/access";
import { templateCsv } from "@/modules/menu";

/** The downloadable template for the menu import (Tech_3.5.1). Static content, but only for signed-in staff. */
registerOperation({ name: "route:menu.template", kind: "route", tenantScoped: false });

export async function GET(): Promise<Response> {
  const req = await resolveStaffRequest();
  if (!req) {
    return Response.json(
      { error: { code: "unauthenticated", message: "Sign in to continue." } },
      { status: 401 },
    );
  }
  return new Response(`﻿${templateCsv()}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="kaleva-menu-template.csv"',
      "Cache-Control": "no-store",
    },
  });
}
