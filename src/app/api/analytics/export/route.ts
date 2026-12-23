import { NextResponse, type NextRequest } from "next/server";
import { dbError, requireSession } from "@/lib/server/auth";
import { parseQuery, runAnalytics } from "@/lib/server/analytics";
import { analyticsReportHtml, analyticsWorkbook } from "@/lib/server/analytics-export";
import { applyFilters, dimLabel } from "@/lib/analytics/compute";
import type { Filters, Names } from "@/lib/analytics/types";

export const dynamic = "force-dynamic";

function describe(f: Filters, n: Names): string {
  const part = (label: string, xs: string[]) => (xs.length ? `${label}: ${xs.join(", ")}` : null);
  const parts = [
    part("Studios", f.studios.map((x) => dimLabel("studio", x, n))), part("Departments", f.departments.map((x) => dimLabel("department", x, n))),
    part("Priorities", f.priorities), part("Categories", f.categories), part("Sources", f.sources.map((x) => dimLabel("source", x, n))), part("Owners", f.owners.map((x) => dimLabel("owner", x, n))),
  ].filter(Boolean);
  return parts.length ? `Filtered to ${parts.join("; ")}.` : "All tickets you have access to.";
}

/** ?format=xlsx (workbook) or ?format=print (print-ready report), with the page's own filters. */
export async function GET(request: NextRequest) {
  const auth = await requireSession();
  if ("error" in auth) return auth.error;
  const format = request.nextUrl.searchParams.get("format");
  if (format !== "xlsx" && format !== "print") return NextResponse.json({ error: "Unsupported format" }, { status: 400 });
  try {
    const q = parseQuery(request.nextUrl.searchParams);
    const { result, facts, names } = await runAnalytics(auth.session.user_id, q);
    const text = describe(q.filters, names);
    const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
    if (format === "print") {
      const who = (auth.session.employee_id && names.owners[auth.session.employee_id]) || auth.session.email;
      return new NextResponse(analyticsReportHtml(result, text, who), { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
    }
    const body = analyticsWorkbook(result, applyFilters(facts, q.filters), names, text);
    return new NextResponse(new Uint8Array(body), {
      headers: {
        ...headers,
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="ticket-performance-${q.range.from}-to-${q.range.to}.xlsx"`,
      },
    });
  } catch (err) {
    return dbError(err);
  }
}
