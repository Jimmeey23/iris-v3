import { NextResponse } from "next/server";
import { withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";

/** Who has read each piece of feedback the signed-in person can see, and which are done. */
export async function GET() {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  try {
    const receipts = await withUser(auth.session.user_id, async (c) =>
      (
        await c.query(
          `select r.ticket_id as "ticketId", r.read_at as "readAt", r.done_at as "doneAt",
                  r.user_id = current_user_id() as mine
             from feedback_receipts r`,
        )
      ).rows,
    );
    return NextResponse.json({ ready: true, receipts });
  } catch (err) {
    // The table arrives with db/migrations-feedback-receipts.sql; until then nothing is marked read.
    if ((err as { code?: string }).code === "42P01") return NextResponse.json({ ready: false, receipts: [] });
    return dbError(err);
  }
}
