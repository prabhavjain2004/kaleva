import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { businessDate } from "@/lib/time";
import { resolveStaffRequest } from "@/modules/access";
import { exportMenuCsv } from "@/modules/menu";

/** Downloads the whole menu as a spreadsheet file in the import format (Tech_3.5.3). */
registerOperation({ name: "route:menu.export", kind: "route", tenantScoped: true });

export async function GET(): Promise<Response> {
  const req = await resolveStaffRequest();
  if (!req?.ctx) {
    return Response.json(
      { error: { code: "unauthenticated", message: "Sign in to continue." } },
      { status: 401 },
    );
  }
  try {
    const csv = await exportMenuCsv(req.ctx);
    return new Response(`﻿${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="kaleva-menu-${businessDate(new Date())}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
