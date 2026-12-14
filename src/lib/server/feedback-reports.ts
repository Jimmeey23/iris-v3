import "server-only";
import { createHash } from "crypto";
import type { PoolClient } from "pg";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { recordAiUsage } from "./ai-usage";
import { isSandboxRequest } from "./db";

/**
 * Detailed feedback reports (Hosted Class Feedback, Trainer Feedback): KPI tiles,
 * several chart + table sections, the record-level table, and an AI analysis
 * written from the aggregated numbers and the staff's verbatim notes.
 *
 * Queries go through the caller's filtered, RLS-scoped client, so the report only
 * covers tickets the viewer can see. `range` is the shared period predicate from
 * report-engine (it carries the user's filter marker).
 */

type Cell = string | number;
type Chart = { title: string; subtitle: string; type: "pie" | "bar" | "line"; data: { name: string; value: number }[]; color?: string; seriesName?: string };
type Tone = "violet" | "sky" | "emerald" | "amber" | "rose" | "indigo";
export type Kpi = { label: string; value: string; detail: string; tone: Tone };
export type InsightSection = { title: string; subtitle?: string; chart?: Chart; table?: { headers: string[]; rows: Cell[][] }; span?: "full" | "half" };

const AiSchema = z.object({
  headline: z.string().describe("One-sentence headline of the period, with the key number"),
  executiveSummary: z.string().describe("3-5 sentences for the leadership team"),
  keyFindings: z
    .array(z.object({ title: z.string(), detail: z.string(), evidence: z.string().describe("The numbers or quotes that back it") }))
    .describe("4-6 findings, most important first"),
  patterns: z.array(z.object({ title: z.string(), detail: z.string() })).describe("2-4 recurring patterns: studios, days, partners, trainers, issue types"),
  spotlight: z
    .array(z.object({ name: z.string(), observation: z.string(), sentiment: z.enum(["positive", "mixed", "negative"]) }))
    .describe("Up to 6 named partners/events or trainers that stand out, good or bad"),
  recommendations: z
    .array(z.object({ action: z.string(), owner: z.string().describe("Team or role, never a member"), priority: z.enum(["high", "medium", "low"]), rationale: z.string() }))
    .describe("4-6 concrete next steps"),
  risks: z.array(z.string()).describe("Up to 4 risks or watch-outs"),
  dataGaps: z.array(z.string()).describe("Up to 3 gaps in how the data is captured that limit this analysis"),
});
export type AiAnalysis = z.infer<typeof AiSchema> & { model: string; generatedAt: string };
export type Insights = { kpis: Kpi[]; sections: InsightSection[]; ai: AiAnalysis | { error: string } | null; spotlightTitle: string };

export type FeedbackReportOut = {
  headers: string[];
  rows: Cell[][];
  charts: Chart[];
  summary: { metric: string; detail: string; value: string; icon: "trend_up" | "trend_down" | "alert" | "check" | "chart"; color: string }[];
  truncated: boolean;
  insights: Insights;
};

