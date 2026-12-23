import { NextResponse, type NextRequest } from "next/server";
import { dbError, requireSession } from "@/lib/server/auth";
import { parseQuery, runDrill } from "@/lib/server/analytics";
import { dimLabel } from "@/lib/analytics/compute";
import type { Dim, Slice } from "@/lib/analytics/types";

export const dynamic = "force-dynamic";

const SLICES: Slice[] = ["raised", "resolved", "open", "overdue", "sla_missed", "resp_missed", "escalated", "reopened", "critical", "no_studio", "no_subcategory", "no_owner", "no_response", "no_resolution", "no_member", "safety_closed", "closed_info"];
const DIMS: Dim[] = ["studio", "department", "category", "issue", "priority", "source", "owner"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The tickets behind one number: ?slice=overdue&w.studio=KH&on.from=...&on.to=... plus the page's own filters. */
export async function GET(request: NextRequest) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const sp = request.nextUrl.searchParams;
  const slice = sp.get("slice") as Slice;
  if (!SLICES.includes(slice)) return NextResponse.json({ error: "Unknown measure" }, { status: 400 });
  const where: Partial<Record<Dim, string>> = {};
  for (const d of DIMS) { const v = sp.get(`w.${d}`); if (v) where[d] = v; }
  const f = sp.get("on.from") ?? "", t = sp.get("on.to") ?? "";
  try {
    const { rows, names } = await runDrill(auth.session.user_id, parseQuery(sp), slice, where, DAY.test(f) && DAY.test(t) ? { from: f, to: t } : undefined);
    return NextResponse.json({
      total: rows.length,
      tickets: rows.slice(0, 300).map((x) => ({
        id: x.id, ref: x.ref, title: x.title, priority: x.priority, status: x.status, studio: dimLabel("studio", x.studio ?? "-", names), owner: dimLabel("owner", x.owner ?? "-", names),
        createdAt: x.createdAt, doneAt: x.doneAt, resolutionDue: x.resolutionDue,
      })),
    });
  } catch (err) {
    return dbError(err);
  }
}
