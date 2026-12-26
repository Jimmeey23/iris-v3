"use client";

import * as React from "react";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, ChevronDown, Info, Mic, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { AttachmentField } from "@/components/iris/attachment-picker";
import { DetailRow, chip } from "@/components/iris/intake-card";
import { IrisLoader } from "@/components/iris/iris-loader";
import { IssueTypePicker } from "@/components/iris/issue-type-picker";
import { MomenceSearchField } from "@/components/iris/momence-search-field";
import { useDictation } from "@/components/iris/use-dictation";
import { useRoutePreview } from "@/components/iris/use-route-preview";
import { uploadAttachments } from "@/lib/iris/attachments";
import { roomsFor } from "@/lib/iris/aliases";
import { buildRichDraft, toMemberSnapshot, WHEN_CHIPS } from "@/lib/iris/intake-details";
import { essentialMissing, fieldsFor, isSpecial } from "@/lib/iris/intake-schema";
import { issueTypeFor } from "@/lib/iris/issue-types";
import { api, ticketsApi } from "@/lib/iris/live-data";
import { realMomenceId } from "@/lib/iris/momence-id";
import { blankIntake, chooseIssueType, fileReport, intakeFromClassify, sessionPatch, similarOpenTickets, type ClassifyResponse } from "@/lib/iris/report";
import { ALL_TICKETS, type Ticket } from "@/lib/iris/sample-tickets";
import { useAppStore, type IntakeState } from "@/lib/iris/store";
import { PRIORITY_CONFIG, STUDIOS } from "@/lib/iris/types";
import { formatRelativeTime } from "@/lib/iris/utils";
import { istDate } from "@/lib/iris/when";

