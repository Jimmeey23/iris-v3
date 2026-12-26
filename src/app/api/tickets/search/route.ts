import { NextResponse } from "next/server";
import { withUser } from "@/lib/server/db";
import { dbError, requireSession } from "@/lib/server/auth";
import { limited } from "@/lib/server/guard";
import { knownCategories, searchToFilters } from "@/lib/server/ai-assist";

export const dynamic = "force-dynamic";

/**
 * POST { text }: a search sentence → ticket list filters. Returns filters only, never
 * tickets, so it can't show anyone something they couldn't already see. `query` is null when
 * AI is unavailable; the list then uses its own rules.
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const over = await limited("ai-chat", auth.session.user_id);
  if (over) return over;
  const b = await request.json().catch(() => ({}));
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 300) : "";
  if (!text) return NextResponse.json({ error: "Type what to look for" }, { status: 400 });
  try {
    const known = await withUser(auth.session.user_id, async (c) => ({
      studios: (await c.query<{ code: string; name: string }>("select code, name from studios where is_active")).rows,
      departments: (await c.query<{ code: string; name: string }>("select code, name from departments where is_active is not false")).rows,
    }));
    const query = await searchToFilters(text, { ...known, categories: knownCategories() }, auth.session.user_id);
    return NextResponse.json({ query });
  } catch (err) {
    return dbError(err);
  }
}
