import { RULE_EVENT, type NotifyEvent } from "./notify-events";
import { notificationCopy } from "./notification-copy";
import {
  BRAND,
  FONT,
  bar,
  button,
  callout,
  emailDocument,
  esc,
  greeting,
  grid,
  label,
  pill,
  priorityPill,
  quoteCard,
  section,
  slaPill,
  statusPill,
  stepList,
  ticketSummary,
} from "../server/email-layout";

export type RecipientRole = "owner" | "reporter" | "manager" | "watcher" | "previous_owner";

export interface EmailTicketContext {
  id: string;
  ticketId?: string | null;
  title: string;
  description?: string | null;
  priority?: string | null;
  status?: string | null;
  slaStatus?: string | null;
  category?: string | null;
  subcategory?: string | null;
  studioCode?: string | null;
  studioName?: string | null;
  studioCity?: string | null;
  departmentCode?: string | null;
  departmentName?: string | null;
  assigneeName?: string | null;
  ownerNames?: string[];
  reporterName?: string | null;
  affectedClient?: string | null;
  slaResponseTarget?: string | null;
  slaResolutionTarget?: string | null;
  resolutionSummary?: string | null;
  escalationLevel?: number | null;
  /** Managers and admins brought in above the owner. */
  overseerIds?: string[];
  overseerNames?: string[];
  escalationReason?: string | null;
  /** The next step staff last recorded, while it still applies. */
  nextStep?: { next: string; who?: string | null; followUpAt?: string | null } | null;
  /** The owner's reason and new date for the deadline that passed. */
  latePlan?: { blocking: string; date: string } | null;
}

export interface EmailTemplateOverride {
  subjectPrefix?: string;
  customHeading?: string;
  customIntro?: string;
  ctaLabel?: string;
  footerNote?: string;
}

export type EmailTemplateOverridesMap = Partial<Record<NotifyEvent | "daily_digest" | "weekly_digest", EmailTemplateOverride>>;

export interface RenderNotificationInput {
  event: NotifyEvent;
  ticket: EmailTicketContext;
  recipient?: { name?: string | null; email?: string | null; role?: RecipientRole };
  actorName?: string | null;
  previousStatus?: string | null;
  previousOwnerName?: string | null;
  addedDepartmentNames?: string[];
  comment?: { author?: string | null; content: string; isInternal?: boolean } | null;
  extension?: {
    hours: number;
    reason: string;
    requesterName?: string | null;
    approverName?: string | null;
    decision?: "approved" | "rejected" | null;
    decisionNote?: string | null;
  } | null;
  appUrl?: string;
  override?: EmailTemplateOverride;
  testBadge?: boolean;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  inAppTitle: string;
  inAppBody: string;
}

export interface EmailTemplateCatalogEntry {
  code: string;
  event: NotifyEvent;
  ruleName: string;
  name: string;
  description: string;
  recipientSummary: string;
  accentColor: "indigo" | "amber" | "rose" | "emerald" | "sky" | "violet";
}

