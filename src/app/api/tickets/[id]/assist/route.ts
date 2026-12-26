import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";
import { limited } from "@/lib/server/guard";
import { proposeUpdate } from "@/lib/server/ai-assist";
import { INFO_ONLY_TAG } from "@/lib/server/info-only";
import { isDone } from "@/lib/iris/next-step";

export const dynamic = "force-dynamic";

/**
 * POST { text }: turns "Vendor came, part arrives Friday" into a proposed status, note and
 * follow-up date. Saves nothing: the person confirms, and the normal comment and ticket
 * routes (with all their rules) do the writing.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/tickets/[id]/assist">) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { session } = auth;
  const over = await limited("ai-chat", session.user_id);
  if (over) return over;
  const { id } = await ctx.params;
  const b = await request.json().catch(() => ({}));
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 2000) : "";
  if (!text) return NextResponse.json({ error: "Say what happened first" }, { status: 400 });
  try {
    // Row-level security: only tickets this person can open.
    const t = await withUser(session.user_id, async (c) =>
      (
        await c.query(
          `select t.id, t.title, t.description, t.status, t.tags, t.metadata->'legacy_import' as legacy, e.name as owner,
                  coalesce((select json_agg(x order by x.at) from (
                     select author_name as author, content, created_at as at from iris.ticket_comments
                      where ticket_id = t.id order by created_at desc limit 5) x), '[]') as comments
             from iris.tickets t left join iris.employees e on e.id = t.assignee_id
            where t.id = $1`,
          [id],
        )
      ).rows[0],
    );
    if (!t) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    if (isDone(t.status) || t.legacy || (t.tags ?? []).includes(INFO_ONLY_TAG)) {
      return NextResponse.json({ error: "This ticket is closed. Add a comment, or reopen it first." }, { status: 409 });
    }
    return NextResponse.json({ proposal: await proposeUpdate(t, text, session.user_id) });
  } catch (err) {
    return dbError(err);
  }
}
