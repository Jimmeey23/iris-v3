"use client";

import * as React from "react";
import { getTrainerImage } from "@/lib/iris/constants";
import { TrainerPhoto } from "@/components/iris/trainer-photo";
import type { Trainer, Assessment, FeedbackRow } from "@/lib/iris/trainer-directory";
import { ChevronRight, RefreshCw, Loader2 } from "lucide-react";
import { api } from "@/lib/iris/live-data";
import { analysisFacts, analysisSignature, localAnalysis, type TrainerAnalysis } from "@/lib/iris/trainer-analysis";
import { THRESHOLD, ALERT, type Drill, indiaDate, scoreColor, IrisBadge, RubricBar } from "@/components/iris/trainer-report/shared";
import { ExportMenu } from "@/components/iris/trainer-report/export-menu";
import { TrendChart, RadarChart } from "@/components/iris/trainer-report/charts";
import { ReviewCard, DrillPanel } from "@/components/iris/trainer-report/reviews";

const scoreTone = (v: number) => (v > 0 && v < THRESHOLD ? "red" : "");

const toneVar = (tone: string) => (tone === "red" ? ALERT : "var(--foreground)");

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

function Section({
  index, title, subtitle, action, children,
}: {
  index: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="tr-section">
      <header className="tr-section-head">
        <span className="tr-index" aria-hidden>{index}</span>
        <div style={{ minWidth: 0 }}>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action && <div style={{ marginLeft: "auto" }}>{action}</div>}
      </header>
      <div className="tr-section-body">{children}</div>
    </section>
  );
}

function KpiTile({
  label, value, sub, tone, pct, onOpen,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: string;
  pct?: number;
  onOpen?: () => void;
}) {
  const color = tone || "var(--primary)";
  return (
    <button type="button" className="tr-kpi tr-click" onClick={onOpen} disabled={!onOpen}>
      <span className="tr-kpi-label">{label}</span>
      <strong>{value}</strong>
      <span className="tr-kpi-sub">{sub}</span>
      {pct !== undefined && (
        <span className="tr-kpi-rail">
          <i style={{ width: `${Math.max(2, Math.min(100, pct))}%`, background: color }} />
        </span>
      )}
    </button>
  );
}

const RISK_LABEL: Record<TrainerAnalysis["risk"], string> = {
  high: "Coaching priority",
  watch: "Development watch",
  stable: "Stable",
  rising: "Improving",
};

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

