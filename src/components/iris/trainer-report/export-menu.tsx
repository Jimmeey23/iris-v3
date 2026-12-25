"use client";

import * as React from "react";
import type { Trainer } from "@/lib/iris/trainer-directory";
import { Download } from "lucide-react";
import type { TrainerAnalysis } from "@/lib/iris/trainer-analysis";
import { indiaDate } from "@/components/iris/trainer-report/shared";

/* ------------------------------------------------------------------ */
/* Export (all client-side: no server cost)                            */
/* ------------------------------------------------------------------ */

const escHtml = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function reportHtml(trainer: Trainer, a: TrainerAnalysis) {
  const scored = [...trainer.assessments].filter((x) => x.score > 0).sort((x, y) => +new Date(y.submittedAt) - +new Date(x.submittedAt));
  const row = (k: string, v: string) => `<tr><th>${escHtml(k)}</th><td>${escHtml(v)}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(trainer.displayName || trainer.name)} - Trainer report</title>
<style>
body{font:13px/1.55 -apple-system,Inter,Segoe UI,sans-serif;color:#111;max-width:820px;margin:32px auto;padding:0 24px}
h1{font-size:24px;font-weight:600;margin:4px 0 2px}h2{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#666;margin:26px 0 8px;border-bottom:1px solid #ddd;padding-bottom:6px}
.eyebrow{font-size:10px;letter-spacing:.2em;color:#666;text-transform:uppercase}.muted{color:#666}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:6px 8px 6px 0;border-bottom:1px solid #eee;vertical-align:top}th{width:180px;font-weight:600;color:#444}
.callout{border:1px solid #ddd;border-radius:8px;padding:12px 14px}.num{font-variant-numeric:tabular-nums;font-family:ui-monospace,monospace}
@media print{body{margin:0}}
</style></head><body>
<div class="eyebrow">Trainer performance report · Physique 57 India</div>
<h1>${escHtml(trainer.displayName || trainer.name)}</h1>
<div class="muted">${escHtml(trainer.band || "Awaiting assessment")} · ${escHtml(trainer.city)} · generated ${escHtml(indiaDate(new Date().toISOString()))}</div>
<h2>Summary</h2><table>
${row("Profile average", trainer.avgScore === null ? "-" : trainer.avgScore + "%")}
${row("Assessments", String(trainer.assessmentCount))}
${row("Compliments / concerns", `${trainer.complimentCount} / ${trainer.issueCount}`)}
${row("Trajectory", a.trajectory)}
</table>
<h2>Executive analysis</h2><div class="callout"><strong>${escHtml(a.headline)}</strong><br/><br/>${escHtml(a.narrative)}</div>
${a.strengths.length ? `<h2>Strengths</h2><ul>${a.strengths.map((x) => `<li>${escHtml(x)}</li>`).join("")}</ul>` : ""}
${a.priorities.length ? `<h2>Coaching priorities</h2><ul>${a.priorities.map((x) => `<li>${escHtml(x)}</li>`).join("")}</ul>` : ""}
${a.coachingPlan.length ? `<h2>Development plan</h2><table>${a.coachingPlan.map((x) => row(x.horizon, x.action)).join("")}</table>` : ""}
<h2>Assessments</h2><table><tr><th>Date</th><th>Score</th><th>Evaluator</th><th>Studio</th></tr>
${scored.map((x) => `<tr><td class="num">${escHtml(indiaDate(x.submittedAt, true))}</td><td class="num">${x.score}%</td><td>${escHtml(x.evaluator)}</td><td>${escHtml(x.studio?.split(",")[0] ?? "-")}</td></tr>`).join("")}
</table>
<h2>Member feedback</h2><table><tr><th>Date</th><th>Feedback</th><th>Type</th></tr>
${trainer.feedback.map((f) => `<tr><td class="num">${escHtml(indiaDate(f.createdAt, true))}</td><td>${escHtml(f.title)} <span class="muted">(${escHtml(f.ticketNumber)})</span></td><td>${f.kind === "compliment" ? "Compliment" : "Concern"}</td></tr>`).join("")}
</table>
<p class="muted" style="margin-top:28px;font-size:11px">Analysis engine: ${escHtml(a.engine)}. Internal use only.</p>
</body></html>`;
}

function downloadFile(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const el = document.createElement("a");
  el.href = url;
  el.download = name;
  el.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportMenu({ trainer, analysis }: { trainer: Trainer; analysis: TrainerAnalysis }) {
  const [open, setOpen] = React.useState(false);
  const slug = (trainer.displayName || trainer.name).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const stamp = new Date().toISOString().slice(0, 10);
  const run = (kind: "pdf" | "html" | "json") => {
    setOpen(false);
    if (kind === "html") downloadFile(`${slug}-report-${stamp}.html`, reportHtml(trainer, analysis), "text/html");
    if (kind === "json") downloadFile(`${slug}-report-${stamp}.json`, JSON.stringify({ trainer, analysis }, null, 2), "application/json");
    if (kind === "pdf") {
      const win = window.open("", "_blank", "width=900,height=1100");
      if (!win) return;
      win.document.write(reportHtml(trainer, analysis));
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 400);
    }
  };
  return (
    <div className="tr-export">
      <button type="button" className="tr-drill-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Download size={12} /> Export
      </button>
      {open && (
        <>
          <button type="button" className="tr-export-scrim" aria-label="Close" onClick={() => setOpen(false)} />
          <div className="tr-export-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => run("pdf")}>PDF / print<small>Opens the print dialog</small></button>
            <button type="button" role="menuitem" onClick={() => run("html")}>HTML<small>Self-contained report file</small></button>
            <button type="button" role="menuitem" onClick={() => run("json")}>JSON<small>Raw data for analysis</small></button>
          </div>
        </>
      )}
    </div>
  );
}