export const NOTIFICATION_EMAIL_CATALOG: EmailTemplateCatalogEntry[] = [
  {
    code: "EML_TICKET_CREATED",
    event: "ticket_created",
    ruleName: RULE_EVENT.ticket_created,
    name: "Ticket Created",
    description: "Sent when a ticket is logged. The owner receives the first steps and deadline; the department head and reporter are kept informed.",
    recipientSummary: "Owner · Dept Head · Reporter",
    accentColor: "indigo",
  },
  {
    code: "EML_TICKET_ASSIGNED",
    event: "ticket_assigned",
    ruleName: RULE_EVENT.ticket_assigned,
    name: "Ticket Assigned or Reassigned",
    description: "Sent when a ticket changes hands. The new owner receives the next steps; the previous owner is asked for a handover note.",
    recipientSummary: "New Owner · Previous Owner · Reporter",
    accentColor: "amber",
  },
  {
    code: "EML_OWNER_ADDED",
    event: "owner_added",
    ruleName: RULE_EVENT.owner_added,
    name: "Co-Owner Added",
    description: "Sent when someone joins as a co-owner, asking the owners to agree who handles what.",
    recipientSummary: "Added Co-Owner(s) · Primary Owner",
    accentColor: "sky",
  },
  {
    code: "EML_DEPARTMENT_ADDED",
    event: "department_added",
    ruleName: RULE_EVENT.department_added,
    name: "Department Added",
    description: "Asks the head of an added department to review the ticket and name who will help.",
    recipientSummary: "Added Dept Head(s) · Primary Owner",
    accentColor: "violet",
  },
  {
    code: "EML_IN_PROGRESS",
    event: "status_in_progress",
    ruleName: RULE_EVENT.status_in_progress,
    name: "Work Started (In Progress)",
    description: "Tells the reporter that work is under way and when it is due.",
    recipientSummary: "Reporter · Owner",
    accentColor: "sky",
  },
  {
    code: "EML_AWAITING_RESPONSE",
    event: "status_awaiting_response",
    ruleName: RULE_EVENT.status_awaiting_response,
    name: "Awaiting Response",
    description: "Sent when a ticket is waiting on a reply, with the recorded next step and follow-up date.",
    recipientSummary: "Reporter · Owner",
    accentColor: "amber",
  },
  {
    code: "EML_COMMENT_ADDED",
    event: "comment_added",
    ruleName: RULE_EVENT.comment_added,
    name: "New Comment / Note",
    description: "Delivers a new comment or internal note to the people on the ticket.",
    recipientSummary: "Owner · Reporter · Watchers",
    accentColor: "violet",
  },
  {
    code: "EML_SLA_AT_RISK",
    event: "sla_at_risk",
    ruleName: RULE_EVENT.sla_at_risk,
    name: "Deadline Coming Up",
    description: "Reminds the owner half-way to the deadline, and again the day before.",
    recipientSummary: "Owner",
    accentColor: "amber",
  },
  {
    code: "EML_SLA_BREACHED",
    event: "sla_breached",
    ruleName: RULE_EVENT.sla_breached,
    name: "Past Deadline",
    description: "Sent the moment a ticket passes its deadline: the owner says what is holding it up and gives a new date.",
    recipientSummary: "Owner",
    accentColor: "rose",
  },
  {
    code: "EML_UPDATE_DUE",
    event: "update_due",
    ruleName: RULE_EVENT.update_due,
    name: "Update Due",
    description: "Reminds the owner when their next update is due: daily for P1, every 2 working days for P2, every 3 for P3.",
    recipientSummary: "Owner",
    accentColor: "amber",
  },
  {
    code: "EML_UPDATE_MISSED",
    event: "update_missed",
    ruleName: RULE_EVENT.update_missed,
    name: "Update Missed",
    description: "Sent when the reminder went unanswered for one more turn, so the manager knows too.",
    recipientSummary: "Owner · Reporting Manager · Overseers",
    accentColor: "rose",
  },
  {
    code: "EML_SAFETY_OVERDUE",
    event: "safety_overdue",
    ruleName: RULE_EVENT.safety_overdue,
    name: "Not Made Safe In Time",
    description: "A critical ticket has not been marked safe within 8 hours. Sent day or night.",
    recipientSummary: "Owner · Reporting Manager · Dept Head · Overseers",
    accentColor: "rose",
  },
  {
    code: "EML_LATE_REVIEW",
    event: "late_review",
    ruleName: RULE_EVENT.late_review,
    name: "Weekly Late Ticket Review",
    description: "Every week for a ticket that has been through every level and is still open.",
    recipientSummary: "Owner · Overseers",
    accentColor: "rose",
  },
  {
    code: "EML_SLA_EXTENSION_REQUEST",
    event: "sla_extension_requested",
    ruleName: RULE_EVENT.sla_extension_requested,
    name: "More Time Requested",
    description: "Sent to the owner's reporting manager when more time is requested on a breached ticket. The time is only added once the manager approves.",
    recipientSummary: "Reporting Manager",
    accentColor: "amber",
  },
  {
    code: "EML_SLA_EXTENSION_DECIDED",
    event: "sla_extension_decided",
    ruleName: RULE_EVENT.sla_extension_decided,
    name: "More Time Decision",
    description: "Tells the requesting owner whether their reporting manager approved or declined the extra time.",
    recipientSummary: "Requesting Owner",
    accentColor: "emerald",
  },
  {
    code: "EML_ESCALATED",
    event: "escalated",
    ruleName: RULE_EVENT.escalated,
    name: "Ticket Escalated",
    description: "Tells the owner who is now overseeing their late ticket, and tells the overseer what they can do. The owner stays responsible.",
    recipientSummary: "Owner · Overseers · Reporter",
    accentColor: "rose",
  },
  {
    code: "EML_RESOLVED",
    event: "status_resolved",
    ruleName: RULE_EVENT.status_resolved,
    name: "Ticket Resolved",
    description: "Shares the recorded resolution and asks the reporter to check the fix.",
    recipientSummary: "Reporter · Owner",
    accentColor: "emerald",
  },
  {
    code: "EML_CLOSED",
    event: "status_closed",
    ruleName: RULE_EVENT.status_closed,
    name: "Ticket Closed",
    description: "Confirms closure and shares the recorded resolution. No action needed.",
    recipientSummary: "Reporter · Owner",
    accentColor: "emerald",
  },
  {
    code: "EML_REOPENED",
    event: "status_reopened",
    ruleName: RULE_EVENT.status_reopened,
    name: "Ticket Reopened",
    description: "Tells the owner a finished ticket is open again and asks for the cause, next step and date.",
    recipientSummary: "Owner · Dept Head · Reporter",
    accentColor: "rose",
  },
];