export function TrainerReport({ trainer, onOpenTicket }: { trainer: Trainer; onOpenTicket?: (id: string, ticketNumber?: string) => void }) {
  const [drill, setDrill] = React.useState<Drill | null>(null);

  // Executive analysis: local version instantly; AI wording from the server cache (one
  // model call per new assessment set, never per view). Falls back to local silently.
  const facts = React.useMemo(() => analysisFacts(trainer), [trainer]);
  const signature = React.useMemo(() => analysisSignature(trainer), [trainer]);
  const local = React.useMemo(() => localAnalysis(facts), [facts]);
  const [aiState, setAiState] = React.useState<{ for: string; analysis: TrainerAnalysis | null; loading: boolean; note?: string }>({ for: "", analysis: null, loading: false });
  const fetchAi = React.useCallback(async (refresh: boolean) => {
    const id = trainer.name + "|" + signature;
    setAiState({ for: id, analysis: null, loading: true });
    try {
      const r = await api<{ analysis: TrainerAnalysis | null; reason?: string }>("/api/trainers/analysis", {
        method: "POST",
        json: { facts, base: local, signature, refresh },
      });
      setAiState({ for: id, analysis: r.analysis, loading: false, note: r.reason });
    } catch (e) {
      setAiState({ for: id, analysis: null, loading: false, note: (e as Error).message });
    }
  }, [trainer.name, signature, facts, local]);
  React.useEffect(() => {
    void Promise.resolve().then(() => fetchAi(false));
  }, [fetchAi]);
  const aiCurrent = aiState.for === trainer.name + "|" + signature;
  const analysis = (aiCurrent && aiState.analysis) || local;
  const aiLoading = aiCurrent && aiState.loading;
  const anchorId = `tr-rubric-${React.useId().replace(/:/g, "")}`;
  const [selection, setSelection] = React.useState<{ for: string; id: string }>();
  const selectedId = selection?.for === trainer.name ? selection.id : null;
  const setSelectedId = (id: string) => setSelection({ for: trainer.name, id });

  const newestFirst = React.useMemo(
    () => [...trainer.assessments].sort((a, b) => +new Date(b.submittedAt) - +new Date(a.submittedAt)),
    [trainer.assessments],
  );

  const [openOverride, setOpenOverride] = React.useState<{ for: string; ids: Set<string> }>();
  const openIds = openOverride?.for === trainer.name
    ? openOverride.ids
    : new Set(newestFirst.slice(0, 1).map((a) => a.id));
  const setOpenIds = (ids: Set<string>) => setOpenOverride({ for: trainer.name, ids });

  const [rubricFilter, setRubricFilter] = React.useState<"all" | "strong" | "focus">("all");

  const toggleOpen = (id: string) => {
    const next = new Set(openIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpenIds(next);
  };

  const loadReview = (id: string) => {
    setSelectedId(id);
    setOpenIds(new Set([...openIds, id]));
    setDrill(null);
    requestAnimationFrame(() => document.getElementById(anchorId)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const reviewsDrill = (title: string, reviews: Assessment[], subtitle?: string) => setDrill({ kind: "reviews", title, reviews, subtitle });
  const feedbackDrill = (title: string, items: FeedbackRow[], subtitle?: string) => setDrill({ kind: "feedback", title, items, subtitle });
  const criterionDrill = (category: string) => setDrill({ kind: "criterion", category });

  const sorted = React.useMemo(
    () => [...trainer.assessments].sort((a, b) => +new Date(a.submittedAt) - +new Date(b.submittedAt)),
    [trainer.assessments],
  );
  const scored = React.useMemo(() => sorted.filter((a) => a.score > 0), [sorted]);
  const avg = trainer.avgScore ?? 0;
  const latest = scored[scored.length - 1] || sorted[sorted.length - 1] || null;
  const delta = scored.length > 1 ? scored[scored.length - 1]!.score - scored[scored.length - 2]!.score : 0;
  const best = scored.length ? Math.max(...scored.map((a) => a.score)) : 0;
  const worst = scored.length ? Math.min(...scored.map((a) => a.score)) : 0;

  const selected = React.useMemo(
    () => trainer.assessments.find((a) => a.id === selectedId) || latest,
    [trainer.assessments, selectedId, latest],
  );
  const selectedRubric = React.useMemo(() => selected?.rubric ?? [], [selected]);
  const filteredRubric = React.useMemo(() => {
    if (rubricFilter === "strong") return selectedRubric.filter((r) => r.pct >= 80);
    if (rubricFilter === "focus") return selectedRubric.filter((r) => r.pct < 65);
    return selectedRubric;
  }, [selectedRubric, rubricFilter]);

  const lifetimeRubric = React.useMemo(() => {
    const map = new Map<string, { score: number; weightage: number; n: number }>();
    for (const a of trainer.assessments) {
      for (const r of a.rubric) {
        const cur = map.get(r.category) ?? { score: 0, weightage: 0, n: 0 };
        cur.score += r.score;
        cur.weightage += r.weightage;
        cur.n += 1;
        map.set(r.category, cur);
      }
    }
    return [...map.entries()]
      .map(([category, v]) => ({
        category,
        score: Math.round((v.score / v.n) * 10) / 10,
        weightage: Math.round((v.weightage / v.n) * 10) / 10,
        pct: v.weightage > 0 ? Math.round((v.score / v.weightage) * 100) : 0,
      }))
      .sort((a, b) => a.pct - b.pct);
  }, [trainer.assessments]);

  const evaluators = React.useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const a of trainer.assessments) {
      const key = a.evaluator?.trim() || "Unattributed";
      const cur = map.get(key) ?? { count: 0, total: 0 };
      cur.count += 1;
      cur.total += a.score;
      map.set(key, cur);
    }
    return [...map.entries()]
      .map(([evaluator, v]) => ({ evaluator, count: v.count, avg: Math.round(v.total / v.count) }))
      .sort((a, b) => b.count - a.count);
  }, [trainer.assessments]);

  const studios = React.useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const a of trainer.assessments) {
      const key = a.studio?.split(",")[0].trim() || "Unspecified";
      const cur = map.get(key) ?? { count: 0, total: 0 };
      cur.count += 1;
      cur.total += a.score;
      map.set(key, cur);
    }
    return [...map.entries()]
      .map(([studio, v]) => ({ studio, count: v.count, avg: Math.round(v.total / v.count) }))
      .sort((a, b) => b.count - a.count);
  }, [trainer.assessments]);

  const now = Date.now();
  const daysSince = latest ? Math.floor((now - +new Date(latest.submittedAt)) / 86400000) : null;
  const alerts: { tone: string; title: string; body: string; open?: () => void }[] = [];
  if (latest && latest.score > 0 && latest.score < 65) {
    alerts.push({ tone: "red", title: "Coaching priority", body: `The latest weighted score is ${latest.score}%, below the 65% threshold.`, open: () => loadReview(latest.id) });
  }
  if (delta <= -8) {
    alerts.push({ tone: "amber", title: `Down ${Math.abs(delta)} points`, body: "A regression since the previous assessment - review the weakest criteria.", open: () => setDrill({ kind: "compare" }) });
  }
  if (delta >= 8) {
    alerts.push({ tone: "green", title: `Up ${delta} points`, body: "A clear improvement since the last review.", open: () => setDrill({ kind: "compare" }) });
  }
  if (trainer.issueCount >= 3) {
    alerts.push({ tone: "red", title: `${trainer.issueCount} flagged concerns`, body: "Member feedback on this trainer is trending negative.", open: () => feedbackDrill("Flagged concerns", trainer.feedback.filter((f) => f.kind !== "compliment")) });
  }
  if (daysSince !== null && daysSince > 90) {
    alerts.push({ tone: "amber", title: "Review overdue", body: `Last assessed ${daysSince} days ago.`, open: () => reviewsDrill("Assessment history", trainer.assessments) });
  }
  if (!trainer.assessments.length) {
    alerts.push({ tone: "amber", title: "Never assessed", body: "No evaluation is on file for this trainer yet.", open: () => feedbackDrill("Everything on file", trainer.feedback) });
  }
  if (trainer.complimentCount >= 3 && trainer.issueCount === 0) {
    alerts.push({ tone: "green", title: "Consistently praised", body: `${trainer.complimentCount} compliments, no concerns logged.`, open: () => feedbackDrill("Compliments", trainer.feedback.filter((f) => f.kind === "compliment")) });
  }

  const initials = trainer.name.split(" ").map((w) => w[0]).slice(0, 2).join("");

  return (
    <div className="tr-report">
      {/* 01 - masthead */}
      <section className="tr-masthead">
        <div className="tr-portrait" data-empty={getTrainerImage(trainer.name) ? undefined : "true"}>
          <TrainerPhoto
            name={trainer.name}
            className="trainer-photo-lg"
            fallback={<span className="tr-portrait-initials">{initials}</span>}
          />
        </div>
        <div className="tr-masthead-body">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span className="eyebrow">TRAINER PERFORMANCE REPORT</span>
            <ExportMenu trainer={trainer} analysis={analysis} />
          </div>
          <h2>{trainer.displayName || trainer.name}</h2>
          <dl className="tr-meta">
            <div><dt>Band</dt><dd>{trainer.band || "Awaiting assessment"}</dd></div>
            <div><dt>City</dt><dd>{trainer.city || "-"}</dd></div>
            <div role="button" tabIndex={0} className="tr-click" onClick={() => reviewsDrill("Assessment history", trainer.assessments)}><dt>Assessments</dt><dd>{trainer.assessmentCount}</dd></div>
            <div role="button" tabIndex={0} className="tr-click" onClick={() => feedbackDrill("Linked feedback tickets", trainer.feedback)}><dt>Linked tickets</dt><dd>{trainer.totalTickets}</dd></div>
            <div role="button" tabIndex={0} className="tr-click" onClick={() => latest && loadReview(latest.id)}><dt>Last reviewed</dt><dd>{latest ? indiaDate(latest.submittedAt, true) : "-"}</dd></div>
          </dl>
        </div>
        <div className="tr-scoreblock tr-click" role="button" tabIndex={0} title="Compare with the previous review"
          onClick={() => setDrill({ kind: "compare" })} onKeyDown={(e) => e.key === "Enter" && setDrill({ kind: "compare" })} aria-label={`Profile average ${trainer.avgScore ?? "not scored"}`}>
          <span className="tr-scoreblock-label">Profile average</span>
          <div className="tr-scoreblock-value">
            <strong style={{ color: avg > 0 && avg < THRESHOLD ? ALERT : undefined }}>{trainer.avgScore ?? "-"}</strong>
            {trainer.avgScore !== null && <span>/100</span>}
          </div>
          <span className="tr-scoreblock-meter" aria-hidden>
            <i style={{ width: `${Math.max(0, Math.min(100, avg))}%`, background: scoreColor(avg) }} />
            <b style={{ left: `${THRESHOLD}%` }} />
          </span>
          <span className="tr-scoreblock-sub">
            {delta !== 0 ? `${delta > 0 ? "▲" : "▼"} ${Math.abs(delta)} pts vs previous` : scored.length ? "No change vs previous" : "Not yet scored"}
          </span>
        </div>
      </section>

      <div className="tr-kpis">
        <KpiTile
          label="Profile average"
          value={trainer.avgScore !== null ? trainer.avgScore + "%" : "-"}
          sub={trainer.band || "No assessments yet"}
          tone={scoreColor(avg)}
          pct={avg}
          onOpen={() => reviewsDrill("Every scored review", scored)}
        />
        <KpiTile
          label="Best on record"
          value={best ? best + "%" : "-"}
          sub="Highest weighted result"
          tone="var(--primary)"
          pct={best}
          onOpen={best ? () => reviewsDrill("Best on record", scored.filter((a) => a.score === best)) : undefined}
        />
        <KpiTile
          label="Lowest on record"
          value={worst ? worst + "%" : "-"}
          sub="Weakest weighted result"
          tone={scoreColor(worst)}
          pct={worst}
          onOpen={worst ? () => reviewsDrill("Lowest on record", scored.filter((a) => a.score === worst)) : undefined}
        />
        <KpiTile
          label="Member signal"
          value={`${trainer.complimentCount} / ${trainer.issueCount}`}
          sub="Compliments vs flagged concerns"
          tone="var(--primary)"
          onOpen={() => feedbackDrill("Member feedback", trainer.feedback)}
        />
      </div>

      {/* 01 - executive analysis */}
      <Section
        index="01"
        title="Executive analysis"
        subtitle={aiLoading ? "Refining with AI..." : `${analysis.engine} · saved per assessment set, not regenerated on every view`}
        action={
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span className={analysis.risk === "high" ? "tr-chip tr-chip-alert" : "tr-chip"}>{RISK_LABEL[analysis.risk]}</span>
            <button type="button" className="tr-chip tr-click" onClick={() => void fetchAi(true)} disabled={aiLoading} title="Ask the AI to rewrite this analysis">
              {aiLoading ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}&nbsp;Regenerate
            </button>
          </div>
        }
      >
        <div className="tr-exec">
          <div className="tr-exec-lead">
            <strong>{analysis.headline}</strong>
            <p>{analysis.narrative}</p>
            <span className="tr-num" style={{ color: "var(--muted-foreground)" }}>{analysis.trajectory}</span>
          </div>
          <div className="tr-exec-cols">
            <div>
              <span className="tr-kpi-label">Strengths</span>
              {analysis.strengths.length ? <ul>{analysis.strengths.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="tr-drill-empty">Not enough rubric data yet.</p>}
            </div>
            <div>
              <span className="tr-kpi-label">Coaching priorities</span>
              {analysis.priorities.length ? <ul>{analysis.priorities.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="tr-drill-empty">None identified.</p>}
            </div>
          </div>
          {analysis.coachingPlan.length > 0 && (
            <table className="tr-drill-table tr-exec-plan">
              <thead><tr><th style={{ width: 120 }}>Horizon</th><th>Action</th></tr></thead>
              <tbody>{analysis.coachingPlan.map((x) => <tr key={x.horizon}><td className="tr-num">{x.horizon}</td><td>{x.action}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </Section>

      {alerts.length > 0 && (
        <Section index="02" title="What needs attention" subtitle="Derived from the assessments and feedback on file">
          <div className="tr-alerts">
            {alerts.map((a) => (
              <button type="button" key={a.title} className="tr-alert tr-click" data-tone={a.tone} onClick={a.open} disabled={!a.open}>
                <i className="tr-alert-mark" aria-hidden />
                <strong style={{ color: toneVar(a.tone) }}>{a.title}</strong>
                <span className="tr-alert-p">{a.body}</span>
                <ChevronRight size={13} className="tr-alert-go" />
              </button>
            ))}
          </div>
        </Section>
      )}

      {/* 02 - trajectory */}
      <Section
        index="03"
        title="Score trajectory"
        subtitle="Weighted result per assessment · select a point to load it below"
        action={<IrisBadge>{scored.length} scored reviews</IrisBadge>}
      >
        <TrendChart
          points={scored.map((a) => ({ id: a.id, at: a.submittedAt, score: a.score }))}
          selectedId={selected?.id ?? null}
          onSelect={setSelectedId}
        />
      </Section>

      {/* 03 - rubric for the selected review */}
      <div id={anchorId} style={{ scrollMarginTop: 12 }} />
      <Section
        index="04"
        title="Rubric attainment"
        subtitle={selected ? `${indiaDate(selected.submittedAt)} · ${selected.sourceLabel} · weakest criteria first` : "No assessment selected"}
        action={selected ? <IrisBadge tone={scoreTone(selected.score)}>{selected.score}% overall</IrisBadge> : undefined}
      >
        {!selectedRubric.length ? (
          <p style={{ fontSize: 12, color: "var(--muted-foreground)", padding: "12px 0" }}>
            No per-criterion scores on this review.
          </p>
        ) : (
          <div className="tr-rubric-grid">
            <div className="tr-radar-wrap">
              <RadarChart rows={selectedRubric} benchmark={avg} onPick={criterionDrill} />
              <div style={{ display: "flex", gap: 12, fontSize: 10, justifyContent: "center", alignItems: "center" }}>
                <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <i className="tr-key" style={{ background: "var(--primary)" }} />
                  This review
                </span>
                <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <i className="tr-key" style={{ background: "var(--muted-foreground)" }} />
                  Profile average ({avg}%)
                </span>
              </div>
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="tr-seg">
                {([["all", "All"], ["strong", "Strong ≥80%"], ["focus", "Needs focus <65%"]] as const).map(([k, l]) => (
                  <button key={k} data-active={rubricFilter === k} onClick={() => setRubricFilter(k)}>{l}</button>
                ))}
              </div>
              {!filteredRubric.length ? (
                <p style={{ fontSize: 12, color: "var(--muted-foreground)" }}>No criteria match this filter.</p>
              ) : (
                <div style={{ display: "grid", gap: 12 }}>
                  {filteredRubric.map((r) => <RubricBar key={r.category} {...r} onOpen={() => criterionDrill(r.category)} />)}
                </div>
              )}
            </div>
          </div>
        )}
      </Section>

      {/* 04 - coaching notes from the selected review */}
      {selected && (selected.strengths || selected.improvements || selected.coachingPlan || selected.summary) && (
        <Section index="05" title="Coaching notes" subtitle={`As recorded on ${selected.ticketNumber}`}>
          <div className="tr-notes">
            {selected.strengths && (
              <div className="tr-note">
                <strong>Key strengths</strong>
                <p>{selected.strengths}</p>
              </div>
            )}
            {selected.improvements && (
              <div className="tr-note">
                <strong>Development areas</strong>
                <p>{selected.improvements}</p>
              </div>
            )}
            {selected.coachingPlan && (
              <div className="tr-note">
                <strong>Coaching action plan</strong>
                <p>{selected.coachingPlan}</p>
              </div>
            )}
            {!selected.strengths && !selected.improvements && !selected.coachingPlan && (
              <div className="tr-note">
                <strong>Summary</strong>
                <p>{selected.summary}</p>
              </div>
            )}
          </div>
        </Section>
      )}

      {/* 05 - lifetime rubric */}
      {lifetimeRubric.length > 0 && (
        <Section
          index="06"
          title="Recurring strengths and levers"
          subtitle="Averaged across every review on file · weakest first"
          action={<IrisBadge>{lifetimeRubric.length} criteria · click any to drill in</IrisBadge>}
        >
          <div className="tr-rubric-cols">
            {lifetimeRubric.map((r) => <RubricBar key={r.category} {...r} onOpen={() => criterionDrill(r.category)} />)}
          </div>
        </Section>
      )}

      {/* 06 - the reviews themselves */}
      <Section
        index="07"
        title="Reviews on file"
        subtitle="The most recent review in full; earlier ones collapsed - open any of them, or select a score to load it into the rubric and radar above"
        action={<IrisBadge>{trainer.assessments.length} on file</IrisBadge>}
      >
        {!trainer.assessments.length ? (
          <p style={{ fontSize: 12, color: "var(--muted-foreground)" }}>No assessments recorded yet.</p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {newestFirst.map((a, index) => (
              <ReviewCard
                key={a.id}
                review={a}
                latest={index === 0}
                open={openIds.has(a.id)}
                onToggle={() => toggleOpen(a.id)}
                onSelect={() => setSelectedId(a.id)}
                onCriterion={criterionDrill}
                active={a.id === selected?.id}
              />
            ))}
            {newestFirst.length > 1 && (
              <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn-danger-ghost"
                  style={{ borderColor: "var(--border)", background: "var(--muted)", color: "var(--foreground)" }}
                  onClick={() => setOpenIds(new Set(newestFirst.map((a) => a.id)))}
                >
                  Expand every review
                </button>
                <button
                  type="button"
                  className="btn-danger-ghost"
                  style={{ borderColor: "var(--border)", background: "var(--muted)", color: "var(--foreground)" }}
                  onClick={() => setOpenIds(new Set(newestFirst.slice(0, 1).map((a) => a.id)))}
                >
                  Collapse history
                </button>
              </div>
            )}
          </div>
        )}
      </Section>

      {/* 07 - evaluators + studios */}
      {(evaluators.length > 0 || studios.length > 0) && (
        <Section
          index="08"
          title="Evaluator and studio breakdown"
          subtitle="Who is assessing this trainer, and where"
        >
          <div className="tr-split">
            <div>
              <span className="tr-kpi-label">By evaluator</span>
              {!evaluators.length ? (
                <p style={{ fontSize: 12, color: "var(--muted-foreground)" }}>No evaluations recorded yet.</p>
              ) : (
                evaluators.map((r) => (
                  <div key={r.evaluator} className="tr-split-row tr-click" role="button" tabIndex={0}
                    onClick={() => reviewsDrill(`Reviews by ${r.evaluator}`, trainer.assessments.filter((a) => (a.evaluator?.trim() || "Unattributed") === r.evaluator))}>
                    <span>{r.evaluator}</span>
                    <span style={{ color: "var(--muted-foreground)" }}>
                      {r.count} · <b style={{ color: r.avg < THRESHOLD ? ALERT : "var(--foreground)" }}>{r.avg}%</b>
                    </span>
                  </div>
                ))
              )}
            </div>
            <div>
              <span className="tr-kpi-label">By studio</span>
              {!studios.length ? (
                <p style={{ fontSize: 12, color: "var(--muted-foreground)" }}>No evaluations recorded yet.</p>
              ) : (
                studios.map((r) => (
                  <div key={r.studio} className="tr-split-row tr-click" role="button" tabIndex={0}
                    onClick={() => reviewsDrill(`Reviews at ${r.studio}`, trainer.assessments.filter((a) => (a.studio?.split(",")[0].trim() || "Unspecified") === r.studio))}>
                    <span>{r.studio}</span>
                    <span style={{ color: "var(--muted-foreground)" }}>
                      {r.count} · <b style={{ color: r.avg < THRESHOLD ? ALERT : "var(--foreground)" }}>{r.avg}%</b>
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </Section>
      )}

      {/* 08 - member feedback */}
      <Section
        index="09"
        title="Member feedback and compliments"
        subtitle="Everything logged against this trainer outside a formal assessment"
        action={
          <button type="button" className="tr-chip tr-chip-accent tr-click" onClick={() => feedbackDrill("Member feedback", trainer.feedback)}>
            View all {trainer.feedbackCount}
          </button>
        }
      >
        {!trainer.recentFeedback.length ? (
          <p style={{ fontSize: 12, color: "var(--muted-foreground)" }}>No feedback logged yet.</p>
        ) : (
          trainer.recentFeedback.map((f) => (
            <div key={f.id} className={onOpenTicket ? "tr-feed-row tr-click" : "tr-feed-row"} role={onOpenTicket ? "button" : undefined}
              tabIndex={onOpenTicket ? 0 : undefined} onClick={() => onOpenTicket?.(f.id, f.ticketNumber)} title="Open the ticket">
              <span className="tr-num tr-feed-date">{indiaDate(f.createdAt, true)}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <p>{f.title}</p>
                <small>{f.ticketNumber} · {f.subcategory}</small>
              </div>
              <IrisBadge tone={f.sentiment === "negative" && f.kind !== "compliment" ? "red" : ""}>
                {f.kind === "compliment" ? "Compliment" : f.sentiment || "neutral"}
              </IrisBadge>
            </div>
          ))
        )}
      </Section>

      <DrillPanel drill={drill} trainer={trainer} onClose={() => setDrill(null)} onLoadReview={loadReview} onOpenTicket={onOpenTicket} />
    </div>
  );
}
