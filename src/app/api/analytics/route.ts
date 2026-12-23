import { NextResponse, type NextRequest } from "next/server";
import { dbError, requireSession } from "@/lib/server/auth";
import { parseQuery, runAnalytics } from "@/lib/server/analytics";

export const dynamic = "force-dynamic";

/** Every figure on the Analytics page, for the tickets the caller can see. */
export async function GET(request: NextRequest) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  try {
    const { result, truncated } = await runAnalytics(auth.session.user_id, parseQuery(request.nextUrl.searchParams));
    return NextResponse.json({ ...result, truncated });
  } catch (err) {
    return dbError(err);
  }
}
