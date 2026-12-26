/** Shortcuts typed as "/" in the assistant, and the two notes it writes from ticket data without AI. Pure. */
import type { Ticket } from "./sample-tickets";
import { storedNextStep } from "./next-step";
import type { TodayGroup, TodayItem } from "./today";
import { istDate } from "./when";

export type CommandId = "plan" | "handover" | "mine" | "overdue" | "unassigned" | "classes" | "tomorrow" | "member" | "ticket" | "guide" | "new";
export type ChatCommand = {
  id: CommandId;
  label: string;
  hint: string;
  /** Sent as a message. */
  send?: string;
  /** Put in the box for the person to finish. */
  fill?: string;
  managersOnly?: boolean;
};

export const COMMANDS: ChatCommand[] = [
  { id: "plan", label: "Plan my day", hint: "Your tickets in the order to do them" },
  { id: "handover", label: "Handover note", hint: "New, closed and urgent, ready to copy. Trainer tickets are left out" },
  { id: "mine", label: "My open tickets", hint: "Everything assigned to you", send: "My open tickets" },
  { id: "overdue", label: "Overdue tickets", hint: "Past their fix-by date", send: "Overdue tickets" },
  { id: "unassigned", label: "Unassigned tickets", hint: "Nobody owns these yet", send: "Unassigned tickets", managersOnly: true },
  { id: "classes", label: "Classes today", hint: "Schedule and bookings from Momence", send: "Classes today" },
  { id: "tomorrow", label: "Classes tomorrow", hint: "Schedule and bookings from Momence", send: "Classes tomorrow" },
  { id: "member", label: "Find a member", hint: "Name, email or phone", fill: "Find member " },
  { id: "ticket", label: "Look up a ticket", hint: "By its number", fill: "P57-" },
  { id: "guide", label: "How do I…", hint: "Answers from the knowledge base", fill: "How do I " },
  { id: "new", label: "New chat", hint: "This one stays under Recent" },
];

/** Commands matching what follows the "/". Names that start with it come first. */
export function matchCommands(input: string, manages: boolean): ChatCommand[] {
  if (!input.startsWith("/") || input.includes("\n")) return [];
  const q = input.slice(1).trim().toLowerCase();
  const list = COMMANDS.filter((c) => manages || !c.managersOnly);
  if (!q) return list;
  const starts = (c: ChatCommand) => c.id.startsWith(q) || c.label.toLowerCase().startsWith(q);
  return list.filter((c) => starts(c) || c.label.toLowerCase().includes(q)).sort((a, b) => Number(starts(b)) - Number(starts(a)));
}

export function planMyDay(lists: Record<TodayGroup, TodayItem[]>): string {
  const { now, waiting, watch } = lists;
  if (!now.length) {
    const rest = [waiting.length && `${waiting.length} waiting on someone else`, watch.length && `${watch.length} on track`].filter(Boolean).join(", ");
    return `Nothing needs you right now.${rest ? ` ${rest[0].toUpperCase()}${rest.slice(1)}.` : ""}`;
  }
  const rows = now.slice(0, 6).map((i, n) => `${n + 1}. **${i.ticket.ticketId}** ${i.ticket.title}\n    ${i.reason}`);
  const more = now.length - rows.length;
  return [`**Do these first**`, ...rows, ...(more > 0 ? [`…and ${more} more on Today.`] : []), ...(waiting.length ? [`\nLeave for now: ${waiting.length} waiting on someone else.`] : [])].join("\n");
}

const HOURS_BACK = 12;
const done = (t: Ticket) => t.status === "resolved" || t.status === "closed";

/** Shift handover for one studio (or all). `aboutTrainer` tickets never go in: the note gets passed around. */
export function handoverNote(tickets: readonly Ticket[], o: { studio: string | null; studioName: string; aboutTrainer: (t: Ticket) => boolean; ownerName: (id: string) => string | null; now?: Date }): string {
  const now = o.now ?? new Date();
  const since = +now - HOURS_BACK * 3_600_000;
  const tomorrow = istDate(new Date(+now + 86_400_000));
  const list = tickets.filter((t) => !t.legacy && !t.tags?.includes("info-only") && !t.title.startsWith("[Recurrence check") && (!o.studio || t.studioCode === o.studio) && !o.aboutTrainer(t));
  const late = (t: Ticket) => t.slaStatus !== "paused" && Boolean(t.slaResolutionTarget) && +new Date(t.slaResolutionTarget!) < +now;
  const row = (t: Ticket) => `• **${t.ticketId}** ${t.title} · ${(t.assigneeId && o.ownerName(t.assigneeId)) || "no owner yet"}${!done(t) && late(t) ? " · overdue" : ""}`;
  const section = (title: string, xs: Ticket[], extra?: (t: Ticket) => string) =>
    xs.length ? [`\n**${title} (${xs.length})**`, ...xs.slice(0, 8).map((t) => row(t) + (extra?.(t) ?? "")), ...(xs.length > 8 ? [`…and ${xs.length - 8} more`] : [])] : [];

  const open = list.filter((t) => !done(t));
  const urgent = open.filter((t) => t.priority === "P0" || t.priority === "P1" || late(t)).sort((a, b) => a.priority.localeCompare(b.priority));
  const rest = open.filter((t) => !urgent.includes(t));
  const fresh = rest.filter((t) => +new Date(t.createdAt) >= since);
  const due = rest.filter((t) => { const d = storedNextStep(t.collectedInfo)?.followUpAt; return d && d <= tomorrow && !fresh.includes(t); });
  const closed = list.filter((t) => done(t) && t.resolvedAt && +new Date(t.resolvedAt) >= since);
  const when = now.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  const body = [
    ...section("Urgent or overdue", urgent),
    ...section("Follow up by tomorrow", due, (t) => ` · ${storedNextStep(t.collectedInfo)?.next ?? ""}`.replace(/ · $/, "")),
    ...section(`New in the last ${HOURS_BACK} hours`, fresh),
    ...section(`Closed in the last ${HOURS_BACK} hours`, closed),
  ];
  return [`**Handover: ${o.studioName}**, ${when}`, ...(body.length ? body : ["\nNothing urgent, new or closed to pass on."])].join("\n");
}
