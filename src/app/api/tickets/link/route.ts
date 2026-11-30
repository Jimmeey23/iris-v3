import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";

/**
 * POST /api/tickets/link { ids: string[] } links every selected ticket to every
 * other one (both ways). Runs under RLS: tickets the caller can't see are skipped.
 */
export async function POST(request: NextRequest) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids)
    ? [...new Set(body.ids.filter((x): x is string => typeof x === "string" && x.length <= 64))].slice(0, 50)
    : [];
  if (ids.length < 2) return NextResponse.json({ error: "Pick at least two tickets to link." }, { status: 400 });
  try {
    const linked = await withUser(auth.session.user_id, async (c) => {
      const found = (
        await c.query<{ id: string; ticket_id: string }>("select id, ticket_id from iris.tickets where id = any($1::text[]) or ticket_id = any($1::text[])", [ids])
      ).rows;
      if (found.length < 2) return found;
      const numbers = found.map((r) => r.ticket_id);
      for (const r of found) {
        const others = numbers.filter((n) => n !== r.ticket_id);
        await c.query(
          `update iris.tickets set related_ticket_ids = array(select distinct x from unnest(coalesce(related_ticket_ids, '{}') || $2::text[]) x) where id = $1`,
          [r.id, others],
        );
        await c.query(
          `insert into iris.ticket_activities (ticket_id, activity_type, description, actor_user_id, actor_name)
           values ($1, 'linked', $2, $3, $4)`,
          [r.id, `Linked in bulk to ${others.join(", ")}`, auth.session.user_id, auth.session.email],
        );
      }
      return found;
    });
    if (linked.length < 2) return NextResponse.json({ error: "You can only link tickets you can see." }, { status: 403 });
    return NextResponse.json({ linked: linked.map((r) => r.ticket_id) });
  } catch (err) {
    return dbError(err);
  }
}
