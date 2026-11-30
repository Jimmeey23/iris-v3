import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";

/**
 * Tickets linked to this one, in both directions: the ones it lists in
 * related_ticket_ids and the ones that list it. Runs under RLS, so only
 * tickets the viewer can see come back.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  try {
    const linked = await withUser(auth.session.user_id, async (c) => {
      const self = (
        await c.query<{ id: string; ticket_id: string; related: string[] | null; auto: Record<string, string> | null }>(
          "select id, ticket_id, related_ticket_ids as related, collected_info->'_auto_links' as auto from iris.tickets where id = $1 or ticket_id = $1",
          [id],
        )
      ).rows[0];
      if (!self) return null;
      const { rows } = await c.query(
        `select t.id, t.ticket_id, t.title, t.status, t.priority, t.category, t.subcategory, t.created_at,
                (select name from iris.employees e where e.id = t.assignee_id) as assignee,
                (t.ticket_id = any($2::text[])) as outgoing,
                ($3 = any(coalesce(t.related_ticket_ids, '{}'))) as incoming
           from iris.tickets t
          where t.id <> $1 and (t.ticket_id = any($2::text[]) or $3 = any(coalesce(t.related_ticket_ids, '{}')))
          order by t.created_at desc
          limit 50`,
        [self.id, self.related ?? [], self.ticket_id],
      );
      return rows.map((r) => ({
        id: r.id as string,
        ticketId: r.ticket_id as string,
        title: r.title as string,
        status: r.status as string,
        priority: r.priority as string,
        category: r.category as string | null,
        subcategory: r.subcategory as string | null,
        assignee: r.assignee as string | null,
        createdAt: new Date(r.created_at).toISOString(),
        direction: r.outgoing && r.incoming ? "both" : r.outgoing ? "outgoing" : "incoming",
        autoReason: self.auto?.[r.ticket_id as string] ?? null,
      }));
    });
    if (!linked) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ linked });
  } catch (err) {
    return dbError(err);
  }
}
