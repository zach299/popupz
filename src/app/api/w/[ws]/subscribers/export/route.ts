import type { NextRequest } from "next/server";
import { route } from "@/lib/http/api";
import { assertCan, workspaceFromRequest } from "@/lib/workspace/access";
import { exportSubscribersCsv } from "@/lib/audience/service";
import { FilterSchema } from "@/lib/audience/filters";

export const GET = route<{ ws: string }>(async (req: NextRequest, { params }) => {
  const c = await workspaceFromRequest(params.ws);
  assertCan(c, "audience.export");
  const raw = req.nextUrl.searchParams.get("filter");
  const filter = FilterSchema.parse(raw ? JSON.parse(raw) : {});
  const csv = await exportSubscribersCsv({ workspaceId: c.workspace.id, userId: c.user.id, filter });
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="subscribers-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" },
  });
});
