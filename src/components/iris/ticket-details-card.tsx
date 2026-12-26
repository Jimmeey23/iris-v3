"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertCircle, CalendarClock, ClipboardCheck, CreditCard, FileText, TrendingDown, Users, Wrench } from "lucide-react";
import type { Ticket } from "@/lib/iris/sample-tickets";
import { ticketsApi } from "@/lib/iris/live-data";
import { parseSteps, ticketFacts, type FactGroup, type Unnamed } from "@/lib/iris/ticket-facts";
import { cn } from "@/lib/utils";
import { FormattedText } from "./formatted-text";

const ICONS: Record<FactGroup, React.ComponentType<{ className?: string }>> = {
  People: Users,
  "When and where": CalendarClock,
  "The issue": Wrench,
  Impact: TrendingDown,
  "Done so far": ClipboardCheck,
  "Membership and payment": CreditCard,
};

/** Every answer collected about the ticket, always in view, grouped by what a reader looks for. */
export function TicketDetailsCard({ ticket, reporter, where, readOnly }: {
  ticket: Ticket;
  reporter: string | null;
  where: string | null;
  readOnly: boolean;
}) {
  // Read field by field: the ticket object itself is refreshed in place.
  const { title, description, collectedInfo, affectedClient, businessImpact, operationalImpact, comments } = ticket;
  const facts = ticketFacts({ title, description, collectedInfo, affectedClient, businessImpact, operationalImpact, comments });
  const groups = facts.groups.map((g) => ({ ...g, rows: [...g.rows] }));
  const put = (title: FactGroup, label: string, value: string | null) => {
    if (!value) return;
    const g = groups.find((x) => x.title === title);
    const rows = g?.rows.filter((r) => !["studio", "area", label.toLowerCase()].includes(r.label.toLowerCase())) ?? [];
    if (g) g.rows = [{ label, value }, ...rows];
    else groups.splice(title === "People" ? 0 : 1, 0, { title, rows: [{ label, value }] });
  };
  put("When and where", "Where", where);
  put("People", "Logged by", reporter);

  return (
    <section aria-label="Details" className="iris-card overflow-hidden">
      <h2 className="flex items-center gap-2 px-5 py-3.5 text-[14px] font-semibold border-b border-border">
        <FileText className="w-4 h-4 text-primary" />
        Everything we know
      </h2>
      {facts.unnamed.map((u) => <MissingName key={u.label} ticketId={ticket.id} missing={u} readOnly={readOnly} />)}
      <div className="divide-y divide-border">
        {groups.map((g) => {
          const Icon = ICONS[g.title];
          return (
            <div key={g.title} className="px-5 py-4 grid gap-x-6 gap-y-3 md:grid-cols-[150px_minmax(0,1fr)]">
              <h3 className="flex items-start gap-2 text-[12.5px] font-semibold text-muted-foreground">
                <Icon className="w-4 h-4 mt-px shrink-0" />
                {g.title}
              </h3>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                {g.rows.map((r, i) => (
                  <div key={`${r.label}${i}`} className={cn("min-w-0", r.value.length > 60 && "sm:col-span-2")}>
                    <dt className="text-[11.5px] text-muted-foreground">{r.label}</dt>
                    <dd className="mt-0.5 text-[13px] font-medium leading-snug [overflow-wrap:anywhere]">{r.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
        {facts.words.length > 0 && (
          <div className="px-5 py-4 grid gap-x-6 gap-y-2 md:grid-cols-[150px_minmax(0,1fr)]">
            <h3 className="text-[12.5px] font-semibold text-muted-foreground">As reported</h3>
            <div className="space-y-2 text-[13px] leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">
              {facts.words.map((p, i) => <p key={i}>{p}</p>)}
            </div>
          </div>
        )}
      </div>
      {facts.notKnown.length > 0 && (
        <p className="px-5 py-3 border-t border-border text-[12px] text-muted-foreground">
          The reporter didn&apos;t know: {facts.notKnown.join(", ")}
        </p>
      )}
    </section>
  );
}

/** One missing name, filled in on the spot. Saved as a note, so the log shows who added it. */
function MissingName({ ticketId, missing, readOnly }: { ticketId: string; missing: Unnamed; readOnly: boolean }) {
  const [value, setValue] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    const names = (value ?? "").replace(/\s+/g, " ").trim();
    if (!names || busy) return;
    setBusy(true);
    try {
      await ticketsApi.comment(ticketId, `${missing.label}: ${names}`, true, true);
      toast.success("Added to the ticket");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="px-5 py-2.5 border-b border-border bg-amber-500/10 text-[12.5px] text-amber-800 dark:text-amber-200">
      <div className="flex items-start gap-2">
        <AlertCircle className="w-4 h-4 mt-px shrink-0" />
        <span className="min-w-0 flex-1">Not recorded: {missing.gap}</span>
        {!readOnly && value === null && <button type="button" className="shrink-0 font-semibold underline-offset-2 hover:underline" onClick={() => setValue("")}>Add</button>}
      </div>
      {value !== null && (
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input
            autoFocus
            aria-label={missing.label}
            value={value}
            maxLength={200}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setValue(null)}
            placeholder={missing.label === "Instructor" ? "Full name" : "Names, or roughly how many"}
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-card px-2.5 text-[12.5px] text-foreground focus:outline-none focus:border-primary"
          />
          <Button type="submit" size="sm" className="h-8 text-[12.5px]" disabled={busy || !value.trim()}>{busy ? "Saving…" : "Save"}</Button>
        </form>
      )}
    </div>
  );
}

/** Numbered steps when the text is a list, otherwise plain paragraphs. */
export function StepList({ text }: { text: string | null | undefined }) {
  const steps = parseSteps(text);
  if (!steps) return <FormattedText text={text} className="text-[13px] text-foreground/90" />;
  return (
    <ol>
      {steps.map((s, i) => (
        <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
          {i < steps.length - 1 && <span className="absolute left-3 top-7 bottom-1 w-px bg-border" aria-hidden />}
          <span className="w-6 h-6 shrink-0 rounded-full bg-primary/12 text-primary text-[12px] font-semibold tabular-nums flex items-center justify-center" aria-hidden>{i + 1}</span>
          <p className="min-w-0 pt-0.5 text-[13px] leading-relaxed [overflow-wrap:anywhere]">
            {s.lead && <strong className="font-semibold">{s.lead}: </strong>}
            <span className="text-foreground/90">{s.text}</span>
          </p>
        </li>
      ))}
    </ol>
  );
}
