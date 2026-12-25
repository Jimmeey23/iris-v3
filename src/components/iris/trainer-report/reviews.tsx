"use client";

import * as React from "react";
import type { Trainer, Assessment, RubricRow } from "@/lib/iris/trainer-directory";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { ChevronRight, ExternalLink } from "lucide-react";
import { THRESHOLD, ALERT, indiaDate, IrisBadge, RubricBar, type Drill, scoreColor } from "@/components/iris/trainer-report/shared";
import { TrendChart } from "@/components/iris/trainer-report/charts";

/** One review, in full: score, who gave it, coaching notes, every rubric row and answer. */
export function ReviewCard({
  review, open, onToggle, onSelect, active, latest, onCriterion,
}: {
  onCriterion?: (category: string) => void;
  review: Assessment;
  open: boolean;
  onToggle: () => void;
  onSelect: () => void;
  active: boolean;
  latest?: boolean;
}) {
  const evaluator = review.evaluator && review.evaluator !== "-" ? review.evaluator : "Evaluator not recorded";
  return (
    <div className={`tr-review${active ? " active" : ""}${open ? " open" : ""}${latest ? " latest" : ""}`}>
      <div className="tr-review-head">
        <button
          type="button"
          className="tr-review-score"
          style={{ color: review.score > 0 && review.score < THRESHOLD ? ALERT : "var(--foreground)" }}
          onClick={onSelect}
          title="Load this review into the rubric and radar above"
        >
          {review.score ? review.score + "%" : "-"}
        </button>
        <button type="button" className="tr-review-summary" onClick={onToggle} aria-expanded={open}>
          <span className="tr-review-title">
            {latest ? "Most recent review" : indiaDate(review.submittedAt)}
            {latest && <em> · {indiaDate(review.submittedAt)}</em>}
          </span>
          <span className="tr-review-meta">
            {evaluator} · {review.sourceLabel}
            {review.sessionName ? " · " + review.sessionName : ""}
            {review.studio ? " · " + review.studio.split(",")[0] : ""} · {review.ticketNumber}
          </span>
        </button>
        <div className="tr-review-badges">
          <IrisBadge tone={review.bandTone}>{review.band}</IrisBadge>
          {active && <IrisBadge tone="blue">In report above</IrisBadge>}
          <button
            type="button"
            className="tr-review-toggle"
            onClick={onToggle}
            aria-label={open ? "Collapse this review" : "Expand this review"}
          >
            {open ? "▴" : "▾"}
          </button>
        </div>
      </div>

      {open && (
        <div className="tr-review-body">
          <dl className="tr-review-facts">
            <div><dt>Score</dt><dd style={{ color: review.score > 0 && review.score < THRESHOLD ? ALERT : undefined }}>{review.score ? review.score + "%" : "Not scored"}</dd></div>
            <div><dt>Evaluated by</dt><dd>{evaluator}</dd></div>
            <div><dt>Submitted</dt><dd>{indiaDate(review.submittedAt)}</dd></div>
            <div><dt>Source</dt><dd>{review.sourceLabel}</dd></div>
            {review.sessionName && <div><dt>Session</dt><dd>{review.sessionName}</dd></div>}
            {review.studio && <div><dt>Studio</dt><dd>{review.studio}</dd></div>}
            <div><dt>Band</dt><dd>{review.band}</dd></div>
            <div><dt>Ticket</dt><dd>{review.ticketNumber}</dd></div>
          </dl>

          {(review.strengths || review.improvements || review.coachingPlan || review.summary) && (
            <div className="tr-notes">
              {review.strengths && (
                <div className="tr-note">
                  <strong>Key strengths</strong>
                  <p>{review.strengths}</p>
                </div>
              )}
              {review.improvements && (
                <div className="tr-note">
                  <strong>Development areas</strong>
                  <p>{review.improvements}</p>
                </div>
              )}
              {review.coachingPlan && (
                <div className="tr-note">
                  <strong>Coaching action plan</strong>
                  <p>{review.coachingPlan}</p>
                </div>
              )}
              {!review.strengths && !review.improvements && !review.coachingPlan && review.summary && (
                <div className="tr-note">
                  <strong>Summary</strong>
                  <p>{review.summary}</p>
                </div>
              )}
            </div>
          )}

          {review.rubric.length > 0 && (
            <div className="tr-review-rubric">
              <span className="tr-kpi-label">Scored criteria · weakest first</span>
              <div className="tr-rubric-cols">
                {[...review.rubric].sort((a, b) => a.pct - b.pct).map((row) => (
                  <RubricBar key={row.category} {...row} onOpen={onCriterion ? () => onCriterion(row.category) : undefined} />
                ))}
              </div>
            </div>
          )}

          {review.answers.length > 0 && (
            <div className="tr-answers">
              <span className="tr-kpi-label">The submission as it was filled in · {review.answers.length} answers</span>
              {review.answers.map((answer, i) => (
                <div key={i}>
                  <span>{answer.label}</span>
                  <p>{answer.value || "-"}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DrillStat({ label, value, alert }: { label: string; value: React.ReactNode; alert?: boolean }) {
  return (
    <div className="tr-drill-stat">
      <span>{label}</span>
      <strong style={{ color: alert ? ALERT : undefined }}>{value}</strong>
    </div>
  );
}

export function DrillPanel({
  drill, trainer, onClose, onLoadReview, onOpenTicket,
}: {
  drill: Drill | null;
  trainer: Trainer;
  onClose: () => void;
  onLoadReview: (id: string) => void;
  onOpenTicket?: (id: string, ticketNumber?: string) => void;
}) {
  const scored = React.useMemo(
    () => [...trainer.assessments].filter((a) => a.score > 0).sort((a, b) => +new Date(a.submittedAt) - +new Date(b.submittedAt)),
    [trainer.assessments],
  );

  let title = "";
  let subtitle = "";
  let body: React.ReactNode = null;

  if (drill?.kind === "reviews") {
    title = drill.title;
    subtitle = drill.subtitle ?? `${drill.reviews.length} review${drill.reviews.length === 1 ? "" : "s"}`;
    const rs = [...drill.reviews].sort((a, b) => +new Date(b.submittedAt) - +new Date(a.submittedAt));
    const vals = rs.filter((r) => r.score > 0).map((r) => r.score);
    body = (
      <>
        {vals.length > 0 && (
          <div className="tr-drill-stats">
            <DrillStat label="Reviews" value={rs.length} />
            <DrillStat label="Average" value={`${Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)}%`} />
            <DrillStat label="High" value={`${Math.max(...vals)}%`} />
            <DrillStat label="Low" value={`${Math.min(...vals)}%`} alert={Math.min(...vals) < THRESHOLD} />
          </div>
        )}
        <table className="tr-drill-table">
          <thead><tr><th>Date</th><th>Score</th><th>Evaluator</th><th>Studio</th><th /></tr></thead>
          <tbody>
            {rs.map((r) => (
              <tr key={r.id} className="tr-click" onClick={() => onLoadReview(r.id)} title="Load this review into the report">
                <td className="tr-num">{indiaDate(r.submittedAt, true)}</td>
                <td className="tr-num" style={{ color: r.score > 0 && r.score < THRESHOLD ? ALERT : undefined, fontWeight: 600 }}>{r.score ? `${r.score}%` : "-"}</td>
                <td>{r.evaluator && r.evaluator !== "-" ? r.evaluator : "Unattributed"}<small>{r.sourceLabel}</small></td>
                <td>{r.studio?.split(",")[0] || "-"}<small>{r.sessionName || r.ticketNumber}</small></td>
                <td><ChevronRight size={13} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rs.length && <p className="tr-drill-empty">No reviews match.</p>}
      </>
    );
  } else if (drill?.kind === "criterion") {
    title = drill.category;
    const rows = scored
      .map((a) => ({ a, r: a.rubric.find((x) => x.category === drill.category) }))
      .filter((x): x is { a: Assessment; r: RubricRow } => !!x.r);
    const pcts = rows.map((x) => x.r.pct);
    subtitle = `Scored in ${rows.length} of ${scored.length} reviews`;
    const first = pcts[0];
    const last = pcts[pcts.length - 1];
    body = (
      <>
        {pcts.length > 0 && (
          <div className="tr-drill-stats">
            <DrillStat label="Average" value={`${Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length)}%`} />
            <DrillStat label="Latest" value={`${last}%`} alert={last < THRESHOLD} />
            <DrillStat label="Best" value={`${Math.max(...pcts)}%`} />
            <DrillStat label="Change" value={pcts.length > 1 ? `${last - first >= 0 ? "+" : ""}${last - first} pts` : "-"} alert={last - first < 0} />
          </div>
        )}
        {pcts.length > 1 && (
          <TrendChart points={rows.map(({ a, r }) => ({ id: a.id, at: a.submittedAt, score: r.pct }))} onSelect={onLoadReview} />
        )}
        <table className="tr-drill-table">
          <thead><tr><th>Date</th><th>Points</th><th>Attainment</th><th>Evaluator</th></tr></thead>
          <tbody>
            {[...rows].reverse().map(({ a, r }) => (
              <tr key={a.id} className="tr-click" onClick={() => onLoadReview(a.id)} title="Load this review into the report">
                <td className="tr-num">{indiaDate(a.submittedAt, true)}</td>
                <td className="tr-num">{r.score}/{r.weightage}</td>
                <td>
                  <span className="tr-drill-bar"><i style={{ width: `${Math.max(2, Math.min(100, r.pct))}%`, background: scoreColor(r.pct) }} /></span>
                  <b className="tr-num" style={{ color: r.pct < THRESHOLD ? ALERT : undefined }}>{r.pct}%</b>
                </td>
                <td>{a.evaluator && a.evaluator !== "-" ? a.evaluator : "Unattributed"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  } else if (drill?.kind === "feedback") {
    title = drill.title;
    subtitle = drill.subtitle ?? `${drill.items.length} ticket${drill.items.length === 1 ? "" : "s"}`;
    const comp = drill.items.filter((f) => f.kind === "compliment").length;
    body = (
      <>
        <div className="tr-drill-stats">
          <DrillStat label="Tickets" value={drill.items.length} />
          <DrillStat label="Compliments" value={comp} />
          <DrillStat label="Concerns" value={drill.items.length - comp} alert={drill.items.length - comp > 0} />
          <DrillStat label="Open" value={drill.items.filter((f) => !["resolved", "closed"].includes(f.status)).length} />
        </div>
        <table className="tr-drill-table">
          <thead><tr><th>Date</th><th>Feedback</th><th>Type</th><th>Status</th><th /></tr></thead>
          <tbody>
            {drill.items.map((f) => (
              <tr key={f.id} className={onOpenTicket ? "tr-click" : undefined} onClick={() => onOpenTicket?.(f.id, f.ticketNumber)} title="Open the ticket">
                <td className="tr-num">{indiaDate(f.createdAt, true)}</td>
                <td>{f.title}<small>{f.ticketNumber} · {f.subcategory}</small></td>
                <td><span className={f.kind === "compliment" ? "tr-chip" : "tr-chip tr-chip-alert"}>{f.kind === "compliment" ? "Compliment" : "Concern"}</span></td>
                <td className="tr-num">{f.status.replace(/_/g, " ")}</td>
                <td>{onOpenTicket && <ExternalLink size={12} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!drill.items.length && <p className="tr-drill-empty">Nothing logged.</p>}
      </>
    );
  } else if (drill?.kind === "compare") {
    const cur = scored[scored.length - 1];
    const prev = scored[scored.length - 2];
    title = "Change since the previous review";
    subtitle = cur && prev ? `${indiaDate(prev.submittedAt, true)} → ${indiaDate(cur.submittedAt, true)}` : "Needs two scored reviews";
    const diffs = cur && prev
      ? cur.rubric.map((r) => {
          const p = prev.rubric.find((x) => x.category === r.category);
          return { category: r.category, now: r.pct, before: p?.pct ?? null, delta: p ? r.pct - p.pct : null };
        }).sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0))
      : [];
    body = cur && prev ? (
      <>
        <div className="tr-drill-stats">
          <DrillStat label="Previous" value={`${prev.score}%`} />
          <DrillStat label="Latest" value={`${cur.score}%`} alert={cur.score < THRESHOLD} />
          <DrillStat label="Change" value={`${cur.score - prev.score >= 0 ? "+" : ""}${cur.score - prev.score} pts`} alert={cur.score - prev.score < 0} />
          <DrillStat label="Criteria down" value={diffs.filter((d) => (d.delta ?? 0) < 0).length} />
        </div>
        <table className="tr-drill-table">
          <thead><tr><th>Criterion</th><th>Before</th><th>Now</th><th>Change</th></tr></thead>
          <tbody>
            {diffs.map((d) => (
              <tr key={d.category}>
                <td>{d.category}</td>
                <td className="tr-num">{d.before === null ? "-" : `${d.before}%`}</td>
                <td className="tr-num">{d.now}%</td>
                <td className="tr-num" style={{ color: (d.delta ?? 0) < 0 ? ALERT : undefined, fontWeight: 600 }}>
                  {d.delta === null ? "new" : `${d.delta >= 0 ? "+" : ""}${d.delta}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button type="button" className="tr-drill-btn" onClick={() => onLoadReview(prev.id)}>Load previous</button>
          <button type="button" className="tr-drill-btn" onClick={() => onLoadReview(cur.id)}>Load latest</button>
        </div>
      </>
    ) : <p className="tr-drill-empty">Two scored reviews are needed for a comparison.</p>;
  }

  return (
    <Sheet open={!!drill} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-[560px] overflow-y-auto iris-scrollbar p-0">
        <div className="tr-report tr-drill">
          <SheetHeader className="tr-drill-head">
            <span className="tr-drill-eyebrow">{trainer.displayName || trainer.name} · drill-down</span>
            <SheetTitle className="tr-drill-title">{title}</SheetTitle>
            <SheetDescription className="tr-drill-sub">{subtitle}</SheetDescription>
          </SheetHeader>
          <div className="tr-drill-body">{body}</div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
