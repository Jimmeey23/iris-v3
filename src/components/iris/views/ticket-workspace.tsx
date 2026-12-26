"use client";

import * as React from "react";
import { useAppStore } from "@/lib/iris/store";
import { ticketsApi } from "@/lib/iris/live-data";
import { toast } from "sonner";
import { ALL_TICKETS, type Ticket, getAssignee, getReporter, getStudio, getDepartment, isOwner as isTicketOwner } from "@/lib/iris/sample-tickets";
import { EMPLOYEES, DEPARTMENTS, STATUS_CONFIG, type TicketStatus } from "@/lib/iris/types";
import { followUpLabel } from "@/lib/iris/follow-up";
import { nextStepFor } from "@/lib/iris/next-step";
import { spanLabel } from "@/lib/iris/today";
import { areaOf } from "@/lib/iris/ticket-subject";
import { isInfoOnlyTicket } from "@/lib/iris/resolution-questions";
import { formatRelativeTime, formatDateTime } from "@/lib/iris/utils";
import { cn } from "@/lib/utils";
import { PriorityBadge, SLAProgressBar } from "../badges";
import { MultiSelect } from "../multi-select";
import { BreachRiskBadge, RecurrenceBadge } from "../smart-badges";
import { MomenceContextPanel } from "../momence-member-panel";
import { AIResolutionSuggestions } from "../ai-resolution-suggestions";
import { AdminTicketControls } from "../admin-ticket-controls";
import { EscalationLadder } from "../escalation-ladder";
import { RecurrencePanel } from "../recurrence-panel";
import { FormattedText, TicketDescription, TicketFormFields } from "../formatted-text";
import { TicketAiCard, ticketAi } from "../ticket-ai-card";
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
import { ArrowLeft, BellRing, CalendarClock, CheckCircle2, ChevronRight, Clock, Paperclip, PauseCircle, PlayCircle } from "lucide-react";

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
  const [ownerIds, setOwnerIds] = React.useState<string[]>(ticket.assigneeIds?.length ? ticket.assigneeIds : ticket.assigneeId ? [ticket.assigneeId] : []);
  const [primaryOwner, setPrimaryOwner] = React.useState<string | null>(ticket.assigneeId ?? null);
  const [deptCodes, setDeptCodes] = React.useState<string[]>(ticket.departmentCodes?.length ? ticket.departmentCodes : ticket.departmentCode ? [ticket.departmentCode] : []);
  const [primaryDept, setPrimaryDept] = React.useState<string | null>(ticket.departmentCode ?? null);

  // The ticket object is refreshed in place (other panels, admin controls, background
  // reloads, sweeps). Keep the local copies in step so a ticket resolved elsewhere
  // doesn't keep showing its old status here.
  const ownersKey = (ticket.assigneeIds ?? []).join(",");
  const deptsKey = (ticket.departmentCodes ?? []).join(",");
  React.useEffect(() => setStatus(ticket.status), [ticket.status]);
  React.useEffect(() => setSlaPaused(ticket.slaStatus === "paused"), [ticket.slaStatus]);
  React.useEffect(() => {
    setOwnerIds(ticket.assigneeIds?.length ? ticket.assigneeIds : ticket.assigneeId ? [ticket.assigneeId] : []);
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
  const isOwner = isTicketOwner(ticket, currentUser.id) || ownerIds.includes(currentUser.id);
  const isOwnersManager =
    currentUser.tier === "manager" && !!assignee?.reportingManager && assignee.reportingManager === currentUser.name;
  const canResolve = isOwner || isOwnersManager || currentUser.tier === "admin";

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
  const done = status === "resolved" || status === "closed";
  const step = nextStepFor({ ...ticket, status }, assignee?.name ?? null);
  const mustAccept = !infoOnly && !readOnly && !done && Boolean(ticket.requiresAcknowledgment) && !ticket.acknowledgedAt;
  const accept = () => void save({ acknowledge: true, status: ticket.status === "open" ? "in_progress" : ticket.status }, "Ticket accepted");
  const askMoreTime = () => (isAdmin ? setShowExtensionDialog(true) : setShowRequestDialog(true));
  const files = (ticket.attachments ?? []).filter((a) => a.startsWith("/api/attachments/"));
  const hasFormAnswers = Object.keys(ticket.collectedInfo ?? {}).some((k) => !k.startsWith("_"));
  const summarised = Boolean(ticketAi(ticket.collectedInfo));
  const notes = ticket.comments.length;
  const look = STATUS_CONFIG[status];

  const original = (
    <div className="space-y-4">
      <TicketDescription text={ticket.description} className="text-[13px] text-foreground/90" />
      {hasFormAnswers && <TicketFormFields info={ticket.collectedInfo} className="text-[12px]" />}
      {(ticket.businessImpact || ticket.operationalImpact) && (
        <dl className="space-y-3">
          {ticket.businessImpact && <Fact label="Business impact">{ticket.businessImpact}</Fact>}
          {ticket.operationalImpact && <Fact label="Operational impact">{ticket.operationalImpact}</Fact>}
        </dl>
      )}
    </div>
  );

  return (
    <div className="h-full flex flex-col">
      {/* Always in view: which ticket this is and how to leave it. */}
      <header className="border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="px-4 sm:px-6 py-3 max-w-[1400px] mx-auto flex items-start gap-3">
          <Button variant="ghost" size="sm" className="h-8 px-2 text-[12px] shrink-0" onClick={closeTicket}>
            <ArrowLeft className="w-4 h-4" />
            <span className="max-sm:sr-only">Back</span>
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-[17px] font-semibold leading-snug tracking-tight [overflow-wrap:anywhere]">{ticket.title}</h1>
            <p className="text-[11.5px] text-muted-foreground mt-0.5">
              <span className="font-mono">{ticket.ticketId}</span> · Reported {formatRelativeTime(ticket.createdAt)}
              {reporter ? ` by ${reporter.name}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 max-sm:flex-col max-sm:items-end">
            <RecurrenceBadge ticket={ticket} />
            {!infoOnly && <PriorityBadge priority={ticket.priority} />}
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overflow-x-hidden iris-scrollbar">
        <div className="px-4 sm:px-6 py-4 max-w-[1400px] mx-auto space-y-4 min-w-0">
          {/* Where it stands, what happens next, and who, when, where. */}
          <section aria-label="Where this ticket stands" className="iris-card overflow-hidden">
            <div className="p-4 sm:p-5">
              <div className="flex items-center gap-2 flex-wrap mb-2">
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
                  {!infoOnly && <p className="text-[16px] font-semibold leading-snug">{step.waiting}</p>}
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
                  {!infoOnly && <p className="text-[16px] font-semibold leading-snug [overflow-wrap:anywhere]">{step.waiting}</p>}
                  <p className="mt-0.5 text-[13.5px] text-foreground/85 [overflow-wrap:anywhere]">
                    {!infoOnly && <span className="text-muted-foreground">Next: </span>}
                    {step.next}
                  </p>
                </>
              )}

              {!infoOnly && !readOnly && !done && (
                <div data-tour="ticket-actions" className="mt-4 flex items-center gap-2 flex-wrap">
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
                  {!canResolve && <span className="text-[11.5px] text-muted-foreground">Only the owner, their manager or an admin can resolve this.</span>}
                </div>
              )}
              {readOnly && <p className="mt-3 text-[12px] text-muted-foreground">Imported from the previous system. Read-only, but you can still add notes.</p>}
            </div>
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-t border-border [&>div]:bg-card [&>div]:px-4 sm:[&>div]:px-5 [&>div]:py-3">
              <Fact label="Owner">{assignee?.name ?? "Nobody yet"}{ownerIds.length > 1 ? ` +${ownerIds.length - 1}` : ""}</Fact>
              {infoOnly || done ? (
                <Fact label={infoOnly ? "Shared" : "Finished"}>{formatDateTime(infoOnly ? ticket.createdAt : ticket.resolvedAt ?? ticket.updatedAt)}</Fact>
              ) : (
                <Fact label="Fix by"><DueValue target={ticket.slaResolutionTarget} paused={slaPaused} breached={ticket.slaStatus === "breached"} /></Fact>
              )}
              <Fact label="Where">{[studio?.name, areaOf(ticket)].filter(Boolean).join(" · ") || "Not given"}</Fact>
              <Fact label={ticket.affectedClient ? "Member" : "Type"}>{ticket.affectedClient ?? ticket.subcategory ?? ticket.category ?? "Uncategorised"}</Fact>
            </dl>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)] gap-4">
            <div className="space-y-4 min-w-0">
              <TicketUpdateBox
                ticket={ticket}
                notesOnly={done || infoOnly || Boolean(ticket.legacy)}
                canResolve={canResolve}
                onResolve={setResolveNote}
                inputRef={updateRef}
              />
              {/* Bike / microphone recurrence check: outcome buttons, or the schedule on the original */}
              {!infoOnly && <RecurrencePanel key={`${ticket.id}:${ticket.status}`} ticketId={ticket.id} readOnly={readOnly} />}

              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList className="h-10 w-full sm:w-auto">
                  <TabsTrigger value="issue" className="text-[12.5px] px-3 max-sm:px-2 max-sm:text-[12px]">What happened</TabsTrigger>
                  <TabsTrigger value="history" className="text-[12.5px] px-3 max-sm:px-2 max-sm:text-[12px]">Updates{notes ? ` (${notes})` : ""}</TabsTrigger>
                  {!infoOnly && <TabsTrigger value="fix" className="text-[12.5px] px-3 max-sm:px-2 max-sm:text-[12px]">How to fix it</TabsTrigger>}
                </TabsList>

                <TabsContent value="issue" className="mt-3 space-y-4">
                  <TicketAiCard
                    ticketId={ticket.id}
                    info={ticket.collectedInfo}
                    currentCategory={`${ticket.category}${ticket.subcategory ? ` › ${ticket.subcategory}` : ""}`}
                    readOnly={readOnly}
                  />
                  {files.length > 0 && <TicketFiles files={files} />}
                  {summarised ? (
                    <Fold title="Original report and form answers">{original}</Fold>
                  ) : (
                    <div className="iris-card p-4">{original}</div>
                  )}
                  {(ticket.clientMomenceId || ticket.bookingId) && <MomenceContextPanel clientMomenceId={ticket.clientMomenceId} bookingId={ticket.bookingId} />}
                  {infoOnly && ticket.investigationNotes && <Fold title="IRIS notes"><FormattedText text={ticket.investigationNotes} className="text-[12.5px]" /></Fold>}
                </TabsContent>

                <TabsContent value="history" className="mt-3">
                  <TicketTimeline ticket={ticket} isAdmin={isAdmin} />
                </TabsContent>

                {!infoOnly && (
                  <TabsContent value="fix" className="mt-3 space-y-4">
                    {ticket.recommendedResolution && (
                      <div className="iris-card p-4">
                        <h2 className="text-[13px] font-semibold mb-2">Recommended steps</h2>
                        <FormattedText text={ticket.recommendedResolution} className="text-[13px] text-foreground/90" />
                      </div>
                    )}
                    <AIResolutionSuggestions ticket={ticket} />
                    {ticket.investigationNotes && <Fold title="What IRIS checked"><FormattedText text={ticket.investigationNotes} className="text-[12.5px]" /></Fold>}
                  </TabsContent>
                )}
              </Tabs>
            </div>

            {/* Reference and controls: every card shrinks to the column and long text wraps. */}
            <aside aria-label="Ticket details" className="space-y-4 min-w-0 max-w-full [overflow-wrap:anywhere] [&>*]:min-w-0 [&>*]:max-w-full">
              <div className="iris-card p-4 space-y-3">
                <h2 className="text-[13px] font-semibold">People and status</h2>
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
                    options={EMPLOYEES.map((e) => ({ value: e.id, label: e.name, hint: e.role }))}
                  />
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

              {!infoOnly && (
                <div className="iris-card p-4 space-y-3">
                  <h2 className="text-[13px] font-semibold flex items-center gap-2">Deadlines {ticket.slaStatus !== "breached" && <BreachRiskBadge ticket={ticket} />}</h2>
                  <div>
                    <Row label="First reply">{formatDateTime(ticket.firstResponseAt || ticket.slaResponseTarget || ticket.createdAt)}</Row>
                    <SLAProgressBar createdAt={ticket.createdAt} targetDate={ticket.slaResponseTarget || ticket.createdAt} completedAt={ticket.firstResponseAt} overdueLabel="Reply overdue" completedLabel="Replied" />
                    {!ticket.firstResponseAt && !mustAccept && !readOnly && !done && (
                      <Button size="sm" variant="outline" className="mt-2 h-8 w-full text-[12px]" disabled={busy} onClick={() => void save({ acknowledge: true }, "First reply recorded")}>
                        <CheckCircle2 className="w-3.5 h-3.5" />I&apos;ve seen this
                      </Button>
                    )}
                  </div>
                  <div>
                    <Row label="Fix by">{formatDateTime(ticket.slaResolutionTarget || ticket.createdAt)}</Row>
                    <SLAProgressBar createdAt={ticket.createdAt} targetDate={ticket.slaResolutionTarget || ticket.createdAt} breached={ticket.slaStatus === "breached"} completedAt={ticket.resolvedAt} overdueLabel="Overdue" completedLabel="Resolved" />
                  </div>
                </div>
              )}

              <LinkedTicketsCard
                ticketId={ticket.id}
                relatedKey={(ticket.relatedTickets ?? []).join(",")}
                readOnly={readOnly}
                onOpen={(t) => (ALL_TICKETS.some((x) => x.id === t.id) ? selectTicket(t.id) : openRelated(t.ticketId))}
                onLink={() => setShowLinkDialog(true)}
                onUnlink={(n) => void unlinkTicket(n)}
              />

              {!infoOnly && <EscalationLadder
                ticketId={ticket.id}
                level={ticket.escalationLevel}
                refreshKey={`${ticket.status}|${ticket.assigneeId ?? ""}|${ticket.updatedAt ?? ""}`}
                canManage={currentUser.tier === "admin" || currentUser.tier === "manager"}
                readOnly={readOnly}
                ticketClosed={done}
              />}

              <Fold title="More details">
                <div className="space-y-1.5">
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
                  <Row label="Came from">{ticket.source.replace(/_/g, " ")}</Row>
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
              </Fold>

              {isAdmin && (
                <Fold title="Admin tools">
                  <div className="space-y-3">
                    {!done && !infoOnly && <NudgeCard key={ownerIds.join(",")} ticket={ticket} ownerIds={ownerIds} />}
                    <AdminTicketControls ticket={ticket} infoOnly={infoOnly} onStatus={setStatus} onDeleted={closeTicket} />
                  </div>
                </Fold>
              )}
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
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="text-[13px] font-medium leading-snug [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** "in 5h" or "2d overdue", then the date itself. */
function DueValue({ target, paused, breached }: { target?: string | Date; paused: boolean; breached: boolean }) {
  if (!target) return <>Not set</>;
  const ms = +new Date(target) - Date.now();
  const late = !paused && (breached || ms < 0);
  return (
    <>
      <span className={cn(late ? "text-rose-600 dark:text-rose-400" : !paused && ms < 24 * 3_600_000 && "text-amber-600 dark:text-amber-400")}>
        {paused ? "Paused" : ms < 0 ? `${spanLabel(-ms)} overdue` : late ? "Overdue" : `In ${spanLabel(ms)}`}
      </span>
      <span className="block text-[11px] font-normal text-muted-foreground">{formatDateTime(target)}</span>
    </>
  );
}

function Control({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground mb-1">{label}</div>
      {children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[12px]">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="min-w-0 text-right font-medium">{children}</span>
    </div>
  );
}

/** Secondary information: one tap away instead of in the way. */
function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="iris-card group">
      <summary className="flex items-center gap-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden px-4 py-3 text-[13px] font-semibold">
        {title}
        <ChevronRight className="w-4 h-4 ml-auto text-muted-foreground transition-transform group-open:rotate-90" />
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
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
    <div className="iris-card border-l-4 border-l-rose-500">
      <div className="px-3 py-2 border-b border-border">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
          <BellRing className="w-3 h-3" />
          Nudge to Close
        </div>
      </div>
      <div className="p-3 space-y-2">
        <MultiSelect
          size="md"
          value={targets}
          onChange={setTargets}
          placeholder="Choose who to nudge"
          options={EMPLOYEES.map((e) => ({ value: e.id, label: e.name, hint: e.role }))}
        />
        <Textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Optional message, e.g. client is waiting, please close today"
          className="text-[12px] min-h-[52px] resize-none"
        />
        <Button size="sm" className="w-full h-8 text-[12px] bg-rose-600 hover:bg-rose-700 text-white" onClick={send} disabled={sending || !targets.length}>
          <BellRing className="w-3.5 h-3.5 mr-1.5" />
          {sending ? "Sending..." : "Send instant nudge"}
        </Button>
      </div>
    </div>
  );
}