export function formatIst(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return (
    d.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }) + " IST"
  );
}

function cleanOrigin(appUrl?: string): string {
  return (appUrl?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

/** yyyy-mm-dd as "Fri, 8 Jan 2027". */
const formatDay = (day: string) => {
  const d = new Date(`${day}T12:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", year: "numeric" });
};

export function renderNotificationEmail(input: RenderNotificationInput): RenderedEmail {
  const { event, ticket: t, recipient, comment, override, testBadge } = input;
  const ref = t.ticketId || t.id;
  const finished = t.status === "resolved" || t.status === "closed";
  const studioDisplay = t.studioName ? `${t.studioName}${t.studioCity ? `, ${t.studioCity}` : ""}` : t.studioCode || null;
  const deptDisplay = t.departmentName || t.departmentCode || null;
  const categoryDisplay = t.category ? `${t.category}${t.subcategory ? ` › ${t.subcategory}` : ""}` : null;
  const ownersDisplay = t.ownerNames?.length ? t.ownerNames.join(", ") : t.assigneeName || "Unassigned";
  const dueDisplay = formatIst(t.slaResolutionTarget);

  const spec = notificationCopy(input, {
    ref,
    due: dueDisplay,
    responseDue: formatIst(t.slaResponseTarget),
    owners: ownersDisplay,
    department: deptDisplay,
    formatDay,
  });
  const heading = override?.customHeading?.trim() || spec.heading;
  const lede = override?.customIntro?.trim() || spec.lede;
  const cta = override?.ctaLabel?.trim() || spec.cta;
  const prefix = override?.subjectPrefix?.trim();
  const subject = [testBadge ? "[TEST]" : null, prefix || null, spec.subject].filter(Boolean).join(" ");
  const url = `${cleanOrigin(input.appUrl)}/tickets/${encodeURIComponent(ref)}`;

  const late = event === "sla_breached" || (t.slaStatus === "breached" && !finished);
  const facts: Array<[string, string | null | undefined, string?]> = [
    ["Reference", ref],
    ["Deadline", finished ? null : dueDisplay, late ? BRAND.red : undefined],
    [ownersDisplay.includes(", ") ? "Owners" : "Owner", ownersDisplay],
    ["Overseen by", finished ? null : t.overseerNames?.join(", ")],
    ["Studio", studioDisplay],
    ["Department", deptDisplay],
    ["Category", categoryDisplay],
    ["Reported by", t.reporterName],
    ["Member concerned", t.affectedClient],
  ];
  const badges = [
    priorityPill(t.priority ?? "P2"),
    statusPill(t.status ?? "open"),
    finished ? "" : slaPill(event === "sla_breached" ? "breached" : event === "sla_at_risk" ? "at_risk" : t.slaStatus),
  ]
    .filter(Boolean)
    .join("&nbsp; ");

  const stepsTitle = recipient?.role === "reporter" || recipient?.role === "watcher" ? "What you can do" : "What you need to do";
  const paragraph = (text: string, style = "") =>
    `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.65;color:${BRAND.body};${style}">${text}</p>`;

  const body = [
    testBadge
      ? section(callout({ title: "Test message", body: `Sent from the IRIS email templates screen for the rule “${RULE_EVENT[event]}”. No action is needed.`, tone: "info" }))
      : "",
    section(
      `${label(spec.context, spec.accent)}
       <h1 class="e-h1" style="margin:0 0 16px;font-family:${FONT};font-size:23px;line-height:1.3;font-weight:700;color:${BRAND.ink};letter-spacing:-.01em;">${esc(heading)}</h1>
       ${paragraph(esc(greeting(recipient?.name)), "margin-bottom:8px;")}
       ${paragraph(esc(lede))}`,
    ),
    event === "comment_added"
      ? section(
          quoteCard({
            author: comment?.author || input.actorName || "IRIS staff",
            badgeText: comment?.isInternal ? "Internal note" : "Comment",
            content: comment?.content
              ? comment.content.slice(0, 650) + (comment.content.length > 650 ? "…" : "")
              : "Open the ticket to read the full comment.",
          }),
        )
      : "",
    ...(spec.notes ?? []).map((n) => section(callout(n), "0 34px 14px")),
    spec.steps.length ? section(`${label(stepsTitle, BRAND.ink)}${stepList(spec.steps)}`, "8px 34px 16px") : "",
    spec.next ? section(`${label("What happens next", BRAND.ink)}${paragraph(esc(spec.next), "font-size:14px;")}`, "4px 34px 20px") : "",
    section(button(url, cta), "4px 34px 28px"),
    section(ticketSummary(t.title, badges, facts), "0 34px 30px"),
  ]
    .filter(Boolean)
    .join("");

  const footerExtra = override?.footerNote?.trim() ? ` ${esc(override.footerNote.trim())}` : "";
  const html = emailDocument({
    title: subject,
    preheader: lede.length > 140 ? `${lede.slice(0, 139)}…` : lede,
    context: spec.context,
    ticketRef: ref,
    accent: spec.accent,
    body,
    footer: `You are receiving this because ${esc(spec.why)}.${footerExtra}`,
  });

  const text = [
    testBadge ? "[TEST MESSAGE: no action needed]\n" : null,
    greeting(recipient?.name),
    `\n${heading}\n${lede}`,
    comment?.content && event === "comment_added" ? `\n${comment.author || "Comment"}: "${comment.content}"` : null,
    ...(spec.notes ?? []).map((n) => `\n${n.title}:\n${n.body}`),
    spec.steps.length ? `\n${stepsTitle}:\n${spec.steps.map((x, i) => `${i + 1}. ${x}`).join("\n")}` : null,
    spec.next ? `\nWhat happens next:\n${spec.next}` : null,
    `\n${cta}: ${url}`,
    `\nTicket: ${t.title}\nPriority: ${t.priority ?? "P2"} | Status: ${(t.status ?? "open").replace(/_/g, " ")}`,
    ...facts.map(([name, value]) => (value ? `${name}: ${value}` : null)),
    `\nYou are receiving this because ${spec.why}.`,
  ]
    .filter((x): x is string => x !== null)
    .join("\n");

  return { subject, html, text, inAppTitle: spec.inApp, inAppBody: `${ref}: ${t.title}\n${spec.inAppDetail}` };
}

export interface DigestRenderPayload {
  recipientName: string;
  period: "daily" | "weekly";
  date: string;
  studio: string;
  summary: {
    /** Open now, whenever they were raised. */
    openTickets?: number;
    totalTickets: number;
    newTickets: number;
    resolvedTickets: number;
    escalatedTickets: number;
    /** Null when nothing was resolved in the period. */
    slaCompliance: number | null;
    avgResolutionTime: string;
    criticalOpen: number;
  };
  topIssues: Array<{ category: string; count: number; trend: string }>;
  myTickets: Array<{ id: string; title: string; priority: string; status: string; dueIn: string }>;
  insights: Array<{ type: string; text: string; confidence: number }>;
  recommendations: string[];
}

/**
 * Email-client-safe (table-based, fully HTML-escaped) renderer for Daily & Weekly Intelligence Digests.
 */
export function renderDigestEmail(
  data: DigestRenderPayload,
  opts: { appUrl?: string; override?: EmailTemplateOverride; testBadge?: boolean } = {},
): { subject: string; html: string; text: string } {
  const isWeekly = data.period === "weekly";
  const accent = isWeekly ? BRAND.violet : BRAND.indigo;
  const baseSubject = isWeekly
    ? `IRIS Weekly Operations Digest: ${data.date} · ${data.studio}`
    : `IRIS Daily Operations Digest: ${data.date} · ${data.studio}`;
  const prefixed = opts.override?.subjectPrefix?.trim()
    ? `${opts.override.subjectPrefix.trim()} ${baseSubject}`
    : baseSubject;
  const subject = opts.testBadge ? `[TEST] ${prefixed}` : prefixed;
  const dashboardUrl = cleanOrigin(opts.appUrl);

  const onTime = data.summary.slaCompliance === null ? "None yet" : `${data.summary.slaCompliance}%`;

  const kpiTile = (name: string, val: string | number, color: string) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${BRAND.soft};border:1px solid ${BRAND.line};border-radius:10px;">
      <tr><td align="center" style="padding:12px 8px;">
        <div style="font-family:${FONT};font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${BRAND.faint};">${esc(name)}</div>
        <div style="font-family:${FONT};font-size:21px;font-weight:800;line-height:1.25;color:${color};margin-top:4px;">${esc(val)}</div>
      </td></tr>
    </table>`;

  const kpiGrid = grid(
    [
      kpiTile("Open now", data.summary.openTickets ?? data.summary.totalTickets, BRAND.ink),
      kpiTile(isWeekly ? "New, 7 days" : "New, 24 hours", data.summary.newTickets, BRAND.indigo),
      kpiTile("Resolved", data.summary.resolvedTickets, BRAND.green),
      kpiTile("Critical open", data.summary.criticalOpen, data.summary.criticalOpen > 0 ? BRAND.red : BRAND.muted),
      kpiTile("Escalated", data.summary.escalatedTickets, data.summary.escalatedTickets > 0 ? "#d97706" : BRAND.muted),
      kpiTile("On time", onTime, data.summary.slaCompliance === null ? BRAND.muted : data.summary.slaCompliance >= 90 ? BRAND.green : "#d97706"),
    ],
    3,
    10,
  );

  const maxIssueCount = Math.max(1, ...data.topIssues.map((i) => i.count));
  const topIssuesHtml = data.topIssues.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid ${BRAND.line};border-radius:10px;overflow:hidden;">
        ${data.topIssues
          .map(
            (issue, idx) => `
          <tr style="${idx > 0 ? `border-top:1px solid ${BRAND.line};` : ""}">
            <td style="padding:11px 14px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                <tr>
                  <td style="font-family:${FONT};font-size:13px;font-weight:600;color:${BRAND.ink};">${esc(issue.category)}</td>
                  <td align="right" style="font-family:${FONT};font-size:12px;font-weight:700;color:${BRAND.muted};">${esc(issue.count)} tickets &nbsp;${pill(issue.trend, issue.trend.startsWith("+") ? BRAND.red : BRAND.green, issue.trend.startsWith("+") ? BRAND.redSoft : BRAND.greenSoft)}</td>
                </tr>
                <tr><td colspan="2" style="padding-top:6px;">${bar(issue.count / maxIssueCount, accent)}</td></tr>
              </table>
            </td>
          </tr>`,
          )
          .join("")}
      </table>`
    : "";

  const queueHtml = data.myTickets.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid ${BRAND.line};border-radius:10px;overflow:hidden;">
        ${data.myTickets
          .map(
            (t, idx) => `
          <tr style="${idx > 0 ? `border-top:1px solid ${BRAND.line};` : ""}background:#ffffff;">
            <td style="padding:11px 14px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
                <td width="96" valign="middle">${priorityPill(t.priority)}</td>
                <td valign="middle" style="padding:0 10px;">
                  <a href="${esc(`${dashboardUrl}/tickets/${encodeURIComponent(t.id)}`)}" style="font-family:${FONT};font-size:13px;font-weight:600;color:${BRAND.ink};text-decoration:none;">${esc(t.title)}</a>
                  <div style="font-family:${FONT};font-size:11px;color:${BRAND.faint};margin-top:2px;">${esc(t.id)} · ${esc(t.status)}</div>
                </td>
                <td align="right" valign="middle" style="font-family:${FONT};font-size:11.5px;font-weight:700;color:${t.dueIn.includes("overdue") ? BRAND.red : BRAND.muted};white-space:nowrap;">${esc(t.dueIn)}</td>
              </tr></table>
            </td>
          </tr>`,
          )
          .join("")}
      </table>`
    : "";

  const insightsHtml = data.insights.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${BRAND.violetSoft};border:1px solid #ddd6fe;border-radius:12px;">
        <tr><td style="padding:16px 18px;">
          ${label("Points to note", BRAND.violet)}
          ${data.insights
            .map(
              (ins) => `
            <div style="background:#ffffff;border:1px solid #e9d5ff;border-radius:8px;padding:10px 12px;margin-top:8px;">
              <div style="font-family:${FONT};font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:${BRAND.violet};">${esc(ins.type)}</div>
              <div style="font-family:${FONT};font-size:13px;line-height:1.5;color:${BRAND.body};margin-top:3px;">${esc(ins.text)}</div>
            </div>`,
            )
            .join("")}
          ${
            data.recommendations.length
              ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid #ddd6fe;">
                  <div style="font-family:${FONT};font-size:11px;font-weight:700;color:${BRAND.ink};margin-bottom:4px;">Suggested priorities</div>
                  <ul style="margin:0;padding-left:18px;font-family:${FONT};font-size:12.5px;line-height:1.6;color:${BRAND.body};">
                    ${data.recommendations.map((rec) => `<li>${esc(rec)}</li>`).join("")}
                  </ul>
                </div>`
              : ""
          }
        </td></tr>
      </table>`
    : "";

  const heading =
    opts.override?.customHeading?.trim() ||
    (isWeekly ? "Weekly operations summary" : "Daily operations summary");
  const intro =
    opts.override?.customIntro?.trim() ||
    `This is the position at ${data.studio} over the last ${isWeekly ? "7 days" : "24 hours"}, as of ${data.date}.${data.summary.avgResolutionTime === "-" ? "" : ` Tickets resolved in this period took ${data.summary.avgResolutionTime} on average.`}`;

  const body = [
    opts.testBadge
      ? section(
          callout({
            title: "Test message",
            body: "Sent on request from the IRIS email templates screen.",
            tone: "info",
          }),
          "0 34px 18px",
        )
      : "",
    section(
      `${label(`${isWeekly ? "Weekly Digest" : "Daily Digest"} · ${data.studio}`, accent)}
       <h1 class="e-h1" style="margin:0 0 10px;font-family:${FONT};font-size:24px;line-height:1.25;font-weight:800;color:${BRAND.ink};">${esc(heading)}</h1>
       <p style="margin:0;font-family:${FONT};font-size:14.5px;line-height:1.6;color:${BRAND.body};">${esc(greeting(data.recipientName))}<br><br>${esc(intro)}</p>`,
      "0 34px 20px",
    ),
    section(`${label("Key figures")}${kpiGrid}`, "0 34px 18px"),
    topIssuesHtml ? section(`${label("Most reported issues")}${topIssuesHtml}`, "0 34px 20px") : "",
    queueHtml ? section(`${label(`Your open tickets, soonest deadline first`)}${queueHtml}`, "0 34px 20px") : "",
    insightsHtml ? section(insightsHtml, "0 34px 22px") : "",
    section(button(dashboardUrl, opts.override?.ctaLabel?.trim() || "Open IRIS", BRAND.obsidian), "0 34px 30px"),
  ]
    .filter(Boolean)
    .join("");

  const html = emailDocument({
    title: subject,
    preheader: `${data.summary.newTickets} new, ${data.summary.resolvedTickets} resolved, ${data.summary.criticalOpen} critical open at ${data.studio}`,
    context: isWeekly ? "Weekly Digest" : "Daily Digest",
    ticketRef: data.studio,
    accent,
    body,
    footer: `IRIS ${isWeekly ? "weekly" : "daily"} operations summary for <strong>${esc(data.studio)}</strong>, based on tickets recorded in IRIS.`,
  });

  const text = [
    `${greeting(data.recipientName)}`,
    "",
    `${heading} - ${data.studio} (${data.date})`,
    intro,
    "",
    `Open: ${data.summary.openTickets ?? data.summary.totalTickets} | New: ${data.summary.newTickets} | Resolved: ${data.summary.resolvedTickets} | Critical Open: ${data.summary.criticalOpen} | Escalated: ${data.summary.escalatedTickets} | On time: ${onTime}`,
    data.topIssues.length
      ? `\nMost reported issues:\n${data.topIssues.map((i) => `- ${i.category}: ${i.count} (${i.trend})`).join("\n")}`
      : "",
    data.myTickets.length
      ? `\nYour open tickets:\n${data.myTickets.map((t) => `- [${t.priority}] ${t.id}: ${t.title} (${t.dueIn})`).join("\n")}`
      : "",
    data.recommendations.length
      ? `\nSuggested priorities:\n${data.recommendations.map((r, idx) => `${idx + 1}. ${r}`).join("\n")}`
      : "",
    "",
    `Open IRIS: ${dashboardUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return { subject, html, text };
}
