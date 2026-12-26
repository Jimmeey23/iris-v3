import { NextResponse } from "next/server";
import { withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";

/** POST { state: "read" | "done" | "reopen" }: mark one piece of feedback. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const { state } = (await request.json().catch(() => ({}))) as { state?: string };
  if (state !== "read" && state !== "done" && state !== "reopen") return NextResponse.json({ error: "Unknown state" }, { status: 400 });
  try {
    const found = await withUser(auth.session.user_id, async (c) => {
      const t = await c.query("select 1 from tickets where id = $1 and 'info-only' = any(tags)", [id]);
      if (!t.rowCount) return false;
      await c.query("insert into feedback_receipts (ticket_id, user_id) values ($1, current_user_id()) on conflict do nothing", [id]);
      if (state === "done") {
        await c.query("update feedback_receipts set done_at = now() where ticket_id = $1 and user_id = current_user_id()", [id]);
      } else if (state === "reopen") {
        await c.query("update feedback_receipts set done_at = null where ticket_id = $1", [id]);
      }
      return true;
    });
    return found ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Feedback not found" }, { status: 404 });
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") {
      return NextResponse.json({ error: "Marking feedback isn't switched on yet. Ask an admin to run the feedback database update." }, { status: 503 });
    }
    return dbError(err);
  }
}
