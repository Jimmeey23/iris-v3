/**
 * What every ticket notification says, by event and by who is reading it.
 *
 * House style: state the position, say what is needed and by when, then what happens next.
 * Only facts IRIS holds; never guess why something happened. Button names in the steps match
 * the ticket page exactly. Internal staff only. Pure, so previews and sent mail are identical.
 */
import { SAFE_WITHIN_HOURS, updateRule } from "./accountability";
import { ESCALATION_STEP_DAYS } from "./ops-policy";
import type { NotifyEvent } from "./notify-events";
import type { RecipientRole, RenderNotificationInput } from "./email-renderer";
import { BRAND, firstName } from "../server/email-layout";

export type CopyNote = { title: string; body: string; tone: "danger" | "warning" | "success" | "info" | "neutral" };

export type NotificationCopy = {
  subject: string;
  context: string;
  accent: string;
  heading: string;
  lede: string;
  /** Highlighted facts: the reason, the note, the recorded outcome. */
  notes?: CopyNote[];
  /** What the reader has to do, in order. Empty when nothing is needed from them. */
  steps: string[];
  /** What IRIS or the team does next. */
  next?: string;
  cta: string;
  why: string;
  inApp: string;
  /** One sentence after the ticket title in the in-app alert. */
  inAppDetail: string;
};

const AMBER = "#b45309";
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);
const days = (n: number) => (n === 1 ? "one working day" : `${n} working days`);
const hoursText = (n: number) => `${n} hour${n === 1 ? "" : "s"}`;

