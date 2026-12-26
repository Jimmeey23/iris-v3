import { NextResponse } from "next/server";
import { withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";
import { previewRouting, type TicketPriority } from "@/lib/server/create-ticket";
import { RateLimitError, enforceRateLimit, userKey } from "@/lib/server/rate-limit";

const PRIORITIES = ["P0", "P1", "P2", "P3"];

/** Who a report would go to and when it would be due, for the choices made so far. Saves nothing. */
export async function POST(request: Request) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { session } = auth;
  try {
    await enforceRateLimit("intake-preview", userKey(session.user_id));
  } catch (e) {
    if (e instanceof RateLimitError) {
      return NextResponse.json({ error: e.message }, { status: 429, headers: { "Retry-After": String(e.resetsInSec) } });
    }
    return NextResponse.json({ error: "Try again in a moment." }, { status: 503 });
  }
  const b = await request.json().catch(() => ({}));
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const category = str(b.category, 120);
  if (!category) return NextResponse.json({ error: "Pick an issue type first" }, { status: 400 });
  try {
    const routing = await withUser(session.user_id, (c) =>
      previewRouting(c, {
        title: str(b.title, 300) ?? "",
        description: str(b.description, 4000) ?? "",
        category,
        subcategory: str(b.subcategory, 120),
        priority: (PRIORITIES.includes(b.priority) ? b.priority : "P2") as TicketPriority,
        manualPriority: b.manualPriority === true,
        source: "form_intake",
        studioCode: str(b.studioCode, 10),
        departmentCode: str(b.departmentCode, 10),
        tags: [],
        reporterEmployeeId: session.employee_id ?? null,
        trainerName: str(b.trainerName, 120),
        aiRouting: str(b.routingRule, 40) ? { rule: b.routingRule, also: Array.isArray(b.routingAlso) ? b.routingAlso.filter((x: unknown) => typeof x === "string") : [] } : null,
      }),
    );
    return NextResponse.json({ routing });
  } catch (err) {
    return dbError(err);
  }
}
