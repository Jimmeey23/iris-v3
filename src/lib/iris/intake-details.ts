/**
 * Per-ticket-type intake questions and the rich ticket draft built from them.
 *
 * The intake form won't offer "Review ticket" until the required answers for the
 * chosen category/sub-category are in (e.g. what the client said word for word, how
 * they feel, when it happened). The draft then carries everything the owner needs:
 * routing, predicted owner, SLA and expected closure, reporter, departments
 * involved, member profile, action steps from the Knowledge Base, related tickets
 * and dynamic tags.
 */
import { isAboutTrainer, trainerRouteFor } from "./trainer-routing";
import { ALL_TICKETS } from "./sample-tickets";
import { DEPARTMENTS, DEPT_MAP, EMPLOYEES, EMPLOYEE_MAP, STUDIO_MAP } from "./types";
import { KNOWLEDGE_ARTICLES } from "./knowledge-base-data";
import { TEMPLATE_MAP } from "./templates";
import type { AgentTicketDraft, CurrentUser, IntakeState } from "./store";
import { descriptionText } from "./description-format";
import { slaPreview } from "./sla-display";
import { pinWhen } from "./when";
import { realMomenceId } from "./momence-id";
import { FIELDS, fieldsFor, isSpecial, missingFields } from "./intake-schema";

// ── Questions ────────────────────────────────────────────────────────────────

/** Any field key from the intake schema (see ./intake-schema). */
export type DetailKey = string;

/** Required answers still missing for this report, as readable labels. */
export function missingDetails(s: IntakeState): string[] {
  return missingFields(s).map((f) => f.label.toLowerCase());
}

