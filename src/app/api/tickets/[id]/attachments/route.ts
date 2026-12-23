import { NextResponse, type NextRequest } from "next/server";
import { put } from "@vercel/blob";
import { asSystem, withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";
import { enforceRateLimit, userKey } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PER_TICKET = 20;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/gif", "application/pdf", "video/mp4", "video/quicktime"]);
const safeName = (s: string) => s.normalize("NFKD").replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "-").replace(/^\.+/, "").slice(-100) || "file";

/**
 * POST multipart { file }: attach one photo, PDF or short video to a ticket.
 * Allowed for anyone who can see the ticket, and for the person who just filed it (Trainer
 * Feedback is admin-only, so its filer can't read it back but may still add their photo).
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/tickets/[id]/attachments">) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const { session } = auth;
  const { id } = await ctx.params;
  try {
    await enforceRateLimit("ticket-write", userKey(session.user_id));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 429 });
  }
  try {
    const visible = await withUser(session.user_id, async (c) => (await c.query("select 1 from tickets where id = $1", [id])).rowCount);
    const row = await asSystem(async (c) =>
      (
        await c.query(
          `select (created_by_user_id = $2 and created_at > now() - interval '1 hour') as mine,
                  (select count(*)::int from ticket_attachments a where a.ticket_id = t.id) as n,
                  coalesce((select e.name from employees e where e.id = $3), $4) as who
             from tickets t where t.id = $1`,
          [id, session.user_id, session.employee_id, session.email],
        )
      ).rows[0],
    );
    if (!row || (!visible && !row.mine)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (row.n >= MAX_PER_TICKET) return NextResponse.json({ error: `A ticket can hold ${MAX_PER_TICKET} files` }, { status: 409 });

    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose a file to attach" }, { status: 400 });
    if (!TYPES.has(file.type)) return NextResponse.json({ error: "Use a photo, PDF or MP4/MOV video" }, { status: 415 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "Files can be up to 4 MB" }, { status: 413 });
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return NextResponse.json({ error: "File storage isn't set up for this workspace. Ask an admin to add BLOB_READ_WRITE_TOKEN." }, { status: 503 });
    }

    const name = safeName(file.name);
    // Upload before opening a transaction, so no connection waits on storage.
    const blob = await put(`tickets/${id}/${name}`, file, { access: "private", contentType: file.type, addRandomSuffix: true });
    const link = await asSystem(async (c) => {
      const att = (
        await c.query(
          `insert into ticket_attachments (ticket_id, storage_path, file_name, file_size, mime_type, uploaded_by_user_id, uploaded_by_name)
           values ($1, $2, $3, $4, $5, $6, $7) returning id`,
          [id, blob.pathname, name, file.size, file.type, session.user_id, row.who],
        )
      ).rows[0].id as string;
      const url = `/api/attachments/${att}/${encodeURIComponent(name)}`;
      await c.query("update tickets set attachments = array_append(coalesce(attachments, '{}'), $2) where id = $1", [id, url]);
      await c.query("insert into ticket_activities (ticket_id, activity_type, description, actor_name) values ($1, 'attachment', $2, $3)", [id, `Attached ${name}`, row.who]);
      return url;
    });
    return NextResponse.json({ link, name }, { status: 201 });
  } catch (err) {
    return dbError(err);
  }
}
