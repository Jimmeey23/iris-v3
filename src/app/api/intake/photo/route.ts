import { NextResponse } from "next/server";
import { dbError, requireSession } from "@/lib/server/auth";
import { limited } from "@/lib/server/guard";
import { readPhoto } from "@/lib/server/ai-assist";

export const dynamic = "force-dynamic";

/** Claude takes up to 5 MB of base64, which is about 3.7 MB of file. */
const MAX_BYTES = 3.7 * 1024 * 1024;
const READABLE = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"] as const;
type Readable = (typeof READABLE)[number];

/**
 * POST multipart { file }: what a photo, screenshot or PDF shows, in words, so a report can
 * be filed from a picture. The file is not stored here; it is attached once the ticket exists.
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const over = await limited("intake-classify", auth.session.user_id);
  if (over) return over;
  try {
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose a photo" }, { status: 400 });
    // Videos and HEIC still attach to the ticket; they just can't be read.
    if (!READABLE.includes(file.type as Readable) || file.size > MAX_BYTES) return NextResponse.json({ outcome: "unreadable" });
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    return NextResponse.json(await readPhoto({ data, type: file.type as Readable, name: file.name }, auth.session.user_id));
  } catch (err) {
    return dbError(err);
  }
}
