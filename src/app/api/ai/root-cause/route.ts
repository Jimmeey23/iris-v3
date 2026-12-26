import { NextResponse } from "next/server";
import { withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";
import { limited } from "@/lib/server/guard";
import { suggestRootCause } from "@/lib/server/ai-assist";
import { INFO_ONLY_TAG } from "@/lib/server/info-only";

export const dynamic = "force-dynamic";

/** POST { ticketIds }: the likely shared cause of a repeating issue. `suggestion` is null when AI is unavailable. */
export async function POST(request: Request) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const over = await limited("ai-chat", auth.session.user_id);
  if (over) return over;
  const b = await request.json().catch(() => ({}));
  const ids = Array.isArray(b.ticketIds) ? b.ticketIds.filter((x: unknown): x is string => typeof x === "string").slice(0, 12) : [];
  if (ids.length < 2) return NextResponse.json({ error: "Pick at least two tickets" }, { status: 400 });
  try {
    const rows = await withUser(auth.session.user_id, async (c) =>
      (
        await c.query(
          `select ticket_id as ref, title, description, coalesce(resolution_summary, resolution) as resolution, created_at as created
             from tickets
            where id = any($1) and category <> 'Trainer Feedback' and not ($2 = any(coalesce(tags, '{}')))
            order by created_at`,
          [ids, INFO_ONLY_TAG],
        )
      ).rows,
    );
    if (rows.length < 2) return NextResponse.json({ error: "Tickets not found" }, { status: 404 });
    return NextResponse.json({ suggestion: await suggestRootCause(rows, auth.session.user_id) });
  } catch (err) {
    return dbError(err);
  }
}
