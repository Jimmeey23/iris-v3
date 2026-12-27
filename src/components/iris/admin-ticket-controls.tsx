"use client";

/**
 * Admin-only controls on a ticket: priority, deadline, edit any field, reopen, close,
 * unlock imported tickets and delete. Status and escalation have their own cards. The server re-checks the admin role on every call.
 */

import * as React from "react";
import { toast } from "sonner";
import {
  Pencil, RotateCcw, XCircle, Trash2, Unlock,
} from "lucide-react";
import { ticketsApi } from "@/lib/iris/live-data";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { DEPT_MAP, EMPLOYEES, EMPLOYEE_MAP, PRIORITY_CONFIG, STUDIO_MAP, STUDIOS, type TicketStatus } from "@/lib/iris/types";
import { CATEGORY_MAP } from "@/lib/iris/iris-constants";
import { planReroute } from "@/lib/iris/reroute";
import { statedTrainer } from "@/lib/iris/trainer-routing";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const PRIORITIES = ["P0", "P1", "P2", "P3"] as const;

const act = "h-9 text-[12.5px]";
const sel =
  "h-8 w-full rounded-md border border-input bg-background px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50";

function toLocalInput(iso?: string | Date) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminTicketControls({
  ticket,
  onStatus,
  onDeleted,
  infoOnly: infoOnlyProp,
}: {
  ticket: Ticket;
  onStatus: (s: TicketStatus) => void;
  onDeleted: () => void;
  infoOnly?: boolean;
}) {
  // Info-only tickets (hosted class / trainer feedback) have no SLA, resolution,
  // escalation or reopen: only edit/unlock/delete stay available.
  const infoOnly = infoOnlyProp ?? (ticket.tags ?? []).includes("info-only");
  const [busy, setBusy] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const run = async (changes: Record<string, unknown>, msg: string) => {
    setBusy(true);
    try {
      const t = await ticketsApi.update(ticket.id, changes);
      if (t?.status) onStatus(t.status as TicketStatus);
      toast.success(msg);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const closed = ticket.status === "resolved" || ticket.status === "closed";

  return (
    <div className="space-y-4">
      {infoOnly ? (
        <p className="text-[12px] text-muted-foreground">For information only: no status, priority, deadline or escalation.</p>
      ) : (
        <div className="space-y-3">
          <div>
            <div className="mb-1 text-[11.5px] text-muted-foreground">Priority</div>
            <div role="group" aria-label="Priority" className="grid grid-cols-4 gap-1 rounded-lg bg-muted/60 p-1">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={ticket.priority === p}
                  title={PRIORITY_CONFIG[p].label}
                  disabled={busy}
                  onClick={() => ticket.priority !== p && void run({ priority: p }, `Priority: ${p}`)}
                  className={cn(
                    "h-7 rounded-md text-[12px] font-semibold transition-colors disabled:opacity-50",
                    ticket.priority === p ? cn("bg-card shadow-sm", PRIORITY_CONFIG[p].text) : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <label className="block text-[11.5px] text-muted-foreground">
            Fix by
            <Input
              type="datetime-local" className="mt-1 h-9 text-[12.5px] text-foreground" disabled={busy}
              key={String(ticket.slaResolutionTarget ?? "")}
              defaultValue={toLocalInput(ticket.slaResolutionTarget)}
              onBlur={(e) => {
                const v = e.target.value;
                if (v === toLocalInput(ticket.slaResolutionTarget)) return;
                run({ slaResolutionTarget: v ? new Date(v).toISOString() : null }, v ? "Deadline updated" : "Deadline cleared");
              }}
            />
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="outline" className={act} disabled={busy} onClick={() => setEditing(true)}><Pencil className="w-4 h-4" />Edit ticket</Button>
        {!infoOnly && (closed ? (
          <Button size="sm" variant="outline" className={act} disabled={busy} onClick={() => run({ status: "open" }, "Ticket reopened")}><RotateCcw className="w-4 h-4" />Reopen</Button>
        ) : (
          <Button
            size="sm" variant="outline" className={act} disabled={busy}
            onClick={() =>
              ticket.resolutionSummary
                ? run({ status: "closed" }, "Ticket closed")
                : toast.error("Use Mark resolved at the top of the ticket, so there's a summary of the fix.")
            }
          >
            <XCircle className="w-4 h-4" />Close
          </Button>
        ))}
        {!infoOnly && ticket.status === "resolved" && (
          <Button size="sm" variant="outline" className={act} disabled={busy} onClick={() => run({ status: "closed" }, "Ticket closed")}><XCircle className="w-4 h-4" />Close</Button>
        )}
        {(ticket.legacy || ticket.assignmentLocked) && (
          <Button size="sm" variant="outline" className={cn(act, "col-span-2")} disabled={busy} onClick={() => run({ unlock: true }, "Unlocked: now a normal ticket")}><Unlock className="w-4 h-4" />Unlock imported ticket</Button>
        )}
        <Button
          size="sm" variant="ghost" className={cn(act, "col-span-2 text-red-600 hover:text-red-700 hover:bg-red-500/10 dark:text-red-400")}
          disabled={busy} onClick={() => setConfirmDelete(true)}
        >
          <Trash2 className="w-4 h-4" />Delete ticket
        </Button>
      </div>

      {editing && <EditDialog ticket={ticket} onClose={() => setEditing(false)} onSave={(c) => run(c, "Ticket updated")} />}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {ticket.ticketId}?</DialogTitle>
            <DialogDescription>
              This permanently removes the ticket with its comments and activity. A copy is kept in the audit log. It can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button
              variant="destructive" disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await ticketsApi.remove(ticket.id);
                  toast.success(`${ticket.ticketId} deleted`);
                  setConfirmDelete(false);
                  onDeleted();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Couldn't delete");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Delete ticket
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EditDialog({ ticket, onClose, onSave }: { ticket: Ticket; onClose: () => void; onSave: (c: Record<string, unknown>) => Promise<boolean> }) {
  const [f, setF] = React.useState({
    title: ticket.title,
    description: ticket.description ?? "",
    category: ticket.category,
    subcategory: ticket.subcategory ?? "",
    studioCode: ticket.studioCode ?? "",
    tags: (ticket.tags ?? []).join(", "),
    recommendedResolution: ticket.recommendedResolution ?? "",
  });
  const [saving, setSaving] = React.useState(false);
  const cats = Object.keys(CATEGORY_MAP);
  if (f.category && !cats.includes(f.category)) cats.unshift(f.category);
  const subs = [...(CATEGORY_MAP[f.category] ?? [])];
  if (f.subcategory && !subs.includes(f.subcategory)) subs.unshift(f.subcategory);

  // The same rule the server applies on save, so nobody is surprised by a new owner.
  const live = ticket.status !== "resolved" && ticket.status !== "closed";
  const facts = (x: { title: string; description: string; category: string; subcategory?: string; studioCode?: string }) => ({
    title: x.title, description: x.description, category: x.category, subcategory: x.subcategory || null,
    studioCode: x.studioCode || null, studioCity: x.studioCode ? STUDIO_MAP[x.studioCode]?.city ?? null : null, departmentCode: ticket.departmentCode ?? null,
    trainerName: statedTrainer(ticket.collectedInfo), staff: EMPLOYEES,
  });
  const plan = planReroute({
    before: facts(ticket),
    after: facts(f),
    assigneeId: ticket.assigneeId ?? null,
    escalationLevel: ticket.escalationLevel ?? 0,
    tags: ticket.tags,
    routing: (ticket.collectedInfo as { _routing?: { rule?: string; also?: string[]; decided_by?: string } } | undefined)?._routing ?? null,
    locked: ticket.assignmentLocked,
  });

  const save = async () => {
    setSaving(true);
    const ok = await onSave({
      ...f,
      tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
    });
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto iris-scrollbar">
        <DialogHeader>
          <DialogTitle>Edit {ticket.ticketId}</DialogTitle>
          <DialogDescription>Changes are saved to the ticket and logged in its activity.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-[12px]">
          <label className="grid gap-1">Title<Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="grid gap-1">Description<Textarea rows={6} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="grid gap-1">Category
              <select className={sel} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value, subcategory: "" })}>
                {cats.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="grid gap-1">Subcategory
              <select className={sel} value={f.subcategory} onChange={(e) => setF({ ...f, subcategory: e.target.value })}>
                <option value="">-</option>
                {subs.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="grid gap-1">Studio
              <select className={sel} value={f.studioCode} onChange={(e) => setF({ ...f, studioCode: e.target.value })}>
                <option value="">-</option>
                {STUDIOS.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </select>
            </label>
          </div>
          {live && plan.change && (
            <p className="rounded-md border border-primary/25 bg-primary/[0.04] px-3 py-2 text-[11.5px]" role="status">
              Saving moves this ticket to <strong>{EMPLOYEE_MAP[plan.decision.assigneeId]?.name ?? "a new owner"}</strong>{" "}
              ({plan.decision.departmentCodes.map((d) => DEPT_MAP[d]?.name ?? d).join(", ")}). Escalation starts again from there.
            </p>
          )}
          {live && !plan.change && plan.reason === "hand_picked" && (
            <p className="text-[11.5px] text-muted-foreground">The owner was chosen by hand, so it stays the same. Change it on the ticket if needed.</p>
          )}
          <label className="grid gap-1">Tags (comma separated)<Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></label>
          <label className="grid gap-1">Recommended resolution<Textarea rows={4} value={f.recommendedResolution} onChange={(e) => setF({ ...f, recommendedResolution: e.target.value })} /></label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving || !f.title.trim() || !f.category}>{saving ? "Saving…" : "Save changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
