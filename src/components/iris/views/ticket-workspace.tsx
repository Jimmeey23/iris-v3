"use client";

import * as React from "react";
import { useAppStore } from "@/lib/iris/store";
import { ticketsApi } from "@/lib/iris/live-data";
import { toast } from "sonner";
import { ALL_TICKETS, type Ticket, getAssignee, getReporter, getStudio, getDepartment, isOwner as isTicketOwner } from "@/lib/iris/sample-tickets";
import { EMPLOYEES, EMPLOYEE_MAP, DEPARTMENTS, STATUS_CONFIG, type TicketStatus } from "@/lib/iris/types";
import { isOverseer, overseersOf, ownersOf } from "@/lib/iris/accountability";
import { followUpLabel } from "@/lib/iris/follow-up";
import { nextStepFor } from "@/lib/iris/next-step";
import { ownerOptions } from "@/lib/iris/owner-options";
import { isAboutTrainer } from "@/lib/iris/trainer-routing";
import { areaOf } from "@/lib/iris/ticket-subject";
import { isInfoOnlyTicket } from "@/lib/iris/resolution-questions";
import { formatRelativeTime, formatDateTime } from "@/lib/iris/utils";
import { cn } from "@/lib/utils";
import { PriorityBadge } from "../badges";
import { MultiSelect } from "../multi-select";
import { RecurrenceBadge } from "../smart-badges";
import { MomenceContextPanel } from "../momence-member-panel";
import { AIResolutionSuggestions } from "../ai-resolution-suggestions";
import { AdminTicketControls } from "../admin-ticket-controls";
import { EscalationLadder } from "../escalation-ladder";
import { RecurrencePanel } from "../recurrence-panel";
import { FormattedText } from "../formatted-text";
import { TicketClock } from "../ticket-clock";
import { TicketAiCard } from "../ticket-ai-card";
import { StepList, TicketDetailsCard } from "../ticket-details-card";
import { LinkTicketDialog } from "../link-ticket-dialog";
import { LinkedTicketsCard } from "../linked-tickets-card";
import { ExtendDialog, ResolveDialog } from "../ticket-dialogs";
import { TicketTimeline } from "../ticket-timeline";
import { TicketUpdateBox } from "../ticket-update-box";
import { ExtensionRequestDialog } from "@/components/iris/sla-breach-banner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, BellRing, CalendarClock, CheckCircle2, Clock, ListChecks, Paperclip, PauseCircle, PlayCircle, ShieldCheck } from "lucide-react";

const TAB =
  "h-full flex-none rounded-none border-0 border-b-2 border-transparent px-0 text-[13.5px] max-sm:text-[13px] text-muted-foreground hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:border-primary dark:data-[state=active]:bg-transparent";