/** Pre-fill answers we can read straight from the message: quoted words, mood words. */
export function detailsFromText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const quote = /["“]([^"”]{6,})["”]/.exec(text)?.[1];
  if (quote) out.verbatim = quote.trim();
  const t = text.toLowerCase();
  if (/\b(cancel(ling)? (my|her|his|their|the) (membership|package)|(wants?|going|threaten(s|ed|ing)?|planning) to (leave(?! (early|now|class|the class|before|at|by|after))|quit|cancel (her|his|their|my|the) |stop coming)|leav(e|ing) (physique|p57|us|the studio for good)|quit(ting)? (physique|p57)|never coming back|won'?t (come|be) back|(bad|negative|one[- ]star|google) review|refund or)\b/.test(t)) out.sentiment = "Threatening to leave";
  else if (/\b(furious|angry|shouting|yelled|rude|livid)\b/.test(t)) out.sentiment = "Angry";
  else if (/\b(frustrat(ed|ing|ion)|annoyed|upset|irritated|fed up)\b/.test(t)) out.sentiment = "Frustrated";
  else if (/\b(disappoint(ed|ing|ment)|unhappy|sad|not happy)\b/.test(t)) out.sentiment = "Disappointed";
  if (/\b(injur(y|ed|ies)|bleeding|fell (down|off|over|on)|faint(ed|ing)|collapsed|ambulance|(got|was|is|were) hurt|hurt (her|his|their|my))\b/.test(t.replace(/\b(no|not|nobody|without|wasn'?t|never)( one)?( (was|got|is|any))? (injur\w*|hurt)/g, " "))) out.injury = /ambulance|hospital|collapsed|fainted/.test(t) ? "Needs medical attention" : "Minor (first aid)";
  // "raised by instructor", "member reported…": who it came from, so the card can ask their name.
  const from = /\b(?:raised?|reported|flagged|noticed|told|informed)\b(?: \w+){0,2} by (?:the |an? |our )?(member|client|instructor|trainer|housekeep\w*|front desk|vendor)\b|\b(member|client|instructor|trainer)s? (?:has |have )?(?:raised|reported|complained|flagged|told|said|noticed|informed|mentioned)\b/.exec(t);
  const who = from?.[1] ?? from?.[2];
  if (who) {
    const role = /member|client/.test(who) ? "Member" : /instructor|trainer/.test(who) ? "Trainer" : /housekeep/.test(who) ? "Housekeeping" : who === "vendor" ? "Vendor" : "Front desk";
    out.reportedBy = role;
    if (role === "Member" || role === "Front desk") out.observedBy = role;
  }
  if (/\b(out of order|not working|broken|dead|won'?t turn on)\b/.test(t)) out.usable = "Out of use";
  return out;
}

/** "Today", "Yesterday", "This week", or a date, as chips for the When row. */
export const WHEN_CHIPS = ["Today", "Yesterday", "Earlier this week"] as const;

// ── Member profile ───────────────────────────────────────────────────────────

export type MemberSnapshot = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  totalVisits?: number;
  firstSeen?: string | null;
  lastSeen?: string | null;
  tags?: string[];
  memberships: Array<{ name: string; type?: string; endDate?: string | null; creditsLeft?: number | null; creditsTotal?: number | null; frozen?: boolean }>;
  recentVisits: Array<{ name: string; startsAt?: string; teacher?: string | null; location?: string | null; checkedIn?: boolean; cancelled?: boolean }>;
};

type MemberDetailsResponse = {
  member: { id: string; name: string; email: string | null; phone: string | null; totalVisits: number; firstSeen: string | null; lastSeen: string | null; tags: string[] } | null;
  activeMemberships: Array<{ name: string; type: string; endDate: string | null; isFrozen: boolean; classCreditsLeft: number | null; classCreditsTotal: number | null }>;
  recentBookings: Array<{ checkedIn: boolean; cancelledAt: string | null; session: { name: string; startsAt: string; teacher: string | null; location: string | null } | null }>;
};

export function toMemberSnapshot(id: string, name: string, d: MemberDetailsResponse): MemberSnapshot {
  const m = d.member;
  return {
    id,
    name: m?.name ?? name,
    email: m?.email,
    phone: m?.phone,
    totalVisits: m?.totalVisits,
    firstSeen: m?.firstSeen,
    lastSeen: m?.lastSeen,
    tags: m?.tags ?? [],
    memberships: (d.activeMemberships ?? []).map((x) => ({
      name: x.name, type: x.type, endDate: x.endDate, creditsLeft: x.classCreditsLeft, creditsTotal: x.classCreditsTotal, frozen: x.isFrozen,
    })),
    recentVisits: (d.recentBookings ?? [])
      .filter((b) => b.session)
      .sort((a, b) => (b.session!.startsAt ?? "").localeCompare(a.session!.startsAt ?? ""))
      .slice(0, 6)
      .map((b) => ({ name: b.session!.name, startsAt: b.session!.startsAt, teacher: b.session!.teacher, location: b.session!.location, checkedIn: b.checkedIn, cancelled: Boolean(b.cancelledAt) })),
  };
}

const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-");

export function memberLines(m: MemberSnapshot): string[] {
  const lines = [
    `${m.name} (${m.id})${[m.phone, m.email].filter(Boolean).length ? ` · ${[m.phone, m.email].filter(Boolean).join(" · ")}` : ""}`,
    `${m.totalVisits ?? 0} visits · member since ${day(m.firstSeen)} · last visit ${day(m.lastSeen)}`,
  ];
  for (const ms of m.memberships) {
    const credits = ms.creditsTotal ? ` · ${ms.creditsLeft ?? 0}/${ms.creditsTotal} credits left` : "";
    lines.push(`Active: ${ms.name}${credits}${ms.endDate ? ` · ends ${day(ms.endDate)}` : ""}${ms.frozen ? " · FROZEN" : ""}`);
  }
  if (!m.memberships.length) lines.push("No active membership");
  for (const v of m.recentVisits.slice(0, 4)) {
    lines.push(`Visit: ${v.name} · ${day(v.startsAt)}${v.teacher ? ` · ${v.teacher}` : ""}${v.cancelled ? " · cancelled" : v.checkedIn ? " · checked in" : ""}`);
  }
  if (m.tags?.length) lines.push(`Momence tags: ${m.tags.join(", ")}`);
  return lines;
}

// ── Rich draft ───────────────────────────────────────────────────────────────

export type DraftExtras = {
  reporter: { name: string; role: string; email?: string };
  owner?: { id: string; name: string; role: string; reason: string };
  departmentsInvolved: string[];
  slaResponse: string;
  slaResolution: string;
  expectedClosure: string;
  actionSteps: string[];
  kbArticle?: { id: string; title: string };
  related: Array<{ id: string; ticketId: string; title: string; status: string }>;
  member?: MemberSnapshot;
  when?: string | null;
  area?: string | null;
  classFormat?: string | null;
  trainer?: { name: string } | null;
  session?: { name: string; subtitle?: string } | null;
  details: Record<string, string>;
};


/** Best Knowledge Base guide for this sub-category (via its linked ticket forms, then by name). */
const GENERIC_WORDS = new Set(["and", "the", "for", "issue", "issues", "problem", "problems", "repair", "repairs", "malfunction", "studio", "general", "maintenance", "equipment", "class", "client", "feedback", "request", "not", "other", "too"]);
const subjectWords = (x: string | null | undefined) => new Set((x ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !GENERIC_WORDS.has(w)));

/** The guide for this exact issue, or none: sharing only a category gave AC tickets bike-repair steps. */
export function kbFor(category: string | null, subcategory: string | null) {
  if (!subcategory) return undefined;
  const sub = (subcategory ?? "").toLowerCase();
  const scored = KNOWLEDGE_ARTICLES.map((a) => {
    let score = 0;
    const topic = subjectWords(a.subcategory), heading = subjectWords(a.title);
    const subject = [...subjectWords(subcategory)];
    const shared = subject.filter((w) => topic.has(w) || heading.has(w)).length;
    if (subject.length && shared / subject.length >= 0.6) score += shared * (a.category === category ? 2 : 1);
    for (const code of a.relatedTemplates ?? []) {
      const t = TEMPLATE_MAP[code];
      if (t?.subcategory && t.subcategory.toLowerCase() === sub) score += 5;
    }
    if (sub && a.title.toLowerCase().includes(sub)) score += 4;
    if (sub && (a.subcategory ?? "").toLowerCase() === sub) score += 3;
    return { a, score };
  }).filter((x) => x.score >= 2 && x.a.steps?.length);
  return scored.sort((x, y) => y.score - x.score)[0]?.a;
}

const DEFAULT_STEPS: Record<string, string[]> = {
  "Trainer Feedback": ["Call the client within the response SLA and acknowledge the feedback", "Share the feedback privately with the trainer and their head trainer", "Agree a corrective action (coaching, observation, class change)", "Update the client on what was done and log it on the ticket"],
  "Class Experience": ["Acknowledge the client and apologise for the experience", "Check the class roster and trainer notes in Momence", "Fix the root cause (room, music, capacity, timing)", "Offer a goodwill gesture if appropriate and confirm with the client"],
  "Customer Service and Communication": ["Call the client back and confirm what they need", "Review the interaction with the staff member involved", "Resolve the request and confirm in writing", "Note any process gap for the team"],
  "Pricing and Memberships": ["Pull up the member's membership and payment history in Momence", "Confirm what they're asking for against policy", "Apply the change or explain the policy clearly", "Confirm the outcome with the member in writing"],
  "Repair and Maintenance": ["Take the item out of use and label it if unsafe", "Raise it with the vendor / technician with photos", "Track the visit date and test after repair", "Return it to use and close with the fix noted"],
  "Safety and Security": ["Make sure everyone is safe and first aid is given", "Record what happened, witnesses and CCTV timestamps", "Inform the Studio Director and follow up with the person affected", "Close with the root cause and prevention step"],
};

export function buildRichDraft(s: IntakeState, user: CurrentUser): { draft: AgentTicketDraft; extras: DraftExtras } {
  const studio = s.studioCode ? STUDIO_MAP[s.studioCode] : undefined;
  const who = s.member?.name ?? s.clientNameHint ?? undefined;
  const d = s.details ?? {};
  const sla = slaPreview(s.priority);
  const when = pinWhen(s.when);
  const memberId = realMomenceId(s.member?.id);
  const sessionId = realMomenceId(s.session?.id);

  // Departments involved: the routed one, plus who else has to act.
  const manual = s.manualRouting && (s.manualRouting.departmentCode || s.manualRouting.ownerId) ? s.manualRouting : null;
  const dept = manual?.departmentCode ?? s.department;
  const involved = new Set<string>([...(dept ? [dept] : []), ...(s.routing?.departmentCodes ?? [])]);
  if (s.trainer) involved.add("TRN");
  if (s.member && s.department !== "SCS") involved.add("SCS");
  if (["Repair and Maintenance", "Studio Amenities and Facilities"].includes(s.category ?? "")) involved.add("FAC");
  if (s.category === "Safety and Security") involved.add("OPS");
  const departmentsInvolved = [...involved].filter((c) => DEPT_MAP[c]);

  // Predicted owner: available, in the department, covering the studio, lightest load.
  let owner: DraftExtras["owner"];
  if (dept) {
    const pool = EMPLOYEES.filter((e) => e.departmentCode === dept);
    const ranked = pool
      .map((e) => ({
        e,
        score:
          (e.availability === "available" ? 0 : 50) +
          (s.studioCode && e.studioCodes?.includes(s.studioCode) ? 0 : 20) +
          (e.maxWorkload ? (100 * (e.workload ?? 0)) / e.maxWorkload : e.workload ?? 0) / 4,
      }))
      .sort((a, b) => a.score - b.score);
    const top = ranked[0]?.e;
    const head = DEPARTMENTS.find((x) => x.code === dept)?.headId;
    const routed = manual?.ownerId
      ? EMPLOYEE_MAP[manual.ownerId]
      : s.routing?.owner && s.routing.departmentCode === s.department && !manual?.departmentCode
        ? EMPLOYEE_MAP[s.routing.owner.id]
        : undefined;
    // About a trainer: only their managers or an admin, never someone else on the team.
    const about = {
      category: s.category, title: s.title, description: s.text, studioCode: s.studioCode,
      collectedInfo: { _routing: { rule: s.routing?.ruleId }, intake: { trainer: s.trainer ?? (s.trainerNameHint ? { name: s.trainerNameHint } : null) } },
    };
    const route = isAboutTrainer(about) ? trainerRouteFor(about, EMPLOYEES) : null;
    const manager = route && !(routed && route.allowed.includes(routed.id)) ? EMPLOYEE_MAP[route.owners[0]] : undefined;
    const pick = route ? manager ?? (routed && route.allowed.includes(routed.id) ? routed : undefined) : routed ?? top ?? (head ? EMPLOYEE_MAP[head] : undefined);
    if (pick) {
      owner = {
        id: pick.id,
        name: pick.name,
        role: pick.role,
        reason: manager
          ? "Tickets about a trainer go to their reporting manager"
          : routed && manual?.ownerId
          ? "Picked by you"
          : routed
          ? s.routing?.ownershipRule ?? (s.routing?.owner?.source === "ai" ? "Suggested by IRIS from skills and studio" : `${DEPT_MAP[dept]?.name ?? dept}, ${pick.workload ?? 0}/${pick.maxWorkload ?? "?"} open`)
          : top
          ? `${DEPT_MAP[dept]?.name ?? dept}${s.studioCode && pick.studioCodes?.includes(s.studioCode) ? `, covers ${studio?.name.split(",")[0]}` : ""}, ${pick.workload ?? 0}/${pick.maxWorkload ?? "?"} open`
          : `Head of ${DEPT_MAP[dept]?.name ?? dept} (nobody else in the team)`,
      };
    }
  }

  const kb = kbFor(s.category, s.subcategory);
  const actionSteps = (kb?.steps?.length ? kb.steps : DEFAULT_STEPS[s.category ?? ""] ?? ["Contact the person affected and confirm the details", "Fix the root cause", "Confirm the outcome and close with notes"]).slice(0, 7);

  const related = ALL_TICKETS.filter(
    (t) =>
      t.status !== "resolved" && t.status !== "closed" &&
      ((memberId && t.clientMomenceId === memberId) || (s.studioCode && t.studioCode === s.studioCode && s.subcategory && t.subcategory === s.subcategory)),
  )
    .slice(0, 5)
    .map((t) => ({ id: t.id, ticketId: t.ticketId, title: t.title, status: t.status }));

  const snap = s.memberSnapshot;
  const tags = new Set<string>(
    [s.category, s.subcategory, studio?.name.split(",")[0], s.area, s.classFormat, d.sentiment, d.impact, d.usable, d.injury].filter((x) => x && x !== "Don't know") as string[],
  );
  if (s.trainer) tags.add(`trainer:${s.trainer.name}`);
  if (s.member) tags.add("member");
  if (related.length) tags.add("repeat-issue");
  if (snap) {
    if ((snap.totalVisits ?? 0) <= 3) tags.add("new-client");
    if ((snap.totalVisits ?? 0) >= 100) tags.add("loyal-client");
    if (snap.memberships.some((m) => m.frozen)) tags.add("frozen-membership");
    if (snap.memberships.some((m) => m.creditsTotal && (m.creditsLeft ?? 0) <= 2)) tags.add("low-credits");
    if (!snap.memberships.length) tags.add("no-active-membership");
    if (snap.tags?.some((t) => /vip/i.test(t))) tags.add("VIP");
  }
  if (d.sentiment === "Threatening to leave") tags.add("churn-risk");

  const title =
    s.title ??
    [s.subcategory ?? s.category, s.trainer ? s.trainer.name : who, studio ? studio.name.split(",")[0] : null].filter(Boolean).join(" - ");

  const section = (h: string, body?: string | string[] | null) =>
    body && (Array.isArray(body) ? body.length : body.trim()) ? `\n${h}\n${Array.isArray(body) ? body.map((x) => `- ${x}`).join("\n") : body.trim()}` : "";
  const rawDescription = [
    s.summary?.trim() ? `${s.summary.trim()}\n\nOriginal message:\n${s.text.trim()}` : s.text.trim(),
    section(
      "Details captured",
      fieldsFor(s)
        .filter((f) => !isSpecial(f.key) && (d[f.key] ?? "").trim())
        .map((f) => `${FIELDS[f.key].label}: ${f.key === "verbatim" || f.key === "complaintWhat" ? `"${d[f.key]!.trim()}"` : d[f.key]!.trim()}`),
    ),
    section("Still unknown", missingFields(s).map((f) => f.label)),
    section(
      "Context",
      [
        when && `When: ${when}`,
        studio && `Studio: ${studio.name}${s.area ? ` · ${s.area}` : ""}`,
        s.session && `Class: ${s.session.name}${s.session.subtitle ? ` · ${s.session.subtitle}` : ""}${sessionId ? ` (${sessionId})` : ""}`,
        (s.trainer?.name ?? s.trainerNameHint) && `Trainer: ${s.trainer?.name ?? s.trainerNameHint}`,
        s.classFormat && !s.session && `Format: ${s.classFormat}`,
      ].filter(Boolean) as string[],
    ),
    section("Member profile", snap ? memberLines(snap) : s.member ? [`${s.member.name}${memberId ? ` (${memberId})` : " (not found in Momence)"}`] : null),
    section("Related open tickets", related.map((r) => `${r.ticketId} - ${r.title}`)),
  ].join("\n");
  const description = descriptionText(rawDescription);

  const extras: DraftExtras = {
    reporter: { name: user.name, role: user.role, email: user.email },
    owner,
    departmentsInvolved,
    slaResponse: sla.response,
    slaResolution: sla.resolution,
    expectedClosure: sla.resolveByLabel,
    actionSteps,
    kbArticle: kb ? { id: kb.id, title: kb.title } : undefined,
    related,
    member: snap ?? undefined,
    when: when || null,
    area: s.area ?? null,
    classFormat: s.session ? null : s.classFormat ?? null,
    trainer: s.trainer ? { name: s.trainer.name } : s.trainerNameHint ? { name: s.trainerNameHint } : null,
    session: s.session ? { name: s.session.name, subtitle: s.session.subtitle } : null,
    // Impact answers left over from another category were never asked here, so they don't travel.
    details: Object.fromEntries(Object.entries(d).filter(([k]) => !["memberImpact", "impact", "membersComplained"].includes(k) || fieldsFor(s).some((f) => f.key === k))),
  };

  const draft: AgentTicketDraft = {
    title: title.slice(0, 200),
    description,
    category: s.category ?? "Miscellaneous",
    subcategory: s.subcategory ?? undefined,
    priority: s.priority,
    studioCode: s.studioCode ?? undefined,
    departmentCode: dept ?? undefined,
    departmentCodes: departmentsInvolved,
    assigneeId: owner?.id,
    affectedClient: who,
    clientMomenceId: memberId,
    bookingId: sessionId,
    severity: d.injury === "Needs medical attention" || d.usable === "Safety risk" ? "sev-1" : undefined,
    businessImpact: [d.impact !== "Don't know" && d.impact, d.sentiment && d.sentiment !== "Don't know" && `Client mood: ${d.sentiment}`].filter(Boolean).join(" · ") || undefined,
    recommendedResolution: actionSteps.map((x, i) => `${i + 1}. ${x}`).join("\n"),
    tags: [...tags].slice(0, 20),
    // Set once the reporter taps a priority (or the report itself is urgent): routing rules keep it.
    ...(s.prioritySuggested ? {} : { manualPriority: true }),
    ...(manual
      ? { manualRouting: true }
      : s.routing?.ruleId
        ? { routingRule: s.routing.ruleId, routingAlso: s.routing.alsoRuleIds ?? [] }
        : {}),
    extras,
  };
  return { draft, extras };
}