export function notificationCopy(
  input: RenderNotificationInput,
  f: { ref: string; due: string | null; responseDue: string | null; owners: string; department: string | null; formatDay: (day: string) => string },
): NotificationCopy {
  const { event, ticket: t, actorName, previousOwnerName, addedDepartmentNames, comment } = input;
  const { ref, due, owners } = f;
  const role: RecipientRole = input.recipient?.role ?? "owner";
  const isOwner = role === "owner";
  const isManager = role === "manager";
  const title = `“${t.title}”`;
  const by = actorName ? ` by ${actorName}` : "";
  const several = (t.ownerNames?.length ?? 0) > 1;
  const unowned = owners === "Unassigned";
  const overseers = t.overseerNames?.join(" and ") ?? "";
  const dueBy = due ? ` by ${due}` : "";
  const critical = t.priority === "P0";
  const level = t.escalationLevel || 1;
  const rhythm = updateRule(t.priority ?? "P2");

  const ext = input.extension ?? { hours: 4, reason: "Waiting on a vendor visit to complete the fix.", requesterName: t.assigneeName };
  const requester = ext.requesterName || t.assigneeName || "The ticket owner";
  const approver = ext.approverName || "Your reporting manager";
  const approved = ext.decision === "approved";

  const description = t.description?.trim();
  const summary: CopyNote[] = description ? [{ title: "Reported issue", body: clip(description, 420), tone: "neutral" }] : [];
  const nextStep: CopyNote[] = t.nextStep
    ? [{
        title: "Next step on record",
        body: `${t.nextStep.next}${t.nextStep.who ? `\nWaiting on: ${t.nextStep.who}` : ""}${t.nextStep.followUpAt ? `\nFollow up: ${f.formatDay(t.nextStep.followUpAt)}` : ""}`,
        tone: "info",
      }]
    : [];
  const plan: CopyNote[] = t.latePlan
    ? [{ title: isOwner ? "Explanation on record" : "Owner's explanation", body: `${t.latePlan.blocking}\nNew completion date: ${f.formatDay(t.latePlan.date)}`, tone: "info" }]
    : [];
  const outcome: CopyNote[] = t.resolutionSummary ? [{ title: "Resolution on record", body: t.resolutionSummary, tone: "success" }] : [];

  const ownerWhy = "you are an owner of this ticket";
  const roleWhy = isOwner
    ? ownerWhy
    : isManager
      ? "you manage or oversee this work"
      : role === "reporter"
        ? "you reported this ticket"
        : role === "previous_owner"
          ? "you previously owned this ticket"
          : "you follow this ticket";
  const keepInformed = `Post an update on the ticket ${rhythm} until it is resolved.`;

  const copy: Record<NotifyEvent, () => NotificationCopy> = {
    ticket_created: () => ({
      subject: isOwner ? `[${ref}] Action required: ${t.title}` : `[${ref}] New ticket: ${t.title}`,
      context: "New ticket",
      accent: critical ? BRAND.red : BRAND.indigo,
      heading: isOwner ? "A new ticket has been assigned to you" : role === "reporter" ? "Your report has been logged" : "A new ticket has been logged",
      lede: isOwner
        ? `${title} was logged${by} and you are responsible for resolving it${dueBy}.`
        : `${title} was logged${by}. ${unowned ? "It does not have an owner yet." : `${owners} ${several ? "are" : "is"} responsible for resolving it${dueBy}.`}`,
      notes: summary,
      steps: isOwner
        ? [
            ...(critical ? [`Make the area safe first, within ${SAFE_WITHIN_HOURS} hours, then select “It's safe now” on the ticket.`] : []),
            `Open the ticket, accept it if asked, and select “Start work”${f.responseDue ? `. First response is due by ${f.responseDue}` : ""}.`,
            keepInformed,
            "When the work is finished, select “Mark resolved” and record what was done.",
          ]
        : isManager && unowned
          ? ["Assign an owner so that work can begin."]
          : [],
      next: isOwner ? undefined : "IRIS will notify the people involved as the ticket progresses. Add anything the owner should know as a note on the ticket.",
      cta: isOwner ? "Open ticket" : "View ticket",
      why: roleWhy,
      inApp: isOwner ? "New ticket assigned to you" : "New ticket logged",
      inAppDetail: isOwner ? `Start work and post your first update.${due ? ` Due ${due}.` : ""}` : unowned ? "No owner assigned yet." : `Owner: ${owners}.`,
    }),

    ticket_assigned: () => {
      const previous = role === "previous_owner";
      return {
        subject: previous ? `[${ref}] Handed over: ${t.title}` : isOwner ? `[${ref}] Assigned to you: ${t.title}` : `[${ref}] New owner: ${t.title}`,
        context: "Ownership",
        accent: BRAND.indigo,
        heading: previous ? "Your ticket has been handed over" : isOwner ? "You are now responsible for this ticket" : "This ticket has a new owner",
        lede: previous
          ? `${title} has been reassigned to ${owners}${by}.`
          : isOwner
            ? `${title} has been assigned to you${by}.${previousOwnerName ? ` It was previously owned by ${previousOwnerName}.` : ""}${due ? ` It is due by ${due}.` : ""}`
            : `${title} is now owned by ${owners}${previousOwnerName ? `, taking over from ${previousOwnerName}` : ""}.`,
        notes: previous ? [] : [...summary, ...nextStep],
        steps: previous
          ? ["Add a note with anything the new owner needs: work completed, vendor contacts and commitments made."]
          : isOwner
            ? ["Read the earlier updates and any commitments already made.", `Open the ticket, accept it if asked, and post where it stands. ${keepInformed}`, "If the deadline is not achievable, select “Ask for more time” before it passes."]
            : [],
        next: previous ? "No further action is expected from you once the handover is complete." : isOwner ? undefined : "Please direct any questions to the new owner through the ticket.",
        cta: previous ? "Add handover note" : isOwner ? "Open ticket" : "View ticket",
        why: roleWhy,
        inApp: previous ? "Ticket handed over" : isOwner ? "Ticket assigned to you" : "Ticket has a new owner",
        inAppDetail: previous ? `Now with ${owners}. Add a handover note.` : isOwner ? `Review the history and post an update.${due ? ` Due ${due}.` : ""}` : `Now owned by ${owners}.`,
      };
    },

    owner_added: () => ({
      subject: isOwner ? `[${ref}] Added as co-owner: ${t.title}` : `[${ref}] Co-owner added: ${t.title}`,
      context: "Ownership",
      accent: BRAND.indigo,
      heading: isOwner ? "You have been added as a co-owner" : "A co-owner has joined this ticket",
      lede: isOwner
        ? `You now share responsibility for ${title}${actorName ? `, at the request of ${actorName}` : ""}.`
        : `${title} has a new co-owner${by ? `, added${by}` : ""}. Owners: ${owners}.`,
      notes: isOwner ? [...summary, ...nextStep] : nextStep,
      steps: isOwner
        ? [`Agree with ${t.assigneeName ?? "the lead owner"} who will handle which part.`, "Record your part of the work as updates on the ticket."]
        : ["Agree who will handle which part, and record it on the ticket."],
      cta: "Open ticket",
      why: isOwner ? "you were added as a co-owner" : "you are the lead owner of this ticket",
      inApp: isOwner ? "Added as co-owner" : "Co-owner added",
      inAppDetail: "Agree who will handle which part.",
    }),

    department_added: () => {
      const dept = addedDepartmentNames?.length ? addedDepartmentNames.join(" and ") : f.department || "Another department";
      return {
        subject: `[${ref}] Department added: ${t.title}`,
        context: "Cross-department",
        accent: BRAND.indigo,
        heading: isManager ? "Your department's support is needed" : `${dept} has joined this ticket`,
        lede: `${dept} ${(addedDepartmentNames?.length ?? 0) > 1 ? "have" : "has"} been added to ${title}${by}. ${unowned ? "It does not have an owner yet." : `${owners} ${several ? "remain the owners" : "remains the owner"}.`}`,
        notes: [...summary, ...nextStep],
        steps: isManager
          ? ["Review what is needed from your department.", "Name the person who will help, by adding them as a co-owner or in a note."]
          : ["Post a note setting out what you need from the department, and by when."],
        cta: "Open ticket",
        why: isManager ? "you lead a department added to this ticket" : ownerWhy,
        inApp: isManager ? "Your department was added" : "Department added to your ticket",
        inAppDetail: isManager ? "Review and name who will help." : `${dept} can now assist.`,
      };
    },

    status_in_progress: () => ({
      subject: `[${ref}] Work started: ${t.title}`,
      context: "In progress",
      accent: BRAND.blue,
      heading: "Work is under way",
      lede: `${actorName ? `${actorName} has started work on ${title}` : `Work on ${title} has started`}.${due ? ` It is due by ${due}.` : ""}`,
      notes: nextStep,
      steps: isOwner ? [keepInformed] : [],
      next: isOwner ? undefined : "No action is needed from you. IRIS will notify you when it is resolved.",
      cta: "View progress",
      why: roleWhy,
      inApp: "Work started",
      inAppDetail: due ? `Due ${due}.` : "No action needed.",
    }),

    status_awaiting_response: () => ({
      subject: `[${ref}] Awaiting a response: ${t.title}`,
      context: "Awaiting response",
      accent: AMBER,
      heading: "This ticket is waiting on a response",
      lede: `${title} was marked as awaiting a response${by}.`,
      notes: nextStep,
      steps: isOwner
        ? ["Follow up with the person or vendor concerned.", "Record their reply on the ticket, then select “Resume work”."]
        : ["Check the latest update on the ticket. If the information is needed from you, add it as a note."],
      cta: "Open ticket",
      why: roleWhy,
      inApp: "Awaiting a response",
      inAppDetail: isOwner ? "Follow up and record the reply." : "Check whether anything is needed from you.",
    }),

    status_resolved: () => ({
      subject: `[${ref}] Resolved: ${t.title}`,
      context: "Resolved",
      accent: BRAND.green,
      heading: role === "reporter" ? "The issue you reported has been resolved" : "This ticket has been resolved",
      lede: `${title} was marked as resolved${by}.`,
      notes: outcome.length ? outcome : [{ title: "Resolution on record", body: "No resolution summary was recorded.", tone: "neutral" }],
      steps: role === "reporter" ? ["Check that the issue is fixed.", "If it is not, add a note describing what remains and ask the owner to reopen the ticket."] : [],
      next: role === "reporter" ? "If everything is in order, no further action is needed." : "No action is needed unless the issue returns.",
      cta: "Review resolution",
      why: roleWhy,
      inApp: "Ticket resolved",
      inAppDetail: role === "reporter" ? "Please check that the issue is fixed." : "No action needed.",
    }),

    status_closed: () => ({
      subject: `[${ref}] Closed: ${t.title}`,
      context: "Closed",
      accent: BRAND.green,
      heading: "This ticket is now closed",
      lede: `${title} was closed${by}. The full history remains available in IRIS.`,
      notes: outcome,
      steps: [],
      next: "No action is needed. If the issue returns, the ticket can be reopened so its history stays in one place.",
      cta: "View record",
      why: roleWhy,
      inApp: "Ticket closed",
      inAppDetail: "No action needed.",
    }),

    status_reopened: () => ({
      subject: isOwner ? `[${ref}] Action required, reopened: ${t.title}` : `[${ref}] Reopened: ${t.title}`,
      context: "Reopened",
      accent: BRAND.red,
      heading: isOwner ? "Your ticket has been reopened" : "This ticket has been reopened",
      lede: `${title} was ${input.previousStatus ? input.previousStatus.replace(/_/g, " ") : "finished"} and has been reopened${by}.${due ? ` It is now due by ${due}.` : ""}`,
      notes: outcome.map((n) => ({ ...n, title: "Previous resolution", tone: "neutral" as const })),
      steps: isOwner
        ? ["Read the latest notes to see what remains outstanding.", "Establish why the earlier fix did not hold, and record it.", "Post the next step and a completion date."]
        : isManager
          ? ["Confirm the owner has what they need to complete a lasting fix."]
          : [],
      next: role === "reporter" ? `${unowned ? "The team" : owners} will follow up. Add any new details as a note on the ticket.` : undefined,
      cta: isOwner ? "Open ticket" : "View ticket",
      why: roleWhy,
      inApp: isOwner ? "Your ticket was reopened" : "Ticket reopened",
      inAppDetail: isOwner ? "Review the notes and post the next step." : `Owner: ${owners}.`,
    }),

    comment_added: () => {
      const author = comment?.author || actorName || "A colleague";
      const kind = comment?.isInternal ? "internal note" : "comment";
      return {
        subject: `[${ref}] New ${kind}: ${t.title}`,
        context: comment?.isInternal ? "Internal note" : "New comment",
        accent: BRAND.indigo,
        heading: `${firstName(author) ?? author} added ${comment?.isInternal ? "an internal note" : "a comment"}`,
        lede: `There is a new ${kind} on ${title}.`,
        steps: [],
        next: "To reply, add a note on the ticket so that everyone involved can see it.",
        cta: "Read and reply",
        why: roleWhy,
        inApp: `${firstName(author) ?? author} added ${comment?.isInternal ? "a note" : "a comment"}`,
        inAppDetail: comment?.content ? clip(comment.content.replace(/\s+/g, " ").trim(), 140) : "Open the ticket to read it.",
      };
    },

    escalated: () => ({
      subject: `[${ref}] Escalated to level ${level}: ${t.title}`,
      context: `Escalation level ${level}`,
      accent: BRAND.red,
      heading: isOwner ? "Your ticket has been escalated" : isManager ? "You are overseeing an escalated ticket" : "This ticket has been escalated",
      lede: isOwner
        ? `${title} has been escalated to level ${level}. You remain responsible for completing it${overseers ? `, with ${overseers} now overseeing` : ""}.`
        : `${title} has been escalated to level ${level}. ${unowned ? "It does not have an owner." : `${owners} ${several ? "remain" : "remains"} responsible for completing it.`}`,
      notes: [
        { title: "Reason for escalation", body: t.escalationReason || (due ? `Deadline: ${due}.` : "No reason was recorded."), tone: "danger" },
        ...plan,
        ...nextStep,
      ],
      steps: isOwner
        ? ["Post what is holding the work up and the date it will be completed.", "Tell your overseer which decision, budget or support you need from them.", "If the date has to move, select “Ask for more time”."]
        : isManager
          ? ["Contact the owner and agree a firm completion date.", "Remove the obstacle: a decision, budget approval or additional help.", "Select “Take over as owner” only if the owner cannot complete the work. You will be asked for a reason."]
          : [],
      next: role === "reporter" ? "No action is needed from you. IRIS will notify you when it is resolved." : undefined,
      cta: isOwner ? "Post an update" : isManager ? "Review ticket" : "View ticket",
      why: roleWhy,
      inApp: isOwner ? "Your ticket was escalated" : isManager ? "You are overseeing a ticket" : "Ticket escalated",
      inAppDetail: isOwner ? `Level ${level}. You remain the owner. Post the cause and a completion date.` : isManager ? `Level ${level}. Agree a completion date with ${owners}.` : `Level ${level}. Owner: ${owners}.`,
    }),

    sla_at_risk: () => ({
      subject: `[${ref}] Deadline approaching: ${t.title}`,
      context: "Deadline reminder",
      accent: AMBER,
      heading: "Your deadline is approaching",
      lede: `${title} is due${dueBy || " soon"}.`,
      notes: nextStep,
      steps: ["If the work is complete, select “Mark resolved” and record what was done.", "If it is on track, post a short update.", "If the deadline is not achievable, select “Ask for more time” now. Your reporting manager will review the request."],
      next: critical ? undefined : `If the ticket is still open ${days(ESCALATION_STEP_DAYS[0])} after its deadline, it is due to be escalated for support. You would remain the owner.`,
      cta: "Open ticket",
      why: ownerWhy,
      inApp: "Deadline approaching",
      inAppDetail: `${due ? `Due ${due}. ` : ""}Resolve it, or ask for more time.`,
    }),

    sla_breached: () => ({
      subject: `[${ref}] Action required, past deadline: ${t.title}`,
      context: "Past deadline",
      accent: BRAND.red,
      heading: "Your ticket is past its deadline",
      lede: `${title} was due${dueBy} and is still open. Please confirm the cause of the delay and a new completion date.`,
      notes: plan,
      steps: ["Open the ticket and post what is holding the work up.", "Give the date it will be completed.", "If you need the deadline moved, select “Ask for more time”. It changes only once approved."],
      next: critical
        ? "Critical tickets continue to escalate until they are resolved."
        : "A clear reason and a new date will hold the next escalation once. Without them, the ticket is due to be escalated for support, and you would remain the owner.",
      cta: "Give a new date",
      why: ownerWhy,
      inApp: "Past deadline: response needed",
      inAppDetail: "Post the cause of the delay and a new completion date.",
    }),

    update_due: () => ({
      subject: `[${ref}] Update due: ${t.title}`,
      context: "Update due",
      accent: AMBER,
      heading: "An update is due on your ticket",
      lede: `Please confirm where ${title} stands. ${t.priority ?? "P2"} tickets need an update ${rhythm}.`,
      notes: nextStep,
      steps: ["Choose the option that fits: “Working on it”, “Waiting on someone”, “Need more time” or “Done”.", "Add one line on progress and the next step, then save."],
      next: "If no update is posted by the next one due, your reporting manager will be notified.",
      cta: "Post an update",
      why: ownerWhy,
      inApp: "Update due",
      inAppDetail: "Post one line on progress and the next step.",
    }),

    update_missed: () => ({
      subject: `[${ref}] ${isOwner ? "Action required, update overdue" : "No update from the owner"}: ${t.title}`,
      context: "Update overdue",
      accent: BRAND.red,
      heading: isOwner ? "Your update is overdue" : "A ticket has gone without an update",
      lede: isOwner
        ? `We have not received an update on ${title} since our last reminder. Your reporting manager has been notified.`
        : `${owners} ${several ? "have" : "has"} not posted an update on ${title} since being reminded.`,
      notes: nextStep,
      steps: isOwner
        ? ["Post where the work stands today.", "State the next step and when it will happen."]
        : ["Check in with the owner and find out whether anything is blocking the work.", "Ask them to post the position and next step on the ticket."],
      cta: isOwner ? "Post an update" : "Review ticket",
      why: roleWhy,
      inApp: isOwner ? "Your update is overdue" : "No update from the owner",
      inAppDetail: isOwner ? "Post the position and next step today." : `Check in with ${owners}.`,
    }),

    safety_overdue: () => ({
      subject: `[${ref}] CRITICAL, not yet confirmed safe: ${t.title}`,
      context: "Critical safety",
      accent: BRAND.red,
      heading: "This critical ticket has not been confirmed safe",
      lede: `${title} should have been made safe within ${SAFE_WITHIN_HOURS} hours. IRIS has no confirmation that this has been done.`,
      notes: [{ title: "Safety comes before the repair", body: "Close off the area, take the equipment out of use or move the class. The permanent fix can follow.", tone: "danger" }],
      steps: isOwner
        ? ["Make the area safe immediately.", "Select “It's safe now” on the ticket and record what was done.", "Then post the plan and date for the permanent fix."]
        : [`Contact ${unowned ? "the studio" : owners} now and confirm the area is safe.`, "Make sure “It's safe now” is recorded on the ticket.", "Arrange any help needed for the permanent fix."],
      cta: "Open critical ticket",
      why: roleWhy,
      inApp: "Critical: not confirmed safe",
      inAppDetail: isOwner ? "Make it safe now, then select “It's safe now”." : `Contact ${unowned ? "the studio" : owners} now to confirm it is safe.`,
    }),

    late_review: () => ({
      subject: `[${ref}] Weekly review, still open: ${t.title}`,
      context: "Weekly review",
      accent: BRAND.red,
      heading: "This overdue ticket needs a decision",
      lede: `${title} ${due ? `was due by ${due}` : "is past its deadline"} and remains open after every escalation level. ${unowned ? "It does not have an owner." : `${owners} ${several ? "remain" : "remains"} responsible${overseers ? `, with ${overseers} overseeing` : ""}.`}`,
      notes: [...plan, ...nextStep],
      steps: ["Speak with the others responsible this week.", "Agree one outcome: complete it, set a new date with the support required, or close it with a recorded reason.", "Post the decision on the ticket."],
      next: "This review repeats weekly until the ticket is resolved.",
      cta: "Record decision",
      why: "you own or oversee this ticket",
      inApp: "Weekly review: decision needed",
      inAppDetail: "Agree to complete it, re-date it or close it with a reason.",
    }),

    sla_extension_requested: () => ({
      subject: `[${ref}] Approval required, ${hoursText(ext.hours)} more: ${t.title}`,
      context: "Approval required",
      accent: AMBER,
      heading: `${firstName(requester) ?? requester} has requested more time`,
      lede: `${requester} is asking for ${hoursText(ext.hours)} more to complete ${title}.${due ? ` The current deadline is ${due}.` : ""}`,
      notes: [{ title: "Reason given", body: ext.reason, tone: "warning" }, ...nextStep],
      steps: ["Review the reason and the latest activity on the ticket.", "In IRIS, select “Approve” or “Decline” in the request bar at the top of the screen."],
      next: "The deadline does not change unless you approve the request. The requester will be told your decision.",
      cta: "Review request",
      why: "you are the approver for this request",
      inApp: "Approval required: more time",
      inAppDetail: `${requester} asks for ${hoursText(ext.hours)}: ${clip(ext.reason, 100)}`,
    }),

    sla_extension_decided: () => ({
      subject: `[${ref}] More time ${approved ? "approved" : "declined"}: ${t.title}`,
      context: approved ? "Request approved" : "Request declined",
      accent: approved ? BRAND.green : BRAND.red,
      heading: approved ? "Your request for more time was approved" : "Your request for more time was declined",
      lede: approved
        ? `${approver} approved ${hoursText(ext.hours)} more for ${title}.${due ? ` The new deadline is ${due}.` : ""}`
        : `${approver} declined ${hoursText(ext.hours)} more for ${title}.${due ? ` The deadline remains ${due}.` : ""}`,
      notes: ext.decisionNote ? [{ title: "Note from the approver", body: ext.decisionNote, tone: approved ? "success" : "warning" }] : [],
      steps: approved
        ? ["Plan the remaining work against the new deadline.", keepInformed]
        : ["Complete the work as soon as possible.", `If something is blocking you, speak with ${approver === "Your reporting manager" ? "your reporting manager" : approver} and record it on the ticket.`],
      cta: "Open ticket",
      why: "you requested more time on this ticket",
      inApp: approved ? "More time approved" : "More time declined",
      inAppDetail: `${approved ? "New deadline" : "Deadline remains"}: ${due ?? "see ticket"}.`,
    }),
  };

  return copy[event]();
}