export function TicketWorkspace({ ticket }: { ticket: Ticket }) {
  const { selectTicket, closeTicket, currentUser } = useAppStore();
  const [activeTab, setActiveTab] = React.useState("issue");
  const updateRef = React.useRef<HTMLTextAreaElement>(null);
  // Opened with "Update" on the Today screen: start typing straight away.
  React.useEffect(() => {
    if (!useAppStore.getState().focusUpdate) return;
    useAppStore.setState({ focusUpdate: false });
    updateRef.current?.focus();
  }, []);
  const [status, setStatus] = React.useState<TicketStatus>(ticket.status);
  const [slaPaused, setSlaPaused] = React.useState(ticket.slaStatus === "paused");
  const [busy, setBusy] = React.useState(false);
  const isAdmin = currentUser.tier === "admin";
  // Admins can act on any ticket, including imported ones.
  const readOnly = Boolean(ticket.legacy) && !isAdmin;
  const assignmentLocked = !isAdmin && (readOnly || Boolean(ticket.assignmentLocked));
  const [ownerIds, setOwnerIds] = React.useState<string[]>(() => ownersOf(ticket));
  const [primaryOwner, setPrimaryOwner] = React.useState<string | null>(ticket.assigneeId ?? null);
  const [deptCodes, setDeptCodes] = React.useState<string[]>(ticket.departmentCodes?.length ? ticket.departmentCodes : ticket.departmentCode ? [ticket.departmentCode] : []);
  const [primaryDept, setPrimaryDept] = React.useState<string | null>(ticket.departmentCode ?? null);

  // The ticket object is refreshed in place (other panels, admin controls, background
  // reloads, sweeps). Keep the local copies in step so a ticket resolved elsewhere
  // doesn't keep showing its old status here.
  const ownersKey = `${ownersOf(ticket).join(",")}|${overseersOf(ticket).length}`;
  const deptsKey = (ticket.departmentCodes ?? []).join(",");
  React.useEffect(() => setStatus(ticket.status), [ticket.status]);
  React.useEffect(() => setSlaPaused(ticket.slaStatus === "paused"), [ticket.slaStatus]);
  React.useEffect(() => {
    setOwnerIds(ownersOf(ticket));
    setPrimaryOwner(ticket.assigneeId ?? null);
  }, [ownersKey, ticket.assigneeId]);
  React.useEffect(() => {
    setDeptCodes(ticket.departmentCodes?.length ? ticket.departmentCodes : ticket.departmentCode ? [ticket.departmentCode] : []);
    setPrimaryDept(ticket.departmentCode ?? null);
  }, [deptsKey, ticket.departmentCode]);

  /** Persist a change; on failure show why and keep the UI as it was. */
  const save = async (changes: Record<string, unknown>, success: string) => {
    if (readOnly) {
      toast.error("Imported legacy tickets are closed and read-only.");
      return false;
    }
    setBusy(true);
    try {
      await ticketsApi.update(ticket.id, changes);
      toast.success(success);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveOwners = async (next: string[]) => {
    const prev = ownerIds;
    setOwnerIds(next);
    if (!(await save({ assigneeIds: next }, "Owners updated"))) setOwnerIds(prev);
    else setPrimaryOwner(next.includes(primaryOwner ?? "") ? primaryOwner : next[0] ?? null);
  };
  const makePrimaryOwner = async (id: string) => {
    if (id === primaryOwner) return;
    if (await save({ assigneeId: id }, "Primary owner updated")) setPrimaryOwner(id);
  };
  const saveDepts = async (next: string[]) => {
    const prev = deptCodes;
    setDeptCodes(next);
    if (!(await save({ departmentCodes: next }, "Departments updated"))) setDeptCodes(prev);
    else setPrimaryDept(next.includes(primaryDept ?? "") ? primaryDept : next[0] ?? null);
  };
  const makePrimaryDept = async (code: string) => {
    if (code === primaryDept) return;
    if (await save({ departmentCode: code }, "Primary department updated")) setPrimaryDept(code);
  };

  const startWork = async () => {
    if (await save({ status: "in_progress" }, "Work started")) setStatus("in_progress");
  };
  const toggleSlaPause = async () => {
    const next = !slaPaused;
    if (await save({ slaStatus: next ? "paused" : "on_track" }, next ? "SLA paused" : "SLA resumed")) setSlaPaused(next);
  };
  /** Text to start the close-out with; null while the dialog is closed. */
  const [resolveNote, setResolveNote] = React.useState<string | null>(null);
  const [showExtensionDialog, setShowExtensionDialog] = React.useState(false);
  const [showRequestDialog, setShowRequestDialog] = React.useState(false);
  const infoOnly = isInfoOnlyTicket(ticket);
  const [showLinkDialog, setShowLinkDialog] = React.useState(false);
  const [tagDraft, setTagDraft] = React.useState<string | null>(null);
  const [editingSummary, setEditingSummary] = React.useState<string | null>(null);
  const openRelated = (ticketNumber: string) => {
    const t = ALL_TICKETS.find((x) => x.ticketId === ticketNumber);
    if (t) selectTicket(t.id);
    else toast.error(`${ticketNumber} isn't in your ticket list.`);
  };
  const linkTicket = async (ticketNumber: string) => {
    if (await save({ relatedTicketIds: [...(ticket.relatedTickets ?? []), ticketNumber] }, `Linked ${ticketNumber}`)) setShowLinkDialog(false);
  };
  const unlinkTicket = (ticketNumber: string) =>
    save({ relatedTicketIds: (ticket.relatedTickets ?? []).filter((x) => x !== ticketNumber) }, `Unlinked ${ticketNumber}`);
  const addTag = async () => {
    const tag = (tagDraft ?? "").trim();
    if (!tag) return setTagDraft(null);
    if ((ticket.tags ?? []).includes(tag)) return setTagDraft(null);
    if (await save({ tags: [...(ticket.tags ?? []), tag] }, `Tag "${tag}" added`)) setTagDraft(null);
  };
  const assignee = getAssignee(ticket);
  const reporter = getReporter(ticket);
  const studio = getStudio(ticket);

  // Resolution permission - the owner, the owner's reporting manager, or an admin.
  const overseeing = isOverseer(ticket, currentUser.id);
  const overseerNames = overseersOf(ticket).map((o) => EMPLOYEE_MAP[o.id]?.name).filter(Boolean).join(", ");
  const isOwner = ownerIds.includes(currentUser.id) || (isTicketOwner(ticket, currentUser.id) && !overseeing);
  const isOwnersManager =
    currentUser.tier === "manager" && !!assignee?.reportingManager && assignee.reportingManager === currentUser.name;
  const canResolve = isOwner || overseeing || isOwnersManager || currentUser.tier === "admin";

  const handleResolve = async (summary: string) => {
    if (busy) return;
    if (!(await save({ status: "resolved", resolutionSummary: summary }, "Ticket resolved"))) return;
    setStatus("resolved");
    setResolveNote(null);
    await ticketsApi.comment(ticket.id, `[resolution] Ticket resolved. Summary: ${summary}`).catch(() => {});
  };

  const handleExtension = async (hours: number, reason: string) => {
    if (!(await save({ extendSlaHours: hours }, `Added ${hours}h`))) return;
    setShowExtensionDialog(false);
    // Kept out of the next step: more time doesn't change who the ticket is waiting on.
    await ticketsApi.comment(ticket.id, `[sla extension] Added ${hours} hours. Reason: ${reason || "Not specified"}`, true, true).catch(() => {});
  };
  const department = getDepartment(ticket);
  const ownerNames = [primaryOwner, ...ownerIds.filter((x) => x !== primaryOwner)]
    .map((x) => (x ? EMPLOYEE_MAP[x]?.name ?? (x === ticket.assigneeId ? assignee?.name : null) : null))
    .filter(Boolean)
    .join(", ");
  const { people, limited } = ownerOptions(ticket);
  // People already on it stay listed, so an old owner can be seen and taken off.
  const pickable = [...people, ...ownerIds.filter((x) => !people.some((e) => e.id === x)).map((x) => EMPLOYEE_MAP[x]).filter(Boolean)];
  const done = status === "resolved" || status === "closed";
  const step = nextStepFor({ ...ticket, status }, assignee?.name ?? null);
  const mustAccept = !infoOnly && !readOnly && !done && Boolean(ticket.requiresAcknowledgment) && !ticket.acknowledgedAt;
  const accept = () => void save({ acknowledge: true, status: ticket.status === "open" ? "in_progress" : ticket.status }, "Ticket accepted");
  const askMoreTime = () => (isAdmin ? setShowExtensionDialog(true) : setShowRequestDialog(true));
  const files = (ticket.attachments ?? []).filter((a) => a.startsWith("/api/attachments/"));
  const notes = ticket.comments.length;
  const look = STATUS_CONFIG[status];

  return (
    <div className="h-full flex flex-col">
      {/* Always in view: which ticket this is and how to leave it. */}
      <header className="border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="px-4 sm:px-6 py-4 max-w-[1320px] mx-auto flex items-start gap-3">
          <Button variant="ghost" size="sm" className="h-8 px-2 text-[12px] shrink-0" onClick={closeTicket}>
            <ArrowLeft className="w-4 h-4" />
            <span className="max-sm:sr-only">Back</span>
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-[18px] sm:text-[22px] font-semibold leading-tight tracking-[-0.015em] text-balance [overflow-wrap:anywhere]">{ticket.title}</h1>
            <div className="mt-1.5 flex items-center gap-x-2.5 gap-y-1 flex-wrap text-[12.5px] text-muted-foreground">
              <span className="font-medium text-foreground tabular-nums">{ticket.ticketId}</span>
              {!infoOnly && <PriorityBadge priority={ticket.priority} />}
              <RecurrenceBadge ticket={ticket} className="text-[11.5px] font-medium" />
              <span>Reported {formatRelativeTime(ticket.createdAt)}{reporter ? ` by ${reporter.name}` : ""}</span>
            </div>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overflow-x-hidden iris-scrollbar">
        <div className="px-4 sm:px-6 py-5 max-w-[1320px] mx-auto space-y-5 min-w-0">
          {/* Where it stands, what happens next, and who, when, where. */}
          <section aria-label="Where this ticket stands" className="iris-sheet overflow-hidden">
            <div className="px-5 sm:px-6 py-5 lg:flex lg:items-end lg:justify-between lg:gap-8">
              <div className="min-w-0 max-w-[72ch]">
              <div className="flex items-center gap-2.5 flex-wrap mb-2.5">
                <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold", infoOnly ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-300" : cn(look.bg, look.text))}>
                  <span className={cn("w-1.5 h-1.5 rounded-full", infoOnly ? "bg-indigo-500" : look.dot)} aria-hidden />
                  {infoOnly ? "For information only" : look.label}
                </span>
                {slaPaused && !done && !infoOnly && <span className="text-[12px] text-muted-foreground">Clock paused</span>}
                {step.followUpAt && !done && (
                  <span className={cn("inline-flex items-center gap-1 text-[12px]", step.followUp === "late" ? "text-rose-600 dark:text-rose-400 font-semibold" : step.followUp === "today" ? "text-amber-600 dark:text-amber-400 font-semibold" : "text-muted-foreground")}>
                    <CalendarClock className="w-3.5 h-3.5" />
                    {step.followUp === "late" ? "Was due" : "Check back"} {followUpLabel(step.followUpAt)}
                  </span>
                )}
              </div>
              {done ? (
                <>
                  {!infoOnly && <p className="text-[20px] font-semibold leading-snug tracking-[-0.01em]">{step.waiting}</p>}
                  {ticket.resolutionSummary ? (
                    <div className="mt-2">
                      {editingSummary !== null ? (
                        <div className="space-y-2">
                          <Textarea aria-label="Resolution summary" value={editingSummary} onChange={(e) => setEditingSummary(e.target.value)} className="text-[12.5px] min-h-[80px]" autoFocus />
                          <div className="flex gap-1.5">
                            <Button size="sm" className="h-8 text-[12px]" disabled={busy || !editingSummary.trim()} onClick={async () => { if (await save({ resolutionSummary: editingSummary.trim() }, "Resolution summary updated")) setEditingSummary(null); }}>Save</Button>
                            <Button size="sm" variant="outline" className="h-8 text-[12px]" onClick={() => setEditingSummary(null)}>Cancel</Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <FormattedText text={ticket.resolutionSummary} className="text-[13px] text-foreground/90" />
                          {isAdmin && (
                            <div className="mt-2 flex gap-3 text-[11.5px] text-muted-foreground">
                              <button type="button" className="hover:text-foreground" onClick={() => setEditingSummary(ticket.resolutionSummary ?? "")}>Edit summary</button>
                              <button type="button" className="hover:text-rose-600" onClick={() => { if (window.confirm("Delete the resolution summary?")) void save({ resolutionSummary: "" }, "Resolution summary deleted"); }}>Delete summary</button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <p className="mt-1 text-[13px] text-muted-foreground">{infoOnly ? step.next : "No summary was recorded."}</p>
                  )}
                </>
              ) : (
                <>
                  {!infoOnly && <p className="text-[20px] font-semibold leading-snug tracking-[-0.01em] [overflow-wrap:anywhere]">{step.waiting}</p>}
                  <p className="mt-1 text-[14px] leading-relaxed text-foreground/85 [overflow-wrap:anywhere]">
                    {!infoOnly && <span className="text-muted-foreground">Next: </span>}
                    {step.next}
                  </p>
                </>
              )}

              {readOnly && <p className="mt-3 text-[12.5px] text-muted-foreground">Imported from the previous system. Read-only, but you can still add notes.</p>}
              </div>

              {!infoOnly && !readOnly && !done && (
                <div data-tour="ticket-actions" className="mt-4 lg:mt-0 lg:max-w-[480px] lg:justify-end shrink-0 flex items-center gap-2 flex-wrap">
                  {mustAccept ? (
                    <Button size="sm" className="h-9" disabled={busy} onClick={accept}><CheckCircle2 className="w-4 h-4" />Accept ticket</Button>
                  ) : status === "open" || status === "awaiting_response" ? (
                    <Button size="sm" className="h-9" disabled={busy} onClick={startWork}><PlayCircle className="w-4 h-4" />{status === "open" ? "Start work" : "Resume work"}</Button>
                  ) : null}
                  {canResolve && (
                    <Button size="sm" variant={mustAccept || status === "open" || status === "awaiting_response" ? "outline" : "default"} className="h-9" disabled={busy} onClick={() => setResolveNote("")}>
                      <CheckCircle2 className="w-4 h-4" />Mark resolved
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={askMoreTime}><Clock className="w-4 h-4" />{isAdmin ? "Add more time" : "Ask for more time"}</Button>
                  {isAdmin && (
                    <Button size="sm" variant="ghost" className="h-9" disabled={busy} onClick={toggleSlaPause}>
                      {slaPaused ? <PlayCircle className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}{slaPaused ? "Resume clock" : "Pause clock"}
                    </Button>
                  )}
                  {!canResolve && <span className="text-[12px] text-muted-foreground lg:text-right">Only the owner, their manager or an admin can resolve this.</span>}
                </div>
              )}
            </div>
            {!infoOnly && !ticket.legacy && (
              <TicketClock
                ticket={ticket}
                paused={slaPaused}
                done={done}
                busy={busy}
                canAcknowledge={!ticket.firstResponseAt && !mustAccept && !readOnly && !done}
                onAcknowledge={() => void save({ acknowledge: true }, "First reply recorded")}
                onMadeSafe={readOnly || done ? undefined : (note) => save({ madeSafe: note }, "Marked safe")}
              />
            )}
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4 border-t border-border bg-muted/30 px-5 sm:px-6 py-4">
              <Fact label={ownerIds.length > 1 ? "Owners" : "Owner"}>{ownerNames || "Nobody yet"}{overseerNames && !done && <span className="block text-[12px] font-normal text-muted-foreground">Overseen by {overseerNames}</span>}</Fact>
              <Fact label="Where">{[studio?.name, areaOf(ticket)].filter(Boolean).join(", ") || "Not given"}</Fact>
              <Fact label={ticket.affectedClient ? "Member" : "Type"}>{ticket.affectedClient ?? ticket.subcategory ?? ticket.category ?? "Uncategorised"}</Fact>
              {infoOnly || ticket.legacy ? (
                <Fact label={infoOnly ? "Shared" : "Finished"}>{formatDateTime(infoOnly ? ticket.createdAt : ticket.resolvedAt ?? ticket.updatedAt)}</Fact>
              ) : (
                <Fact label="Team">{department?.name ?? "Not set"}</Fact>
              )}
            </dl>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] gap-5 items-start">
            <div className="space-y-5 min-w-0">
              <TicketUpdateBox
                ticket={ticket}
                notesOnly={done || infoOnly || Boolean(ticket.legacy)}
                canResolve={canResolve}
                isOwner={isOwner}
                onResolve={setResolveNote}
                onMoreTime={askMoreTime}
                inputRef={updateRef}
              />
              {/* Bike / microphone recurrence check: outcome buttons, or the schedule on the original */}
              {!infoOnly && <RecurrencePanel key={`${ticket.id}:${ticket.status}`} ticketId={ticket.id} readOnly={readOnly} />}

              <Tabs value={activeTab} onValueChange={setActiveTab} className="iris-sheet overflow-hidden gap-0">
                <TabsList className="h-12 w-full justify-start sm:justify-start gap-6 max-sm:gap-4 rounded-none border-b border-border bg-transparent p-0 px-5 sm:px-6">
                  <TabsTrigger value="issue" className={TAB}>What happened</TabsTrigger>
                  <TabsTrigger value="history" className={TAB}>Updates{notes ? ` (${notes})` : ""}</TabsTrigger>
                  {!infoOnly && <TabsTrigger value="fix" className={TAB}>How to fix it</TabsTrigger>}
                </TabsList>

                <TabsContent value="issue" className="iris-sheet-parts">
                  <TicketAiCard
                    ticketId={ticket.id}
                    info={ticket.collectedInfo}
                    currentCategory={`${ticket.category}${ticket.subcategory ? ` › ${ticket.subcategory}` : ""}`}
                    readOnly={readOnly}
                  />
                  {files.length > 0 && <div className="px-5 sm:px-6 py-4"><TicketFiles files={files} /></div>}
                  <TicketDetailsCard
                    ticket={ticket}
                    reporter={reporter ? [reporter.name, reporter.role].filter(Boolean).join(", ") : null}
                    where={[studio?.name, areaOf(ticket)].filter(Boolean).join(", ") || null}
                    readOnly={readOnly}
                  />
                  {(ticket.clientMomenceId || ticket.bookingId) && <MomenceContextPanel clientMomenceId={ticket.clientMomenceId} bookingId={ticket.bookingId} />}
                  {infoOnly && ticket.investigationNotes && <Panel title="IRIS notes"><FormattedText text={ticket.investigationNotes} className="text-[13px]" /></Panel>}
                </TabsContent>

                <TabsContent value="history">
                  <TicketTimeline ticket={ticket} isAdmin={isAdmin} />
                </TabsContent>

                {!infoOnly && (
                  <TabsContent value="fix" className="iris-sheet-parts">
                    {ticket.recommendedResolution && (
                      <Panel title="Recommended steps" icon={ListChecks}>
                        <StepList text={ticket.recommendedResolution} />
                      </Panel>
                    )}
                    <AIResolutionSuggestions ticket={ticket} />
                    {ticket.investigationNotes && <Panel title="What IRIS checked"><FormattedText text={ticket.investigationNotes} className="text-[13px]" /></Panel>}
                  </TabsContent>
                )}
              </Tabs>
            </div>

            {/* Reference and controls: every card shrinks to the column and long text wraps. */}
            <aside aria-label="Ticket details" className="iris-sheet min-w-0 max-w-full [overflow-wrap:anywhere]">
              <div className="iris-sheet-parts [&>*]:min-w-0 [&>*]:max-w-full">
              <div className="iris-card p-5 space-y-3.5">
                <h2 className="text-[14px] font-semibold">People and status</h2>
                {!infoOnly && (
                  <Control label="Status">
                    <Select
                      value={status}
                      disabled={readOnly || busy}
                      onValueChange={(v: TicketStatus) => {
                        if (v === status) return;
                        if (v === "resolved" || v === "closed") {
                          if (canResolve) setResolveNote("");
                          return;
                        }
                        void save({ status: v }, "Status updated").then((ok) => ok && setStatus(v));
                      }}
                    >
                      <SelectTrigger aria-label="Status" className="h-8 text-[12px] w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="open">Open</SelectItem>
                        <SelectItem value="in_progress">In Progress</SelectItem>
                        <SelectItem value="awaiting_response">Awaiting Response</SelectItem>
                        {(canResolve || status === "resolved") && <SelectItem value="resolved">Resolved</SelectItem>}
                        {(canResolve || status === "closed") && <SelectItem value="closed">Closed</SelectItem>}
                        <SelectItem value="escalated">Escalated</SelectItem>
                      </SelectContent>
                    </Select>
                  </Control>
                )}
                <Control label={ownerIds.length > 1 ? "Owners (click a name to make them the lead)" : "Owner"}>
                  <MultiSelect
                    size="md"
                    value={ownerIds}
                    onChange={saveOwners}
                    primary={ownerIds.length > 1 ? primaryOwner : null}
                    onPrimaryChange={ownerIds.length > 1 ? makePrimaryOwner : undefined}
                    disabled={assignmentLocked || busy}
                    placeholder="Unassigned"
                    options={pickable.map((e) => ({ value: e.id, label: e.name, hint: e.role }))}
                  />
                  {limited && !assignmentLocked && <p className="text-[12px] text-muted-foreground mt-1.5">{limited}</p>}
                  {ticket.assignmentLocked && !isAdmin && <p className="text-[11px] text-muted-foreground mt-1">Imported ticket: owners are locked.</p>}
                </Control>
                <Control label="Departments">
                  <MultiSelect
                    size="md"
                    value={deptCodes}
                    onChange={saveDepts}
                    primary={deptCodes.length > 1 ? primaryDept : null}
                    onPrimaryChange={deptCodes.length > 1 ? makePrimaryDept : undefined}
                    disabled={readOnly || busy}
                    placeholder="None"
                    options={DEPARTMENTS.map((d) => ({ value: d.code, label: d.name, hint: d.code }))}
                  />
                </Control>
              </div>

              {!infoOnly && <EscalationLadder
                ticketId={ticket.id}
                level={ticket.escalationLevel}
                priority={ticket.priority}
                canTakeOver={primaryOwner !== currentUser.id && (overseeing || currentUser.tier !== "executive")}
                refreshKey={`${ticket.status}|${ticket.assigneeId ?? ""}|${ticket.updatedAt ?? ""}`}
                canManage={currentUser.tier === "admin" || currentUser.tier === "manager"}
                readOnly={readOnly}
                ticketClosed={done}
              />}

              <LinkedTicketsCard
                ticketId={ticket.id}
                relatedKey={(ticket.relatedTickets ?? []).join(",")}
                readOnly={readOnly}
                onOpen={(t) => (ALL_TICKETS.some((x) => x.id === t.id) ? selectTicket(t.id) : openRelated(t.ticketId))}
                onLink={() => setShowLinkDialog(true)}
                onUnlink={(n) => void unlinkTicket(n)}
              />

              <Panel title="More details">
                <div className="space-y-2">
                  <Row label="Category">{ticket.category || "Uncategorised"}</Row>
                  {ticket.subcategory && <Row label="Sub-category">{ticket.subcategory}</Row>}
                  {ticket.severity && <Row label="Severity">{ticket.severity}</Row>}
                  {studio && <Row label="City">{studio.city}</Row>}
                  {department && <Row label="Lead department">{department.name}</Row>}
                  {ticket.affectedClient && <Row label="Member">{ticket.affectedClient}</Row>}
                  {ticket.clientMomenceId && <Row label="Momence ID">{ticket.clientMomenceId}</Row>}
                  {ticket.membershipId && <Row label="Membership ID">{ticket.membershipId}</Row>}
                  {ticket.bookingId && <Row label="Booking ID">{ticket.bookingId}</Row>}
                  <Row label="Created">{formatDateTime(ticket.createdAt)}</Row>
                  <Row label="Last updated">{formatRelativeTime(ticket.updatedAt || ticket.createdAt)}</Row>
                  {ticket.acknowledgedAt && <Row label="Accepted">{formatDateTime(ticket.acknowledgedAt)}</Row>}
                  <Row label="Came from">{ticket.source === "ai_assistant" ? "AI Assistant" : ticket.source.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}</Row>
                  {ticket.routedByRule && <Row label="Routing rule">{ticket.routedByRule}</Row>}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {(ticket.tags ?? []).map((tag) => <span key={tag} className="px-2 py-0.5 text-[11.5px] rounded-md bg-muted text-muted-foreground">#{tag}</span>)}
                  {!readOnly && (tagDraft === null ? (
                    <button type="button" className="px-2 py-0.5 text-[11.5px] rounded-md border border-dashed border-border text-muted-foreground hover:text-foreground" onClick={() => setTagDraft("")}>Add tag</button>
                  ) : (
                    <input
                      autoFocus
                      aria-label="New tag"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                        if (e.key === "Escape") setTagDraft(null);
                      }}
                      onBlur={() => void addTag()}
                      placeholder="Tag, then Enter"
                      className="h-7 w-32 px-2 text-[12px] rounded-md border border-border bg-card focus:outline-none focus:border-primary"
                    />
                  ))}
                </div>
              </Panel>

              {isAdmin && (
                <Panel title="Admin tools" icon={ShieldCheck}>
                  <AdminTicketControls ticket={ticket} infoOnly={infoOnly} onStatus={setStatus} onDeleted={closeTicket} />
                  {!done && !infoOnly && <NudgeCard key={ownerIds.join(",")} ticket={ticket} ownerIds={ownerIds} />}
                </Panel>
              )}
              </div>
            </aside>
          </div>
        </div>
      </div>

      {resolveNote !== null && <ResolveDialog ticket={ticket} initialNote={resolveNote} busy={busy} onClose={() => setResolveNote(null)} onResolve={(s) => void handleResolve(s)} />}
      {showExtensionDialog && <ExtendDialog busy={busy} onClose={() => setShowExtensionDialog(false)} onExtend={(h, r) => void handleExtension(h, r)} />}
      <ExtensionRequestDialog
        breach={showRequestDialog ? { id: ticket.id, ticketId: ticket.ticketId, title: ticket.title } : null}
        onClose={() => setShowRequestDialog(false)}
        onSent={() => setShowRequestDialog(false)}
      />
      {showLinkDialog && <LinkTicketDialog current={ticket} onPick={(n) => void linkTicket(n)} onClose={() => setShowLinkDialog(false)} />}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[13.5px] font-medium leading-snug [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Control({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[12px] text-muted-foreground mb-1.5">{label}</div>
      {children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="min-w-0 text-right font-medium">{children}</span>
    </div>
  );
}

/** One look for every titled card on the page. */
function Panel({ title, icon: Icon, children }: { title: string; icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="iris-card p-5 sm:px-6 [aside_&]:px-5">
      <h2 className="flex items-center gap-2 mb-3 text-[14px] font-semibold">
        {Icon && <Icon className="w-4 h-4 text-primary" />}
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Photos as pictures, everything else as a named link. */
function TicketFiles({ files }: { files: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((href) => {
        const name = decodeURIComponent(href.split("/").pop() ?? "file");
        return (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" title={name} className="rounded-lg border border-border bg-card overflow-hidden hover:border-primary max-w-full">
            {/\.(jpe?g|png|gif|webp)$/i.test(name) ? (
              <img src={href} alt={name} loading="lazy" className="h-28 w-auto max-w-full object-cover" />
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] max-w-full"><Paperclip className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{name}</span></span>
            )}
          </a>
        );
      })}
    </div>
  );
}

/** Admin-only: send an instant in-app nudge asking owners to close the ticket on priority. */
function NudgeCard({ ticket, ownerIds }: { ticket: Ticket; ownerIds: string[] }) {
  const [targets, setTargets] = React.useState<string[]>(ownerIds);
  const [message, setMessage] = React.useState("");
  const [sending, setSending] = React.useState(false);

  const send = async () => {
    if (!targets.length) {
      toast.error("Pick at least one person to nudge");
      return;
    }
    setSending(true);
    try {
      const res = await ticketsApi.nudge(ticket.id, { employeeIds: targets, message: message.trim() || undefined });
      if (res.sent.length) toast.success(`Nudge sent to ${res.sent.join(", ")}`);
      if (res.skipped.length) toast.warning(`No IRIS login for ${res.skipped.join(", ")}, in-app nudge not delivered`);
      if (res.whatsapp?.length) toast.success(`WhatsApp sent to ${res.whatsapp.join(", ")}`);
      if (res.whatsappSkipped?.length)
        toast.warning(`WhatsApp not sent: ${res.whatsappSkipped.map((w) => `${w.name} (${w.reason})`).join(", ")}`);
      setMessage("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send nudge");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-5 pt-4 border-t border-border">
      <h3 className="text-[13px] font-semibold">Nudge the owners</h3>
      <p className="mt-0.5 mb-2.5 text-[12px] text-muted-foreground">Sends an instant staff alert asking them to close this first.</p>
      <div className="space-y-2">
        <MultiSelect
          size="md"
          value={targets}
          onChange={setTargets}
          placeholder="Choose who to nudge"
          options={(isAboutTrainer(ticket) ? EMPLOYEES.filter((e) => ownerIds.includes(e.id)) : EMPLOYEES).map((e) => ({ value: e.id, label: e.name, hint: e.role }))}
        />
        <Textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Optional message, e.g. client is waiting, please close today"
          className="text-[12.5px] min-h-[60px] resize-none"
        />
        <Button size="sm" variant="outline" className="w-full h-9 text-[12.5px]" onClick={send} disabled={sending || !targets.length}>
          <BellRing className="w-4 h-4" />
          {sending ? "Sending…" : "Send nudge"}
        </Button>
      </div>
    </div>
  );
}