const REPORT_MODEL = process.env.IRIS_REPORT_MODEL || "claude-sonnet-5-5";
const ROW_LIMIT = 2000;
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)}%` : "-");
const fmtDate = (d: unknown) =>
  d ? new Date(d as string).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : "-";
const monthLabel = (d: unknown) => new Date(d as string).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "short", year: "2-digit" });
const clip = (s: unknown, len: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, len);
const D = (k: string) => `nullif(trim(t.collected_info#>>'{intake,details,${k}}'), '')`;
const INT = (expr: string) => `(case when ${expr} ~ '^\\d+$' then (${expr})::int end)`;
const SENTIMENT = `coalesce(${D("sentiment")}, 'Not recorded')`;
const TRAINER = `coalesce(nullif(trim(t.collected_info->>'trainer'), ''), ${D("trainer")}, 'Not named')`;

// ── AI analysis ─────────────────────────────────────────────────────────────

let client: Anthropic | null = null;
const cache = new Map<string, { at: number; value: AiAnalysis }>();
const CACHE_MS = 6 * 3600_000;

async function analyse(kind: "hosted" | "trainer", payload: unknown, userId: string | null): Promise<AiAnalysis | { error: string } | null> {
  if (await isSandboxRequest()) return { error: "AI analysis is switched off in the training sandbox." };
  if (!process.env.ANTHROPIC_API_KEY) return { error: "AI analysis needs an Anthropic API key on the server." };
  const body = JSON.stringify(payload);
  const key = createHash("sha256").update(kind + body).digest("hex");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const subject =
    kind === "hosted"
      ? "hosted classes (classes Physique 57 runs for partner brands, corporates and communities, used to win new members). Judge turnout (attendees vs headcount), lead capture, guest sentiment and follow-up quality."
      : "trainer feedback logged by studio staff (lateness, no-shows, coaching quality, behaviour, assessments). Judge which trainers and studios need attention, how often classes are disrupted, and what coaching or scheduling changes would help.";
  try {
    client ??= new Anthropic();
    const res = await client.messages.parse(
      {
        model: REPORT_MODEL,
        max_tokens: 4000,
        system:
          `You are the operations analyst for Physique 57 India, a boutique fitness studio chain. You write the analysis section of an internal report about ${subject} ` +
          "Use only the data given. Quote numbers exactly. Name trainers, partners and studios when the data supports it; never name members. " +
          "Be specific and practical, no filler. Write in plain British/Indian English.",
        messages: [{ role: "user", content: `Report data (JSON):\n${body}` }],
        output_config: { effort: "low", format: zodOutputFormat(AiSchema) },
      } as Parameters<Anthropic["messages"]["parse"]>[0],
      { timeout: 90_000 },
    );
    await recordAiUsage({ userId, model: res.model ?? REPORT_MODEL, usage: res.usage, feature: "report_insights", detail: `${kind} feedback report` });
    if (res.stop_reason === "refusal" || !res.parsed_output) return { error: "The AI couldn't write an analysis for this data." };
    const value = { ...(res.parsed_output as z.infer<typeof AiSchema>), model: res.model ?? REPORT_MODEL, generatedAt: new Date().toISOString() };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (e) {
    return { error: `AI analysis failed: ${e instanceof Error ? e.message.slice(0, 160) : "unknown error"}` };
  }
}

// ── Hosted Class Feedback ───────────────────────────────────────────────────

export async function hostedClassReport(c: PoolClient, days: number | null, range: string, userId: string | null): Promise<FeedbackReportOut> {
  const where = `${range} and t.subcategory = 'Hosted Class Feedback'`;
  const base = `
    select t.ticket_id, t.title, t.created_at, t.status, coalesce(t.studio_name, '-') as studio,
           coalesce(${D("partnerName")}, ${D("eventName")}, nullif(trim(t.collected_info->>'issue_type'), ''), '-') as partner,
           ${D("eventName")} as event_name,
           ${INT(D("headcount"))} as headcount, ${INT(D("attendees"))} as attendees, ${INT(D("leadsCount"))} as leads,
           ${SENTIMENT} as sentiment, ${D("verbatim")} as verbatim, coalesce(${D("actionsTaken")}, ${D("issueDetail")}) as actions,
           coalesce(t.reporter_name, '-') as reporter, t.description
      from v_tickets_full t where ${where}`;
  const all = (await c.query(`${base} order by t.created_at desc limit ${ROW_LIMIT + 1}`, [days])).rows;
  const rows = all.slice(0, ROW_LIMIT);

  const [trend, byStudio, byPartner, bySentiment, byReporter] = await Promise.all([
    c.query(`select date_trunc('month', t.created_at at time zone 'Asia/Kolkata') as m, count(*)::int as events,
                    coalesce(sum(${INT(D("attendees"))}), 0)::int as attendees, coalesce(sum(${INT(D("leadsCount"))}), 0)::int as leads
               from v_tickets_full t where ${where} group by 1 order by 1`, [days]),
    c.query(`select coalesce(t.studio_name, '-') as label, count(*)::int as events,
                    coalesce(sum(${INT(D("headcount"))}), 0)::int as headcount, coalesce(sum(${INT(D("attendees"))}), 0)::int as attendees,
                    coalesce(sum(${INT(D("leadsCount"))}), 0)::int as leads
               from v_tickets_full t where ${where} group by 1 order by 2 desc`, [days]),
    c.query(`select coalesce(${D("partnerName")}, ${D("eventName")}, '-') as label, count(*)::int as events,
                    coalesce(sum(${INT(D("attendees"))}), 0)::int as attendees, coalesce(sum(${INT(D("leadsCount"))}), 0)::int as leads,
                    max(t.created_at) as last_at, string_agg(distinct coalesce(t.studio_name, '-'), ', ') as studios
               from v_tickets_full t where ${where} group by 1 order by 2 desc, 3 desc limit 25`, [days]),
    c.query(`select ${SENTIMENT} as label, count(*)::int as v from v_tickets_full t where ${where} group by 1 order by 2 desc`, [days]),
    c.query(`select coalesce(t.reporter_name, '-') as label, count(*)::int as v from v_tickets_full t where ${where} group by 1 order by 2 desc limit 10`, [days]),
  ]);

  const events = rows.length;
  const withCounts = rows.filter((r) => r.headcount !== null && r.attendees !== null);
  const headcount = withCounts.reduce((s, r) => s + n(r.headcount), 0);
  const attendeesKnown = withCounts.reduce((s, r) => s + n(r.attendees), 0);
  const attendees = rows.reduce((s, r) => s + n(r.attendees), 0);
  const leads = rows.reduce((s, r) => s + n(r.leads), 0);
  const leadsBase = rows.filter((r) => r.leads !== null && r.attendees !== null);
  const positive = rows.filter((r) => /calm|happy|positive|great|delight|loved/i.test(r.sentiment)).length;
  const negative = rows.filter((r) => /angry|upset|frustrat|negative|disappoint/i.test(r.sentiment)).length;
  const studios = new Set(rows.map((r) => r.studio).filter((s) => s !== "-")).size;
  const partners = new Set(rows.map((r) => r.partner).filter((s) => s !== "-")).size;
  const lowTurnout = withCounts.filter((r) => n(r.headcount) > 0 && n(r.attendees) / n(r.headcount) < 0.7);

  const kpis: Kpi[] = [
    { label: "Hosted classes", value: String(events), detail: `${partners} partners · ${studios} studios`, tone: "violet" },
    { label: "Guests attended", value: String(attendees), detail: rows.filter((r) => r.attendees !== null).length ? `${(attendees / rows.filter((r) => r.attendees !== null).length).toFixed(1)} per class (where logged)` : "Not logged", tone: "sky" },
    { label: "Turnout", value: pct(attendeesKnown, headcount), detail: `${attendeesKnown} of ${headcount} expected (where both logged)`, tone: lowTurnout.length ? "amber" : "emerald" },
    { label: "Leads captured", value: String(leads), detail: `${pct(leadsBase.reduce((s, r) => s + n(r.leads), 0), leadsBase.reduce((s, r) => s + n(r.attendees), 0))} of attendees`, tone: "emerald" },
    { label: "Positive sentiment", value: pct(positive, rows.filter((r) => r.sentiment !== "Not recorded" && r.sentiment !== "Don't know").length), detail: `${positive} positive · ${negative} negative (of classes with sentiment logged)`, tone: negative > positive ? "rose" : "emerald" },
    { label: "Low turnout classes", value: String(lowTurnout.length), detail: "Under 70% of expected headcount", tone: lowTurnout.length ? "rose" : "emerald" },
  ];

  const sections: InsightSection[] = [
    {
      title: "Hosted classes per month",
      subtitle: "Classes logged each month",
      span: "half",
      chart: { title: "Hosted classes", subtitle: "Per month", type: "line", seriesName: "Classes", data: trend.rows.map((r) => ({ name: monthLabel(r.m), value: r.events })) },
    },
    {
      title: "Guests and leads per month",
      subtitle: "Attendees captured each month",
      span: "half",
      chart: { title: "Attendees", subtitle: "Per month", type: "line", color: "#06b6d4", seriesName: "Attendees", data: trend.rows.map((r) => ({ name: monthLabel(r.m), value: r.attendees })) },
    },
    {
      title: "Studio performance",
      subtitle: "Turnout and lead capture by studio",
      span: "full",
      chart: { title: "Classes by studio", subtitle: `${events} classes`, type: "bar", data: byStudio.rows.slice(0, 12).map((r) => ({ name: r.label, value: r.events })) },
      table: {
        headers: ["Studio", "Classes", "Expected", "Attended", "Turnout", "Leads", "Leads / attendee"],
        rows: byStudio.rows.map((r) => [r.label, r.events, r.headcount, r.attendees, pct(r.attendees, r.headcount), r.leads, pct(r.leads, r.attendees)]),
      },
    },
    {
      title: "Partners and events",
      subtitle: "Who we hosted, ranked by number of classes",
      span: "full",
      table: {
        headers: ["Partner / event", "Classes", "Attended", "Leads", "Studios", "Last hosted"],
        rows: byPartner.rows.map((r) => [r.label, r.events, r.attendees, r.leads, r.studios, fmtDate(r.last_at)]),
      },
    },
    {
      title: "Guest sentiment",
      subtitle: "As recorded by the studio team",
      span: "half",
      chart: { title: "Sentiment", subtitle: "Share of classes", type: "pie", data: bySentiment.rows.map((r) => ({ name: r.label, value: r.v })) },
    },
    {
      title: "Who is logging feedback",
      subtitle: "Top reporters",
      span: "half",
      chart: { title: "Reports logged", subtitle: "By team member", type: "bar", color: "#10b981", data: byReporter.rows.map((r) => ({ name: r.label, value: r.v })) },
    },
    {
      title: "Low turnout classes",
      subtitle: "Attended under 70% of expected headcount",
      span: "full",
      table: {
        headers: ["Ticket", "Date", "Studio", "Partner / event", "Expected", "Attended", "Turnout", "Notes"],
        rows: lowTurnout.slice(0, 25).map((r) => [r.ticket_id, fmtDate(r.created_at), r.studio, r.partner, n(r.headcount), n(r.attendees), pct(n(r.attendees), n(r.headcount)), clip(r.actions ?? r.verbatim, 160) || "-"]),
      },
    },
    {
      title: "What guests said",
      subtitle: "Most recent verbatim feedback",
      span: "full",
      table: {
        headers: ["Ticket", "Date", "Partner / event", "Sentiment", "Feedback", "Follow-up"],
        rows: rows.filter((r) => r.verbatim || r.actions).slice(0, 20).map((r) => [r.ticket_id, fmtDate(r.created_at), r.partner, r.sentiment, clip(r.verbatim, 220) || "-", clip(r.actions, 180) || "-"]),
      },
    },
  ];

  const ai = events
    ? await analyse(
        "hosted",
        {
          period: days ? `last ${days} days` : "all time",
          kpis: kpis.map((k) => `${k.label}: ${k.value} (${k.detail})`),
          byStudio: byStudio.rows,
          byPartner: byPartner.rows.map((r) => ({ ...r, last_at: fmtDate(r.last_at) })),
          sentiment: bySentiment.rows,
          monthly: trend.rows.map((r) => ({ month: monthLabel(r.m), events: r.events, attendees: r.attendees, leads: r.leads })),
          classes: rows.slice(0, 80).map((r) => ({
            date: fmtDate(r.created_at), studio: r.studio, partner: r.partner, expected: r.headcount, attended: r.attendees, leads: r.leads,
            sentiment: r.sentiment, feedback: clip(r.verbatim, 240), followUp: clip(r.actions, 200), summary: r.verbatim || r.actions ? undefined : clip(r.description, 200),
          })),
        },
        userId,
      )
    : null;

  return {
    headers: ["Ticket", "Date", "Studio", "Partner / event", "Expected", "Attended", "Turnout", "Leads", "Sentiment", "Feedback", "Follow-up", "Logged by"],
    rows: rows.map((r) => [
      r.ticket_id, fmtDate(r.created_at), r.studio, r.partner, r.headcount ?? "-", r.attendees ?? "-",
      r.headcount && r.attendees !== null ? pct(n(r.attendees), n(r.headcount)) : "-", r.leads ?? "-", r.sentiment,
      clip(r.verbatim, 300) || "-", clip(r.actions, 300) || "-", r.reporter,
    ]),
    charts: sections.filter((s) => s.chart).map((s) => s.chart!),
    summary: kpis.map((k) => ({
      metric: k.label, detail: k.detail, value: k.value,
      icon: k.tone === "rose" || k.tone === "amber" ? "alert" : "chart",
      color: TONE_SUMMARY[k.tone],
    })),
    truncated: all.length > ROW_LIMIT,
    insights: { kpis, sections, ai, spotlightTitle: "Partner & event spotlight" },
  };
}

// ── Trainer Feedback ────────────────────────────────────────────────────────

export async function trainerFeedbackReport(c: PoolClient, days: number | null, range: string, userId: string | null): Promise<FeedbackReportOut> {
  // Assessment tickets are filed under Trainer Feedback too but are not feedback.
  const where = `${range} and t.category = 'Trainer Feedback' and not ('trainer-assessment' = any(coalesce(t.tags, '{}')))`;
  const NOSHOW = `(t.subcategory ilike '%no-show%' or t.title ~* 'no[ -]?show')`;
  const LATE = `(t.subcategory ~* 'late|punctual|reporting-time' or t.title ~* '\\mlate\\M')`;
  const CANCELLED = `(concat_ws(' ', t.title, t.description, t.collected_info::text) ~* 'class (was |got |had to be )?cancel')`;
  const base = `
    select t.ticket_id, t.title, t.created_at, t.status, coalesce(t.studio_name, '-') as studio, ${TRAINER} as trainer,
           coalesce(t.subcategory, '-') as subcategory, ${INT(D("minutesLate"))} as minutes_late, ${D("coverArranged")} as cover,
           ${SENTIMENT} as sentiment, ${D("observedBy")} as observed_by, ${D("verbatim")} as verbatim, ${D("actionsTaken")} as actions,
           ${D("raisedWithTrainer")} as raised, ${NOSHOW} as no_show, ${LATE} as late, ${CANCELLED} as cancelled,
           coalesce(t.reporter_name, '-') as reporter, t.description
      from v_tickets_full t where ${where}`;
  const all = (await c.query(`${base} order by t.created_at desc limit ${ROW_LIMIT + 1}`, [days])).rows;
  const rows = all.slice(0, ROW_LIMIT);

  const [trend, bySub, byStudio, byTrainer, bySentiment, byCover, assessments] = await Promise.all([
    c.query(`select date_trunc('month', t.created_at at time zone 'Asia/Kolkata') as m, count(*)::int as v,
                    count(*) filter (where ${LATE})::int as late, count(*) filter (where ${NOSHOW})::int as no_show
               from v_tickets_full t where ${where} group by 1 order by 1`, [days]),
    c.query(`select coalesce(t.subcategory, '-') as label, count(*)::int as v from v_tickets_full t where ${where} group by 1 order by 2 desc`, [days]),
    c.query(`select coalesce(t.studio_name, '-') as label, count(*)::int as v,
                    count(*) filter (where ${LATE})::int as late, count(*) filter (where ${NOSHOW})::int as no_show
               from v_tickets_full t where ${where} group by 1 order by 2 desc`, [days]),
    c.query(`with f as (select ${TRAINER} as trainer, t.* from v_tickets_full t where ${where})
             select f.trainer as label, count(*)::int as v,
                    count(*) filter (where ${LATE.replace(/t\./g, "f.")})::int as late,
                    count(*) filter (where ${NOSHOW.replace(/t\./g, "f.")})::int as no_show,
                    round(avg(${INT(D("minutesLate")).replace(/t\./g, "f.")})::numeric, 1)::float8 as avg_late,
                    mode() within group (order by f.subcategory) as top_issue,
                    string_agg(distinct coalesce(f.studio_name, '-'), ', ') as studios,
                    max(f.created_at) as last_at,
                    (select round(avg(a.score)::numeric, 1)::float8 from iris.trainer_assessments a where lower(a.trainer_name) = lower(f.trainer)) as avg_score
               from f group by f.trainer order by 2 desc limit 30`, [days]),
    c.query(`select ${SENTIMENT} as label, count(*)::int as v from v_tickets_full t where ${where} group by 1 order by 2 desc`, [days]),
    c.query(`select coalesce(${D("coverArranged")}, 'Not recorded') as label, count(*)::int as v from v_tickets_full t where ${where} and (${LATE} or ${NOSHOW}) group by 1 order by 2 desc`, [days]),
    c.query(`select a.trainer_name as label, count(*)::int as v, round(avg(a.score)::numeric, 1)::float8 as avg_score,
                    min(a.score)::float8 as min_score, max(a.submitted_at) as last_at,
                    mode() within group (order by a.band) as band
               from iris.trainer_assessments a
              where ($1::int is null or a.submitted_at >= now() - make_interval(days => $1::int))
              group by 1 order by 3 asc nulls last limit 30`, [days]),
  ]);

  const total = rows.length;
  const late = rows.filter((r) => r.late);
  const noShows = rows.filter((r) => r.no_show);
  const cancelled = noShows.filter((r) => r.cancelled);
  const minutes = late.map((r) => r.minutes_late).filter((m): m is number => typeof m === "number");
  const avgLate = minutes.length ? minutes.reduce((a, b) => a + b, 0) / minutes.length : 0;
  const trainers = byTrainer.rows.filter((r) => r.label !== "Not named");
  const repeat = trainers.filter((r) => r.v >= 3);
  const negative = rows.filter((r) => /angry|upset|frustrat|negative|disappoint/i.test(r.sentiment)).length;
  const assessed = assessments.rows.filter((r) => r.avg_score !== null);
  const avgScore = assessed.length ? assessed.reduce((s, r) => s + r.avg_score * r.v, 0) / assessed.reduce((s, r) => s + r.v, 0) : null;

  const buckets = [
    { name: "0-5 min", test: (m: number) => m <= 5 },
    { name: "6-10 min", test: (m: number) => m > 5 && m <= 10 },
    { name: "11-20 min", test: (m: number) => m > 10 && m <= 20 },
    { name: "Over 20 min", test: (m: number) => m > 20 },
  ].map((b) => ({ name: b.name, value: minutes.filter(b.test).length }));

  const kpis: Kpi[] = [
    { label: "Feedback logged", value: String(total), detail: `${trainers.length} trainers named`, tone: "violet" },
    { label: "Late arrivals", value: String(late.length), detail: minutes.length ? `Avg ${avgLate.toFixed(1)} min late` : "Minutes not recorded", tone: late.length ? "amber" : "emerald" },
    { label: "No-shows", value: String(noShows.length), detail: `${cancelled.length} led to a cancelled class`, tone: cancelled.length ? "rose" : noShows.length ? "amber" : "emerald" },
    { label: "Repeat trainers", value: String(repeat.length), detail: "3 or more tickets in the period", tone: repeat.length ? "rose" : "emerald" },
    { label: "Negative sentiment", value: pct(negative, rows.filter((r) => r.sentiment !== "Not recorded" && r.sentiment !== "Don't know").length), detail: `${negative} of ${rows.filter((r) => r.sentiment !== "Not recorded" && r.sentiment !== "Don't know").length} with sentiment logged`, tone: negative ? "amber" : "emerald" },
    { label: "Assessment score", value: avgScore === null ? "-" : avgScore.toFixed(1), detail: `${assessed.reduce((s, r) => s + r.v, 0)} assessments in the period`, tone: "indigo" },
  ];

  const sections: InsightSection[] = [
    {
      title: "Feedback per month",
      subtitle: "All trainer feedback tickets",
      span: "half",
      chart: { title: "Tickets", subtitle: "Per month", type: "line", seriesName: "Tickets", data: trend.rows.map((r) => ({ name: monthLabel(r.m), value: r.v })) },
    },
    {
      title: "Late arrivals per month",
      subtitle: "Lateness and punctuality tickets",
      span: "half",
      chart: { title: "Late arrivals", subtitle: "Per month", type: "line", color: "#f59e0b", seriesName: "Late", data: trend.rows.map((r) => ({ name: monthLabel(r.m), value: r.late })) },
    },
    {
      title: "Trainer leaderboard",
      subtitle: "Ranked by tickets in the period, with assessment average",
      span: "full",
      chart: { title: "Tickets by trainer", subtitle: "Top 12", type: "bar", data: trainers.slice(0, 12).map((r) => ({ name: r.label, value: r.v })) },
      table: {
        headers: ["Trainer", "Tickets", "Late", "Avg min late", "No-shows", "Top issue", "Studios", "Assessment avg", "Latest"],
        rows: byTrainer.rows.map((r) => [r.label, r.v, r.late, r.avg_late ?? "-", r.no_show, r.top_issue ?? "-", r.studios, r.avg_score ?? "-", fmtDate(r.last_at)]),
      },
    },
    {
      title: "Issue types",
      subtitle: "Subcategory breakdown",
      span: "half",
      chart: { title: "Issue types", subtitle: `${total} tickets`, type: "bar", color: "#6366f1", data: bySub.rows.slice(0, 12).map((r) => ({ name: r.label, value: r.v })) },
    },
    {
      title: "Sentiment",
      subtitle: "As recorded by the studio team",
      span: "half",
      chart: { title: "Sentiment", subtitle: "Share of tickets", type: "pie", data: bySentiment.rows.map((r) => ({ name: r.label, value: r.v })) },
    },
    {
      title: "How late",
      subtitle: "Minutes late, where recorded",
      span: "half",
      chart: { title: "Minutes late", subtitle: `${minutes.length} recorded`, type: "bar", color: "#f43f5e", data: buckets },
    },
    {
      title: "Cover for late / no-show",
      subtitle: "What happened to the class",
      span: "half",
      chart: { title: "Cover arranged", subtitle: "Late and no-show tickets", type: "pie", data: byCover.rows.map((r) => ({ name: r.label, value: r.v })) },
    },
    {
      title: "Studios",
      subtitle: "Where trainer issues are logged",
      span: "full",
      table: {
        headers: ["Studio", "Tickets", "Late", "No-shows", "Share"],
        rows: byStudio.rows.map((r) => [r.label, r.v, r.late, r.no_show, pct(r.v, total)]),
      },
    },
    {
      title: "Assessments",
      subtitle: "Trainer assessment scores in the period, lowest average first",
      span: "full",
      table: {
        headers: ["Trainer", "Assessments", "Avg score", "Lowest", "Typical band", "Latest"],
        rows: assessments.rows.map((r) => [r.label, r.v, r.avg_score ?? "-", r.min_score ?? "-", r.band ?? "-", fmtDate(r.last_at)]),
      },
    },
    {
      title: "No-shows",
      subtitle: "Every no-show in the period; cancelled classes need resolving",
      span: "full",
      table: {
        headers: ["Ticket", "Date", "Trainer", "Studio", "Cover", "Class cancelled", "Status"],
        rows: noShows.slice(0, 30).map((r) => [r.ticket_id, fmtDate(r.created_at), r.trainer, r.studio, r.cover ?? "-", r.cancelled ? "Yes" : "No", r.status]),
      },
    },
    {
      title: "What staff observed",
      subtitle: "Most recent verbatim notes",
      span: "full",
      table: {
        headers: ["Ticket", "Date", "Trainer", "Issue", "Sentiment", "Note", "Action taken"],
        rows: rows.filter((r) => r.verbatim || r.actions).slice(0, 20).map((r) => [r.ticket_id, fmtDate(r.created_at), r.trainer, r.subcategory, r.sentiment, clip(r.verbatim, 220) || "-", clip(r.actions, 160) || "-"]),
      },
    },
  ];

  const ai = total
    ? await analyse(
        "trainer",
        {
          period: days ? `last ${days} days` : "all time",
          kpis: kpis.map((k) => `${k.label}: ${k.value} (${k.detail})`),
          trainers: byTrainer.rows.map((r) => ({ ...r, last_at: fmtDate(r.last_at) })),
          issueTypes: bySub.rows,
          studios: byStudio.rows,
          minutesLate: buckets,
          cover: byCover.rows,
          sentiment: bySentiment.rows,
          assessments: assessments.rows.map((r) => ({ ...r, last_at: fmtDate(r.last_at) })),
          monthly: trend.rows.map((r) => ({ month: monthLabel(r.m), tickets: r.v, late: r.late, noShows: r.no_show })),
          tickets: rows.slice(0, 80).map((r) => ({
            date: fmtDate(r.created_at), trainer: r.trainer, studio: r.studio, issue: r.subcategory, minutesLate: r.minutes_late, cover: r.cover,
            cancelled: r.cancelled || undefined, sentiment: r.sentiment, note: clip(r.verbatim, 220) || clip(r.description, 200), action: clip(r.actions, 160),
          })),
        },
        userId,
      )
    : null;

  return {
    headers: ["Ticket", "Date", "Trainer", "Studio", "Issue", "Minutes late", "Cover", "Class cancelled", "Sentiment", "Observed by", "Note", "Action taken", "Logged by"],
    rows: rows.map((r) => [
      r.ticket_id, fmtDate(r.created_at), r.trainer, r.studio, r.subcategory, r.minutes_late ?? "-", r.cover ?? "-",
      r.no_show ? (r.cancelled ? "Yes" : "No") : "-", r.sentiment, r.observed_by ?? "-", clip(r.verbatim, 300) || "-", clip(r.actions, 300) || "-", r.reporter,
    ]),
    charts: sections.filter((s) => s.chart).map((s) => s.chart!),
    summary: kpis.map((k) => ({
      metric: k.label, detail: k.detail, value: k.value,
      icon: k.tone === "rose" || k.tone === "amber" ? "alert" : "chart",
      color: TONE_SUMMARY[k.tone],
    })),
    truncated: all.length > ROW_LIMIT,
    insights: { kpis, sections, ai, spotlightTitle: "Trainer spotlight" },
  };
}

const TONE_SUMMARY: Record<Tone, string> = {
  violet: "bg-violet-500/10 text-violet-600",
  sky: "bg-sky-500/10 text-sky-600",
  emerald: "bg-emerald-500/10 text-emerald-600",
  amber: "bg-amber-500/10 text-amber-600",
  rose: "bg-rose-500/10 text-rose-600",
  indigo: "bg-indigo-500/10 text-indigo-600",
};