const newKey = () => `report-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

type Form = { text: string; intake: IntakeState | null; files: File[]; key: string; member: { id: string; name: string } | null; notice: string | null };
const emptyForm = (): Form => ({ text: "", intake: null, files: [], key: newKey(), member: null, notice: null });
/** An unfinished report survives a look at another screen (for the same person, until the page reloads). */
let kept: { userId: string; form: Form } | null = null;

type Filed = { ticketId: string; id: string | null; infoOnly: boolean; owner: string | null; added?: boolean };

/**
 * The one place to report an issue: say what happened, check what IRIS understood, file it.
 */
export function ReportView() {
  const currentUser = useAppStore((s) => s.currentUser);
  const reportDraft = useAppStore((s) => s.reportDraft);
  const [form, setFormState] = React.useState<Form>(() => (kept?.userId === currentUser.userId ? kept.form : emptyForm()));
  const setForm = React.useCallback(
    (next: Form | ((f: Form) => Form)) =>
      setFormState((f) => {
        const form = typeof next === "function" ? next(f) : next;
        kept = { userId: currentUser.userId, form };
        return form;
      }),
    [currentUser.userId],
  );
  const [reading, setReading] = React.useState(false);
  const [filing, setFiling] = React.useState(false);
  const [filed, setFiled] = React.useState<Filed | null>(null);

  // Opened from the assistant or a member's page with something already filled in.
  React.useEffect(() => {
    if (!reportDraft) return;
    setForm({ ...emptyForm(), text: reportDraft.text, member: reportDraft.member ?? null });
    setFiled(null);
    useAppStore.setState({ reportDraft: null });
  }, [reportDraft, setForm]);

  const patch = React.useCallback(
    (p: Partial<IntakeState>) => setForm((f) => (f.intake ? { ...f, intake: { ...f.intake, ...p } } : f)),
    [setForm],
  );
  const preview = useRoutePreview(form.intake, patch);

  const dirty = !filed && (form.text.trim().length > 0 || form.files.length > 0);
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const start = (intake: IntakeState, notice: string | null = null) => setForm((f) => ({ ...f, notice, intake: { ...intake, member: f.member ?? intake.member } }));

  const read = async () => {
    const text = form.text.trim();
    if (reading || text.length < 8) return;
    setReading(true);
    try {
      const r = await api<ClassifyResponse>("/api/intake/classify", { method: "POST", json: { text } });
      const guessed = !r.confident && r.bestGuess && r.candidates.length > 0;
      start(intakeFromClassify(text, r), r.aiNotice ?? (guessed ? "This is a best guess. Check the type." : null));
    } catch (e) {
      // Reporting never depends on the reader: carry on by hand.
      const why = (e instanceof Error ? e.message : "IRIS couldn't read this").replace(/\.$/, "");
      start(blankIntake(text), `${why}. Pick the type yourself.`);
    } finally {
      setReading(false);
    }
  };

  const s = form.intake;

  // The member's profile and memberships go on the ticket; filing never waits for them.
  const memberId = s?.member && !s.memberSnapshot ? realMomenceId(s.member.id) : null;
  const memberName = s?.member?.name ?? "";
  React.useEffect(() => {
    if (!memberId) return;
    let stale = false;
    api<Parameters<typeof toMemberSnapshot>[2]>(`/api/momence/members/${encodeURIComponent(memberId)}`)
      .then((d) => { if (!stale) patch({ memberSnapshot: toMemberSnapshot(memberId, memberName, d) }); })
      .catch(() => {});
    return () => { stale = true; };
  }, [memberId, memberName, patch]);

  const file = async () => {
    if (!s || filing) return;
    setFiling(true);
    try {
      const { draft } = buildRichDraft({ ...s, text: s.text.trim() }, currentUser);
      const t = await fileReport(draft, { source: "form_intake", key: form.key });
      if (form.files.length) {
        const up = await uploadAttachments(t.id, form.files);
        up.failed.forEach((m) => toast.error(`Ticket filed, but a file wasn't attached. ${m}`, { duration: 10000 }));
      }
      const live = ALL_TICKETS.find((x) => x.id === t.id);
      setFiled({ ticketId: t.ticketId, id: live?.id ?? null, infoOnly: Boolean(s.routing?.infoOnly), owner: s.routing?.owner?.name ?? null });
      setForm(emptyForm());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't file the report. Nothing was lost; try again.");
    } finally {
      setFiling(false);
    }
  };

  const addTo = async (t: Ticket) => {
    if (!s || filing) return;
    setFiling(true);
    try {
      await ticketsApi.comment(t.id, `Reported again:\n${(s.summary ?? s.text).trim()}`);
      if (form.files.length) {
        const up = await uploadAttachments(t.id, form.files);
        up.failed.forEach((m) => toast.error(`Added, but a file wasn't attached. ${m}`, { duration: 10000 }));
      }
      setFiled({ ticketId: t.ticketId, id: t.id, infoOnly: false, owner: null, added: true });
      setForm(emptyForm());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't add to that ticket");
    } finally {
      setFiling(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl p-4 sm:p-6 pb-16">
      <h1 className="text-xl font-semibold tracking-tight">Report an issue</h1>
      <p className="mt-0.5 text-sm text-muted-foreground">Say what happened. IRIS works out the type, the owner and the deadline.</p>

      <div className="mt-5">
        {filed ? (
          <FiledCard filed={filed} onAnother={() => setFiled(null)} />
        ) : !s ? (
          <Describe form={form} setForm={setForm} reading={reading} onRead={read} onManual={() => start(blankIntake(form.text.trim()))} />
        ) : (
          <Confirm
            s={s} patch={patch} notice={form.notice} files={form.files} onFiles={(files) => setForm((f) => ({ ...f, files }))}
            preview={preview} filing={filing} onFile={file} onAddTo={addTo}
            onBack={() => setForm((f) => ({ ...f, text: f.intake?.text ?? f.text, intake: null }))}
          />
        )}
      </div>
    </div>
  );
}

function Describe({ form, setForm, reading, onRead, onManual }: {
  form: Form; setForm: (f: (f: Form) => Form) => void; reading: boolean; onRead: () => void; onManual: () => void;
}) {
  const onText = React.useCallback((text: string) => setForm((f) => ({ ...f, text })), [setForm]);
  const onError = React.useCallback((m: string) => toast.error(m), []);
  const dictation = useDictation(onText, onError);
  const ready = form.text.trim().length >= 8;
  return (
    <div className="space-y-3">
      {form.member && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-[12.5px]">
          <UserRound className="h-3.5 w-3.5 text-muted-foreground" />
          About <strong className="font-medium">{form.member.name}</strong>
          <button type="button" aria-label="Remove member" className="ml-auto text-muted-foreground hover:text-foreground" onClick={() => setForm((f) => ({ ...f, member: null }))}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <div className="rounded-xl border border-input bg-card transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
        <textarea
          autoFocus
          data-tour="report-text"
          aria-label="What happened?"
          value={form.text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onRead();
          }}
          rows={7}
          maxLength={12000}
          placeholder={"AC in the barre studio at Kwality House stopped cooling before the 9 am class. Two members left early.\n\nYou can also paste an email or a WhatsApp chat."}
          className="w-full resize-none bg-transparent px-4 py-3 text-[14px] leading-relaxed outline-none focus-visible:shadow-none! placeholder:text-muted-foreground/70"
        />
        <div className="flex items-center gap-2 border-t border-border/60 px-2 py-1.5">
          <Button
            type="button" variant="ghost" size="sm" aria-pressed={dictation.listening}
            className={cn("h-8 text-[12px]", dictation.listening && "bg-red-500/10 text-red-600")}
            onClick={() => (dictation.listening ? dictation.stop() : dictation.start(form.text))}
          >
            <Mic className="mr-1 h-3.5 w-3.5" />
            {dictation.listening ? "Stop" : "Speak"}
          </Button>
          <Button type="button" className="ml-auto h-8 text-[12.5px]" disabled={!ready || reading} onClick={onRead}>
            {reading ? <><IrisLoader size="sm" /> Reading…</> : <>Continue <ArrowRight className="ml-1 h-3.5 w-3.5" /></>}
          </Button>
        </div>
      </div>
      <button type="button" disabled={!ready || reading} onClick={onManual} className="text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50">
        Skip the reading and pick the type myself
      </button>
    </div>
  );
}

function Field({ label, htmlFor, required, children, note }: { label: string; htmlFor?: string; required?: boolean; children: React.ReactNode; note?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="flex items-baseline gap-2 text-[12.5px] font-medium">
        {label}
        {required ? <span className="text-[11px] font-normal text-rose-600 dark:text-rose-400">needed</span> : note ? <span className="text-[11px] font-normal text-muted-foreground">{note}</span> : null}
      </label>
      {children}
    </div>
  );
}

const NAME_KEYS = new Set(["reportedBy", "raisedByName", "affectedMembers"]);

function Confirm({ s, patch, notice, files, onFiles, preview, filing, onFile, onAddTo, onBack }: {
  s: IntakeState; patch: (p: Partial<IntakeState>) => void; notice: string | null; files: File[]; onFiles: (f: File[]) => void;
  preview: { loading: boolean; failed: boolean }; filing: boolean; onFile: () => void; onAddTo: (t: Ticket) => void; onBack: () => void;
}) {
  useAppStore((x) => x.dataVersion); // similar tickets come from the live list
  const fields = fieldsFor(s);
  const asks = (key: string) => fields.some((f) => f.key === key);
  const missing = s.category ? essentialMissing(s) : [];
  const needs = (key: string) => missing.some((f) => f.key === key);
  // Names are what the owner misses most, so they are asked in the open, not in the folded details.
  const people = fields.filter((f) => NAME_KEYS.has(f.key));
  const extra = fields.filter((f) => !isSpecial(f.key) && !NAME_KEYS.has(f.key));
  const answered = extra.filter((f) => (s.details?.[f.key] ?? "").trim()).length;
  const similar = similarOpenTickets(s);
  const type = issueTypeFor(s.category, s.subcategory);
  const others = s.suggestions
    .map((x) => issueTypeFor(x.category, x.subcategory))
    .filter((t, i, all): t is NonNullable<typeof t> => !!t && t.id !== type?.id && all.findIndex((y) => y?.id === t.id) === i)
    .slice(0, 3);
  // An emergency is filed with gaps; they are listed on the ticket.
  const urgent = s.priority === "P0" && !!s.category && missing.length > 0;
  const ready = !!s.category && s.text.trim().length >= 8 && (missing.length === 0 || urgent);
  const blocking = !s.category ? ["the type"] : s.text.trim().length < 8 ? ["what happened"] : missing.map((f) => f.label.toLowerCase());

  return (
    <div className="space-y-5">
      <Field label="What happened" htmlFor="report-what">
        {s.summary && <p className="whitespace-pre-line rounded-lg bg-muted/40 px-3 py-2 text-[12.5px] leading-relaxed">{s.summary}</p>}
        <textarea
          id="report-what" value={s.text} rows={s.summary ? 2 : 4} maxLength={12000} onChange={(e) => patch({ text: e.target.value })}
          className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-[13px] leading-relaxed focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/15"
        />
      </Field>

      <Field label="Type" htmlFor="report-type" required={!s.category}>
        <IssueTypePicker id="report-type" category={s.category} subcategory={s.subcategory} onChange={(c, sub) => patch(chooseIssueType(s, c, sub))} />
        {notice && <p className="flex items-center gap-1.5 text-[11.5px] text-amber-700 dark:text-amber-400" role="status"><AlertTriangle className="h-3 w-3 shrink-0" />{notice}</p>}
        {others.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] text-muted-foreground">{type ? "Or" : "Is it"}</span>
            {others.map((t) => (
              <button key={t.id} type="button" className={chip(false)} onClick={() => patch(chooseIssueType(s, t.category, t.subcategory))}>{t.label}</button>
            ))}
          </div>
        )}
      </Field>

      <Field label="Studio" required={needs("studio")}>
        <div className="flex flex-wrap gap-1.5">
          {STUDIOS.map((x) => (
            <button key={x.code} type="button" aria-pressed={s.studioCode === x.code} className={chip(s.studioCode === x.code)}
              onClick={() => patch({ studioCode: s.studioCode === x.code ? null : x.code, area: null })}>
              {x.name.split(",")[0]}
            </button>
          ))}
        </div>
        {s.studioCode && asks("area") && roomsFor(s.studioCode).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] text-muted-foreground">Where?</span>
            {roomsFor(s.studioCode).map((r) => (
              <button key={r} type="button" aria-pressed={s.area === r} className={chip(s.area === r)} onClick={() => patch({ area: s.area === r ? null : r })}>{r}</button>
            ))}
          </div>
        )}
      </Field>

      <Field label="When" required={needs("when")}>
        <div className="flex flex-wrap items-center gap-1.5">
          {WHEN_CHIPS.map((w) => (
            <button key={w} type="button" aria-pressed={s.when === w} className={chip(s.when === w)} onClick={() => patch({ when: s.when === w ? null : w })}>{w}</button>
          ))}
          <input
            type="date" aria-label="Date it happened" max={istDate()}
            onChange={(e) => e.target.value && patch({ when: new Date(e.target.value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) })}
            className="h-7 rounded-full border border-border bg-background px-2.5 text-[11.5px]"
          />
          {s.when && !(WHEN_CHIPS as readonly string[]).includes(s.when) && <span className="text-[12px] font-medium text-primary">{s.when}</span>}
        </div>
      </Field>

      {(asks("member") || s.member || s.clientNameHint) && (
        <Field label="Member" required={needs("member")} note="if someone is affected">
          {s.member ? (
            <PickedName name={s.member.name} onClear={() => patch({ member: null, memberSnapshot: null })} />
          ) : (
            <>
              <MomenceSearchField compact type="momence_member" placeholder={s.clientNameHint ? `Search “${s.clientNameHint}” in Momence` : "Name, phone or email"} onSelect={(e) => e.id && patch({ member: { id: e.id, name: e.name } })} />
              {needs("member") && (
                <button type="button" className="text-[11.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => patch({ details: { ...(s.details ?? {}), member: "Not known" } })}>
                  I don&apos;t know who it was
                </button>
              )}
            </>
          )}
        </Field>
      )}

      {(asks("session") || s.session) && (
        <Field label="Class" note="optional; fills in the time and trainer">
          {s.session ? (
            <PickedName name={[s.session.name, s.session.subtitle].filter(Boolean).join(" · ")} onClear={() => patch({ session: null })} />
          ) : (
            <MomenceSearchField
              compact type="momence_session" sessionTypes={s.subcategory === "Hosted Class Feedback" ? ["private", "fitness"] : undefined}
              onSelect={(e) => e.id && patch(sessionPatch(s, e))}
            />
          )}
        </Field>
      )}

      {asks("trainer") && (
        <Field label="Trainer" required={needs("trainer")}>
          {s.trainer ? (
            <PickedName name={s.trainer.name} onClear={() => patch({ trainer: null })} />
          ) : (
            <>
              {s.trainerNameHint && <button type="button" className={chip(false)} onClick={() => patch({ trainer: { id: s.trainerNameHint!, name: s.trainerNameHint! } })}>Use {s.trainerNameHint}</button>}
              <MomenceSearchField compact type="momence_trainer" onSelect={(e) => e.id && patch({ trainer: { id: e.id, name: e.name } })} />
            </>
          )}
        </Field>
      )}

      {people.length > 0 && (
        <div className="divide-y divide-border/50 rounded-xl border border-border px-3.5 py-1" role="group" aria-label="Who raised it">
          {people.map((f) => (
            <DetailRow key={f.key} field={{ ...f, required: false }} value={s.details?.[f.key] ?? ""} onChange={(v) => patch({ details: { ...(s.details ?? {}), [f.key]: v } })} />
          ))}
        </div>
      )}

      <Field label="How urgent" note={s.prioritySuggested ? "suggested by IRIS" : undefined}>
        <div className="flex flex-wrap gap-1.5">
          {(["P0", "P1", "P2", "P3"] as const).map((p) => (
            <button key={p} type="button" aria-pressed={s.priority === p} title={PRIORITY_CONFIG[p].description} onClick={() => patch({ priority: p, prioritySuggested: false })}
              className={cn("inline-flex h-7 items-center rounded-full border px-3 text-[11.5px] transition-colors", s.priority === p ? cn(PRIORITY_CONFIG[p].bg, PRIORITY_CONFIG[p].text, "border-current font-semibold") : "border-border bg-background hover:border-primary/50")}>
              {PRIORITY_CONFIG[p].label}
            </button>
          ))}
        </div>
      </Field>

      {extra.length > 0 && (
        <details className="group rounded-xl border border-border">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-[12.5px] font-medium [&::-webkit-details-marker]:hidden">
            <ChevronDown className="h-3.5 w-3.5 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0" />
            Details that help the owner
            <span className="ml-auto text-[11px] font-normal text-muted-foreground">optional · {answered} of {extra.length} filled in</span>
          </summary>
          <div className="divide-y divide-border/50 border-t border-border px-3.5 py-2">
            {extra.map((f) => (
              <DetailRow key={f.key} field={{ ...f, required: false }} value={s.details?.[f.key] ?? ""} onChange={(v) => patch({ details: { ...(s.details ?? {}), [f.key]: v } })} />
            ))}
          </div>
        </details>
      )}

      <Field label="Photos or files" note="up to 6 files, 4 MB each">
        <AttachmentField files={files} onFiles={onFiles} />
      </Field>

      {similar.length > 0 && (
        <section aria-label="Similar open tickets" className="rounded-xl border border-amber-500/35 bg-amber-500/[0.06] p-3.5">
          <h2 className="text-[12.5px] font-semibold">Already reported?</h2>
          <ul className="mt-1.5 space-y-2">
            {similar.map((t) => (
              <li key={t.id} className="flex items-center gap-3 text-[12.5px]">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{t.title}</div>
                  <div className="text-[11px] text-muted-foreground">{t.ticketId} · reported {formatRelativeTime(t.createdAt)}</div>
                </div>
                <Button type="button" variant="outline" size="sm" className="h-7 shrink-0 text-[11.5px]" disabled={filing || s.text.trim().length < 8} onClick={() => onAddTo(t)}>Add to this ticket</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Outcome s={s} preview={preview} />

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button type="button" variant="ghost" className="h-9 text-[12.5px]" onClick={onBack} disabled={filing}>Start over from the text</Button>
        <div className="ml-auto flex items-center gap-3">
          {blocking.length > 0 && !(ready && !urgent) && (
            <span className="text-[11.5px] text-muted-foreground" role="status">{urgent ? "Still missing" : "Needs"} {blocking.join(", ")}</span>
          )}
          <Button type="button" data-tour="report-file" className="h-9 text-[13px]" variant={urgent ? "destructive" : "default"} disabled={!ready || filing} onClick={onFile}>
            {filing ? "Filing…" : urgent ? "File urgent report" : "File report"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function PickedName({ name, onClear }: { name: string; onClear: () => void }) {
  return (
    <div className="flex h-9 items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 text-[12.5px]">
      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
      <span className="truncate font-medium">{name}</span>
      <button type="button" aria-label={`Change ${name}`} className="ml-auto text-muted-foreground hover:text-foreground" onClick={onClear}><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}

/** Who gets it and by when, from the server's own routing. */
function Outcome({ s, preview }: { s: IntakeState; preview: { loading: boolean; failed: boolean } }) {
  const r = s.routing;
  if (!s.category) return null;
  if (!r) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-border px-3.5 py-3 text-[12.5px] text-muted-foreground" role="status">
        {preview.failed ? <><AlertTriangle className="h-3.5 w-3.5" /> Couldn&apos;t work out the owner just now. IRIS assigns one when you file.</> : "Working out who gets this…"}
      </p>
    );
  }
  return (
    <div className={cn("rounded-xl border border-primary/25 bg-primary/[0.04] px-3.5 py-3 text-[12.5px] transition-opacity", preview.loading && "opacity-60")} aria-live="polite">
      <div className="flex items-center gap-2">
        <UserRound className="h-3.5 w-3.5 text-primary" />
        <span>Goes to <strong className="font-semibold">{r.owner?.name ?? r.departmentName ?? "the team"}</strong>{r.owner && r.departmentName ? `, ${r.departmentName}` : ""}</span>
      </div>
      <div className="mt-1 flex items-center gap-2 text-muted-foreground">
        {r.infoOnly ? (
          <><Info className="h-3.5 w-3.5" /> For information only: the owners read it, and there is no deadline.</>
        ) : r.sla ? (
          <><CalendarClock className="h-3.5 w-3.5" /> Due {new Date(r.sla.slaResolutionTarget).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</>
        ) : null}
      </div>
    </div>
  );
}

function FiledCard({ filed, onAnother }: { filed: Filed; onAnother: () => void }) {
  return (
    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] p-5" role="status">
      <div className="flex items-center gap-2 text-[15px] font-semibold">
        <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600" />
        {filed.added ? `Added to ${filed.ticketId}` : `Filed as ${filed.ticketId}`}
      </div>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {filed.added
          ? "The owners have been told it happened again."
          : filed.infoOnly
            ? "Shared with the owners for information. There is nothing more to do."
            : filed.owner
              ? `${filed.owner} has been told. You'll be notified when it changes.`
              : "The team has been told. You'll be notified when it changes."}
      </p>
      <div className="mt-4 flex gap-2">
        {filed.id && <Button size="sm" className="h-8 text-[12.5px]" onClick={() => useAppStore.getState().openTicket(filed.id!)}>Open ticket</Button>}
        <Button size="sm" variant="outline" className="h-8 text-[12.5px]" onClick={onAnother}>Report another</Button>
      </div>
    </div>
  );
}
