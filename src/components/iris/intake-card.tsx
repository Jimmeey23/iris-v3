"use client";

import * as React from "react";
import { ArrowUpRight, CheckCircle2, ClipboardList, Loader2, Pencil, Sparkles, User, Calendar, Users, X, ChevronDown } from "lucide-react";
import { DuplicatePrompt, joinTicket, useDuplicates } from "@/components/iris/duplicate-prompt";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MomenceSearchField } from "@/components/iris/momence-search-field";
import { TrainerAvatar } from "@/components/iris/trainer-photo";
import { useAppStore, type AgentTicketDraft, type IntakeState } from "@/lib/iris/store";
import { ownerOptions } from "@/lib/iris/owner-options";
import { STUDIOS, STUDIO_MAP, DEPT_MAP, DEPARTMENTS, EMPLOYEES, EMPLOYEE_MAP, PRIORITY_CONFIG } from "@/lib/iris/types";
import { matchStudio, roomsFor } from "@/lib/iris/aliases";
import type { MomenceEntity } from "@/components/iris/momence-search-field";
import { api } from "@/lib/iris/live-data";
import { slaPreview } from "@/lib/iris/sla-display";
import { istDate } from "@/lib/iris/when";
import { realMomenceId } from "@/lib/iris/momence-id";
import {
  buildRichDraft, memberLines, toMemberSnapshot, WHEN_CHIPS,
} from "@/lib/iris/intake-details";
import { fieldsFor, isSpecial, isVague, missingFields, UNKNOWN, type SpecField } from "@/lib/iris/intake-schema";

/** Which pickers and questions this report needs comes from the intake schema (one spec per subcategory). */
type Need = "required" | "optional";
/** Subcategories whose class picker searches Momence hosted / private sessions. */
const HOSTED_SUBS = new Set(["Hosted Class Feedback"]);

export const needsFor = (s: Pick<IntakeState, "category" | "subcategory" | "details" | "studioCode" | "when" | "aiFields">) => {
  const out: { member?: Need; session?: Need; trainer?: Need; studio?: Need; area?: Need; when?: Need } = {};
  for (const f of fieldsFor(s)) if (isSpecial(f.key)) out[f.key] = f.required ? "required" : "optional";
  return out;
};

export function missingRequired(s: IntakeState) {
  if (!s.category) return ["category"];
  return missingFields(s).map((f) => f.label.toLowerCase());
}

/** Build the ticket draft from the form - deterministic, no AI. */
const OWNER_SOURCE = {
  policy: "Standing ownership rule",
  ai: "Suggested by IRIS from skills and studio",
  workload: "Lightest workload in the department",
  head: "Department head",
} as const;

export function draftFromIntake(s: IntakeState): AgentTicketDraft {
  const { draft } = buildRichDraft(s, useAppStore.getState().currentUser);
  // P0 is never held up by missing answers; they are listed in the ticket instead.
  const needs = s.priority === "P0" ? [] : missingRequired(s);
  return needs.length ? { ...draft, needs } : draft;
}

/** One look for every text box, select and search in the card. */
const control =
  "h-9 w-full px-3 text-[12.5px] rounded-lg border border-input bg-background shadow-xs transition-colors placeholder:text-muted-foreground/70 hover:border-foreground/20 focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/20 disabled:opacity-50 disabled:cursor-not-allowed";
const select = cn(control, "appearance-none pr-8 cursor-pointer");

/** Native select with a quiet custom arrow (the browser's default one is huge in Safari/Chrome). */
function Sel({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative min-w-0">
      <select {...props} className={cn(select, className)}>{children}</select>
      <ChevronDown className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
    </div>
  );
}

function Row({ label, need, done, children }: { label: string; need?: Need; done?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[132px_minmax(0,1fr)] gap-x-3 gap-y-1 items-start py-1">
      <div className="text-[11.5px] font-medium text-foreground/70 sm:pt-1.5 flex items-start gap-1.5 leading-snug">
        <span
          className={cn(
            "mt-[5px] w-1.5 h-1.5 rounded-full shrink-0",
            done ? "bg-emerald-500" : need === "required" ? "bg-rose-500" : "bg-border",
          )}
          title={done ? "Answered" : need === "required" ? "Required" : "Optional"}
        />
        <span>{label}</span>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Small heading that splits the form into readable blocks. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border/70 bg-background/60 px-3.5 py-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">{title}</div>
      <div className="divide-y divide-border/50">{children}</div>
    </section>
  );
}

function Picked({ icon: Icon, text, sub, onClear, avatar }: { icon: React.ComponentType<{ className?: string }>; text: string; sub?: string; onClear: () => void; avatar?: React.ReactNode }) {
  return (
    <div className="h-9 flex items-center gap-2 px-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 text-[12.5px]">
      {avatar ?? <Icon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
      <span className="font-medium truncate">{text}</span>
      {sub && <span className="text-[10px] text-muted-foreground truncate">{sub}</span>}
      <button onClick={onClear} aria-label={`Change ${text}`} className="ml-auto text-muted-foreground hover:text-foreground shrink-0">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function IntakeCard({
  messageId,
  state,
  created,
  onCreate,
  onSubmit,
  onAskAi,
}: {
  messageId: string;
  state: IntakeState;
  created?: { id: string; ticketId: string };
  /** File it now. Resolves false when the ticket wasn't created. */
  onCreate: (draft: AgentTicketDraft, intakeMessageId: string) => Promise<boolean>;
  onSubmit: (draft: AgentTicketDraft, intakeMessageId: string) => void;
  onAskAi: (state: IntakeState) => void;
}) {
  const update = useAppStore((s) => s.updateAIMessage);
  // Always merge into the latest saved state, so async updates (member profile) don't clobber edits.
  const latest = () => useAppStore.getState().aiMessages.find((m) => m.id === messageId)?.intake ?? state;
  const set = (patch: Partial<IntakeState>) => update(messageId, { intake: { ...latest(), ...patch } });
  /** Pick a class and fill what the session already knows: name, date, time, trainer, location, studio, headcount. */
  const pickSession = (e: MomenceEntity) => {
    const cur = latest();
    const x = e.session;
    const patch: Partial<IntakeState> = {
      session: { id: e.id, name: e.name, subtitle: e.subtitle, startsAt: x?.startsAt, teacher: x?.teacher ?? null, location: x?.location ?? null },
    };
    if (x) {
      const d = new Date(x.startsAt);
      const ok = !isNaN(+d);
      const ymd = ok ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
      const time = ok ? d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) + (x.durationMins ? ` (${x.durationMins} min)` : "") : "";
      if (ok) patch.when = d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
      if (x.teacher) patch.trainer = { id: x.teacher, name: x.teacher };
      const studio = x.location ? matchStudio(x.location) : null;
      if (studio) patch.studioCode = studio;
      const filled: Record<string, string> = { eventName: e.name };
      if (ymd) filled.eventDate = ymd;
      if (time) filled.eventTime = time;
      if (x.location) filled.classLocation = x.location;
      if (x.booked) filled.headcount = String(x.booked);
      // Session facts win over earlier guesses; typed answers to other fields are kept.
      patch.details = { ...(cur.details ?? {}), ...filled };
    }
    set(patch);
  };
  const setDetail = (key: string, value: string) => set({ details: { ...(latest().details ?? {}), [key]: value } });
  const [loadingMember, setLoadingMember] = React.useState(false);
  const pickMember = async (id: string, name: string) => {
    set({ member: { id, name }, memberSnapshot: null });
    if (!realMomenceId(id)) return; // typed by hand: there is no profile to load
    setLoadingMember(true);
    try {
      const d = await api<Parameters<typeof toMemberSnapshot>[2]>(`/api/momence/members/${encodeURIComponent(id)}`);
      if (latest().member?.id === id) set({ memberSnapshot: toMemberSnapshot(id, name, d) });
    } catch {
      /* profile is a nice-to-have; the ticket still links the member id */
    } finally {
      setLoadingMember(false);
    }
  };
  const detailFields = fieldsFor(state).filter((f) => !isSpecial(f.key));
  const cat = state.taxonomy.find((c) => c.category === state.category);
  const needs = needsFor(state);
  const missing = missingRequired(state);
  // P0 never waits on paperwork: it can be filed with gaps, which are listed in the ticket.
  const urgentBypass = state.priority === "P0" && !!state.category && missing.length > 0;
  const locked = state.done;

  const chooseCategory = (category: string, subcategory: string | null = null) => {
    const c = state.taxonomy.find((x) => x.category === category);
    const sub = subcategory ? c?.subcategories.find((s) => s.name === subcategory) : undefined;
    set({
      category,
      subcategory: sub?.name ?? null,
      department: sub?.department ?? c?.department ?? null,
      priority: state.prioritySuggested ? sub?.priority ?? state.priority : state.priority,
      routing: null,
    });
  };

  // Questions still open when the card appeared stay on screen while they are being answered;
  // hiding a box after its first letter would make it impossible to type in.
  const missingNow = state.category ? missingFields(state) : [];
  const askKey = `${state.category}|${state.subcategory}`;
  const [asked, setAsked] = React.useState<{ key: string; fields: string[] }>({ key: askKey, fields: [] });
  const known = asked.key === askKey ? asked.fields : [];
  const fresh = missingNow.map((f) => f.key).filter((k) => !known.includes(k));
  if (fresh.length || asked.key !== askKey) setAsked({ key: askKey, fields: [...known, ...fresh] });
  const [editing, setEditing] = React.useState(false);
  const [creating, setCreating] = React.useState(false);

  const text = `${state.summary ?? ""} ${state.text}`.trim();
  const matches = useDuplicates(
    // A critical report always gets its own ticket: a note on a slower one could be missed.
    locked || created || state.notDuplicate || state.priority === "P0" || !state.category
      ? null
      : {
          text, title: state.title, category: state.category, subcategory: state.subcategory, studioCode: state.studioCode, area: state.area,
          memberId: realMomenceId(state.member?.id) ?? null, memberName: state.member?.name ?? state.clientNameHint,
        },
  );
  const join = async (t: Parameters<typeof joinTicket>[0]) => {
    const store = useAppStore.getState();
    const cur = latest();
    const note = [
      cur.summary?.trim() || cur.text.trim(),
      cur.when && `When: ${cur.when}`,
      cur.area && `Area: ${cur.area}`,
      (cur.member?.name ?? cur.clientNameHint) && `Member: ${cur.member?.name ?? cur.clientNameHint}`,
    ].filter(Boolean).join("\n");
    if (!(await joinTicket(t, note, store.pendingFiles))) return;
    store.setPendingFiles([]);
    set({ done: true, joined: { id: t.id, ticketId: t.ticketId } });
  };
  const create = async () => {
    setCreating(true);
    set({ done: true });
    const ok = await onCreate(draftFromIntake(latest()), messageId);
    if (!ok) set({ done: false });
    setCreating(false);
  };

  const rows: Record<string, React.ReactNode> = {
    studio: (
      <Row label="Studio" need={needs.studio} done={!!state.studioCode}>
            <div className="flex flex-wrap gap-1.5">
              {STUDIOS.map((s) => (
                <button
                  key={s.code}
                  onClick={() => set({ studioCode: state.studioCode === s.code ? null : s.code })}
                  className={chip(state.studioCode === s.code)}
                >
                  {s.name.split(",")[0]}
                </button>
              ))}
            </div>
          </Row>
    ),
    area: state.studioCode ? (
      <Row label="Area" need={needs.area} done={!!state.area}>
            <div className="flex flex-wrap gap-1.5">
              {roomsFor(state.studioCode).map((r) => (
                <button
                  key={r}
                  onClick={() => set({ area: state.area === r ? null : r })}
                  className={chip(state.area === r)}
                >
                  {r}
                </button>
              ))}
            </div>
          </Row>
    ) : null,
    member: (
      <Row label="Member" need={needs.member} done={!!state.member}>
            {state.member ? (
              <div className="space-y-1.5">
                <Picked icon={User} text={state.member.name} sub={realMomenceId(state.member.id) ?? "Not found in Momence"} onClear={() => set({ member: null, memberSnapshot: null })} />
                {loadingMember && !state.memberSnapshot && <div className="text-[10px] text-muted-foreground">Loading profile, memberships and visits…</div>}
                {state.memberSnapshot && (
                  <ul className="rounded-md border border-border bg-muted/30 p-2 space-y-0.5 text-[10.5px] text-muted-foreground">
                    {memberLines(state.memberSnapshot).slice(1).map((l, i) => <li key={i} className="truncate" title={l}>{l}</li>)}
                  </ul>
                )}
              </div>
            ) : (
              <>
                {state.clientNameHint && <div className="text-[10px] text-muted-foreground mb-1">You mentioned “{state.clientNameHint}” - pick the right person:</div>}
                <MomenceSearchField
                  compact
                  type="momence_member"
                  placeholder={state.clientNameHint ? `Search “${state.clientNameHint}” in Momence` : undefined}
                  onSelect={(e) => e.id && void pickMember(e.id, e.name)}
                />
              </>
            )}
          </Row>
    ),
    trainer: (
      <Row label="Trainer" need={needs.trainer} done={!!state.trainer}>
            {state.trainer ? (
              <Picked icon={Users} avatar={<TrainerAvatar name={state.trainer.name} size={22} />} text={state.trainer.name} onClear={() => set({ trainer: null })} />
            ) : (
              <>
                {state.trainerNameHint && (
                  <button
                    onClick={() => set({ trainer: { id: state.trainerNameHint!, name: state.trainerNameHint! } })}
                    className="mb-1.5 px-2.5 py-1 rounded-full border border-primary/40 bg-primary/5 text-[11px] text-primary"
                  >
                    Use {state.trainerNameHint}
                  </button>
                )}
                <MomenceSearchField compact type="momence_trainer" onSelect={(e) => e.id && set({ trainer: { id: e.id, name: e.name } })} />
              </>
            )}
          </Row>
    ),
    session: (
      <Row label="Class" need={needs.session} done={!!state.session}>
            {state.session ? (
              <Picked icon={Calendar} text={state.session.name} sub={state.session.subtitle} onClear={() => set({ session: null })} />
            ) : (
              <MomenceSearchField
                  compact
                type="momence_session"
                sessionTypes={HOSTED_SUBS.has(state.subcategory ?? "") ? ["private", "fitness"] : undefined}
                placeholder={HOSTED_SUBS.has(state.subcategory ?? "") ? "Search hosted / private classes…" : state.classFormat ? `Search “${state.classFormat}” classes` : undefined}
                onSelect={(e) => e.id && pickSession(e)}
              />
            )}
          </Row>
    ),
    when: (
      <Row label="When" need={needs.when} done={!!state.when}>
            <div className="flex flex-wrap items-center gap-1.5">
              {WHEN_CHIPS.map((w) => (
                <button
                  key={w}
                  onClick={() => set({ when: state.when === w ? null : w })}
                  className={chip(state.when === w)}
                >
                  {w}
                </button>
              ))}
              <input
                type="date"
                aria-label="Date it happened"
                max={istDate()}
                onChange={(e) => e.target.value && set({ when: new Date(e.target.value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) })}
                className="h-7 px-2.5 text-[11.5px] rounded-full border border-border bg-background hover:border-primary/50"
              />
              {state.when && !WHEN_CHIPS.includes(state.when as (typeof WHEN_CHIPS)[number]) && (
                <span className="text-[11px] font-medium text-primary">{state.when}</span>
              )}
            </div>
          </Row>
    ),
  };
  const special = (k: keyof typeof needs) => needs[k] && <React.Fragment key={k}>{rows[k]}</React.Fragment>;
  const categoryRow = (
    <Row label="Category" need="required" done={!!state.category}>
          <div className="grid grid-cols-2 gap-2">
            <div className="relative">
              <Sel value={state.category ?? ""} onChange={(e) => e.target.value && chooseCategory(e.target.value)}>
                <option value="">Choose category…</option>
                {state.taxonomy.map((c) => (
                  <option key={c.category} value={c.category}>{c.category}</option>
                ))}
              </Sel>
            </div>
            <Sel
             
              value={state.subcategory ?? ""}
              disabled={!cat}
              onChange={(e) => chooseCategory(state.category!, e.target.value || null)}
            >
              <option value="">{cat ? "Subcategory…" : "-"}</option>
              {cat?.subcategories.map((s) => (
                <option key={s.name} value={s.name}>{s.name}</option>
              ))}
            </Sel>
          </div>
        </Row>
  );
  const gaps = fieldsFor(state).filter((f) => known.includes(f.key) || fresh.includes(f.key));

  const people = fieldsFor(state).filter((f) => !f.required && ["member", "trainer", "reportedBy"].includes(f.key) && !gaps.some((g) => g.key === f.key));

  const draft = state.category ? buildRichDraft(state, useAppStore.getState().currentUser) : null;
  const facts: Array<[string, string | null | undefined]> = [
    ["Type", state.subcategory ?? state.category],
    ["Where", [state.studioCode && STUDIO_MAP[state.studioCode]?.name.split(",")[0], state.area].filter(Boolean).join(", ")],
    ["Member", state.member?.name ?? state.clientNameHint],
    ["Trainer", state.trainer?.name ?? state.trainerNameHint],
    ["Class", state.session?.name],
    ["Raised by", state.details?.raisedByName !== UNKNOWN ? state.details?.raisedByName || state.details?.reportedBy : state.details?.reportedBy],
    ["When", state.when],
    ["Priority", PRIORITY_CONFIG[state.priority].label],
    ["Fix due", draft?.extras.expectedClosure],
    ["Goes to", draft?.extras.owner?.name ?? (state.department ? DEPT_MAP[state.department]?.name : null)],
  ];

  const finished = created ?? state.joined;
  if (finished) {
    return (
      <div className="px-4 py-3.5 flex items-center gap-2 flex-wrap">
        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <span className="text-[13px] font-medium">{created ? `Ticket ${finished.ticketId} created` : `Your note was added to ${finished.ticketId}`}</span>
        <Button size="sm" variant="outline" className="ml-auto h-8 text-[12px]" onClick={() => useAppStore.getState().openTicket(finished.id)}>
          Open ticket<ArrowUpRight className="w-3.5 h-3.5 ml-1" />
        </Button>
      </div>
    );
  }

  return (
    <div>
      <div className={cn("p-3 sm:p-4 space-y-3", locked && "opacity-60 pointer-events-none")}>
        {state.category && (
          <section>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <ClipboardList className="w-4 h-4" />
              </div>
              <h3 className="text-[15px] font-semibold leading-snug flex-1 min-w-0 pt-1">{draft?.draft.title}</h3>
              <Button size="sm" variant="ghost" className="h-8 text-[12px] shrink-0" aria-expanded={editing} onClick={() => setEditing(!editing)}>
                {editing ? "Done editing" : <><Pencil className="w-3.5 h-3.5 mr-1" />Edit</>}
              </Button>
            </div>
            <dl className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
              {facts.filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-[11px] text-muted-foreground">{k}</dt>
                  <dd className="text-[13px] font-medium leading-snug break-words">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <DuplicatePrompt matches={matches} onJoin={join} onDismiss={() => set({ notDuplicate: true })} />

        {!state.category && (
          <Section title="What kind of issue is it?">
            {state.suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 py-1.5">
                {state.suggestions.slice(0, 4).map((s) => (
                  <button key={`${s.category}|${s.subcategory}`} onClick={() => chooseCategory(s.category, s.subcategory)} className={chip(false)}>
                    {s.subcategory ?? s.category}
                  </button>
                ))}
              </div>
            )}
            {categoryRow}
          </Section>
        )}

        {state.category && !editing && gaps.length > 0 && (
          <Section title={missing.length ? `Just ${missing.length === 1 ? "one thing" : `${missing.length} things`} left` : "All answered"}>
            {gaps.map((f) =>
              isSpecial(f.key) ? <React.Fragment key={f.key}>{rows[f.key]}</React.Fragment>
                : <DetailRow key={f.key} field={f} value={state.details?.[f.key] ?? ""} onChange={(v) => setDetail(f.key, v)} />,
            )}
          </Section>
        )}

        {/* Names are what the person fixing it misses most, so they are offered without a tap on Edit. */}
        {state.category && !editing && people.length > 0 && (
          <Section title="Add if you know">
            {people.map((f) =>
              isSpecial(f.key) ? <React.Fragment key={f.key}>{rows[f.key]}</React.Fragment>
                : <DetailRow key={f.key} field={f} value={state.details?.[f.key] ?? ""} onChange={(v) => setDetail(f.key, v)} />,
            )}
          </Section>
        )}

        {state.category && editing && (
          <>
            <Section title="What it is">
              <Row label="Title" done={!!state.title}>
                <input value={state.title ?? ""} placeholder={draft?.draft.title} maxLength={200} aria-label="Ticket title" onChange={(e) => set({ title: e.target.value || null })} className={control} />
              </Row>
              {categoryRow}
            </Section>
            <Section title="Where, who and when">
              {(needs.studio || state.studioCode) && rows.studio}
              {rows.area}
              {special("member")}
              {special("trainer")}
              {special("session")}
              {special("when")}
            </Section>
            {detailFields.length > 0 && (
              <Section title="What happened">
                {detailFields.map((f) => (
                  <DetailRow key={f.key} field={f} value={state.details?.[f.key] ?? ""} onChange={(v) => setDetail(f.key, v)} />
                ))}
              </Section>
            )}
            <Section title="Priority and owner">
              <Row label="Priority">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["P0", "P1", "P2", "P3"] as const).map((p) => (
              <button
                key={p}
                onClick={() => set({ priority: p, prioritySuggested: false })}
                title={PRIORITY_CONFIG[p].description}
                className={cn(
                  "h-7 px-3 inline-flex items-center rounded-full border text-[11.5px] transition-colors",
                  state.priority === p ? cn(PRIORITY_CONFIG[p].bg, PRIORITY_CONFIG[p].text, "border-current font-semibold") : "border-border bg-background hover:border-primary/50",
                )}
              >
                {PRIORITY_CONFIG[p].label}
              </button>
            ))}
            {state.prioritySuggested && <span className="text-[10px] text-muted-foreground">suggested from similar tickets</span>}
          </div>
        </Row>
              {(state.department || state.manualRouting) && (
                <RoutingRow state={state} locked={locked} onChange={(manualRouting) => set({ manualRouting })} />
              )}
            </Section>
          </>
        )}
      </div>

      <div className="px-4 py-3 border-t border-border flex flex-wrap items-center gap-2">
        {state.done ? (
          <span className="text-[12px] text-muted-foreground flex items-center gap-1.5">
            {creating ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Creating the ticket…</> : <><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />Full draft is below</>}
          </span>
        ) : (
          <>
            <button type="button" className="text-[12px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1" onClick={() => onAskAi(state)} title="Checks Momence, past tickets and staff workload, then drafts">
              <Sparkles className="w-3.5 h-3.5" />Investigate with AI
            </button>
            {urgentBypass && <span className="text-[12px] text-rose-600 dark:text-rose-400">Urgent: you can file now and add the rest later.</span>}
            <div className="ml-auto flex items-center gap-2">
              {state.category && (
                <Button size="sm" variant="ghost" className="h-9 text-[12px]" onClick={() => { set({ done: true }); onSubmit(draftFromIntake(state), messageId); }}>
                  See full draft
                </Button>
              )}
              <Button size="sm" className="h-9 px-4 text-[13px]" disabled={missing.length > 0 && !urgentBypass} variant={urgentBypass ? "destructive" : "default"} onClick={() => void create()}>
                {missing.length > 0 && !urgentBypass ? `Answer ${missing.length} more to create` : urgentBypass ? "File urgent ticket" : "Create ticket"}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const chip = (on: boolean) =>
  cn(
    "h-7 px-3 inline-flex items-center rounded-full border text-[11.5px] transition-colors",
    on ? "border-primary bg-primary text-primary-foreground font-medium shadow-xs" : "border-border bg-background hover:border-primary/50 hover:bg-primary/5",
  );

/** One schema question, rendered by its kind. "Don't know" always counts as an answer. */
function DetailRow({ field: f, value: v, onChange }: { field: SpecField; value: string; onChange: (v: string) => void }) {
  const unknown = v === UNKNOWN;
  const vague = Boolean(f.mustKnow && v.trim() && isVague(v));
  const dontKnow = f.mustKnow ? null : (
    <button
      onClick={() => onChange(unknown ? "" : UNKNOWN)}
      title="Counts as answered"
      className={cn(
        "h-7 px-2.5 inline-flex items-center rounded-full border border-dashed text-[11px] shrink-0 transition-colors",
        unknown ? "border-foreground/40 bg-muted text-foreground font-medium" : "border-border text-muted-foreground hover:text-foreground hover:border-foreground/30",
      )}
    >
      {UNKNOWN}
    </button>
  );
  const options = f.kind === "yesno" ? ["Yes", "No"] : f.options;
  return (
    <Row label={f.label} need={f.required ? "required" : "optional"} done={!!v.trim() && !vague}>
      {options ? (
        <div className="flex flex-wrap gap-1.5">
          {options.map((o) => (
            <button key={o} onClick={() => onChange(v === o ? "" : o)} className={chip(v === o)}>{o}</button>
          ))}
          {dontKnow}
        </div>
      ) : (
        <div className="flex items-start gap-2">
          {f.kind === "textarea" ? (
            <textarea
              value={unknown ? "" : v}
              onChange={(e) => onChange(e.target.value)}
              placeholder={f.placeholder ?? f.ask}
              rows={2}
              className={cn(control, "h-auto flex-1 min-w-0 py-2 leading-snug resize-none min-h-[60px] max-h-48 [field-sizing:content]")}
            />
          ) : (
            <input
              type={f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text"}
              value={unknown ? "" : v}
              onChange={(e) => onChange(e.target.value)}
              placeholder={f.placeholder ?? f.ask}
              className={cn(control, "flex-1 min-w-0")}
            />
          )}
          {dontKnow}
        </div>
      )}
      {f.mustKnow && f.required && (!v.trim() || vague) && (
        <p className="mt-1 text-[11.5px] text-amber-700 dark:text-amber-300">{options ? "Pick one to raise the ticket." : "Give names or a rough number to raise the ticket."}</p>
      )}
    </Row>
  );
}

/**
 * Where the ticket goes: IRIS's pick (routing rulebook, AI or keyword), with the
 * secondary teams, and pickers to change department and owner by hand.
 */
function RoutingRow({
  state,
  locked,
  onChange,
}: {
  state: IntakeState;
  locked: boolean;
  onChange: (m: IntakeState["manualRouting"]) => void;
}) {
  const r = state.routing;
  const manual = state.manualRouting ?? null;
  const aiDept = state.department;
  const aiOwner = r?.owner && r.departmentCode === state.department ? r.owner : null;
  const dept = manual?.departmentCode ?? aiDept;
  const ownerId = manual?.ownerId ?? (manual?.departmentCode ? null : aiOwner?.id ?? null);
  const changed = Boolean(manual && (manual.departmentCode || manual.ownerId));
  const others = (r?.departmentCodes ?? []).filter((c) => c !== dept && DEPT_MAP[c]);
  const { people, limited } = ownerOptions({
    category: state.category, studioCode: state.studioCode, description: state.text,
    collectedInfo: { _routing: { rule: r?.ruleId }, intake: { trainer: state.trainer ?? (state.trainerNameHint ? { name: state.trainerNameHint } : null) } },
  });
  const inDept = people.filter((e) => e.departmentCode === dept).sort((a, b) => a.name.localeCompare(b.name));
  const rest = people.filter((e) => e.departmentCode !== dept).sort((a, b) => a.name.localeCompare(b.name));
  const source = changed
    ? "Changed by you"
    : r?.decidedBy === "ai"
      ? "Picked by IRIS AI"
      : r?.ownershipRule
        ? "Standing routing rule"
        : aiOwner
          ? OWNER_SOURCE[aiOwner.source]
          : "IRIS suggestion";

  return (
    <Row label="Routing">
      <div className="space-y-1.5">
        <div className={cn("rounded-md border px-2.5 py-2 text-[11px]", changed ? "border-amber-500/40 bg-amber-500/5" : "border-primary/30 bg-primary/5")}>
          <div className="flex items-center gap-1.5 font-medium">
            <Sparkles className="w-3 h-3 text-primary shrink-0" />
            <span>{source}</span>
            {changed && !locked && (
              <button onClick={() => onChange(null)} className="ml-auto text-[10px] text-primary hover:underline">
                Use IRIS pick
              </button>
            )}
          </div>
          {!changed && (
            <div className="text-muted-foreground mt-0.5">
              {r?.ownershipRule ?? `Default team for ${state.subcategory ?? state.category ?? "this type"}. Change it below if it belongs elsewhere.`}
            </div>
          )}
          {others.length > 0 && (
            <div className="text-muted-foreground mt-0.5">
              Also sent to: <b className="text-foreground font-medium">{others.map((c) => DEPT_MAP[c]?.name ?? c).join(", ")}</b>
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="block space-y-1 text-[10.5px] font-medium text-muted-foreground">
            Department
            <Sel
             
              disabled={locked}
              value={dept ?? ""}
              onChange={(e) => onChange({ departmentCode: e.target.value || null, ownerId: null })}
            >
              {!dept && <option value="">Pick a department</option>}
              {DEPARTMENTS.map((d) => (
                <option key={d.code} value={d.code}>{d.name}</option>
              ))}
            </Sel>
          </label>
          <label className="block space-y-1 text-[10.5px] font-medium text-muted-foreground">
            Owner
            <Sel
             
              disabled={locked}
              value={ownerId ?? ""}
              onChange={(e) => onChange({ departmentCode: manual?.departmentCode ?? null, ownerId: e.target.value || null })}
            >
              <option value="">{limited ? "Auto (their reporting manager)" : "Auto (lightest workload)"}</option>
              <optgroup label={DEPT_MAP[dept ?? ""]?.name ?? "Department"}>
                {inDept.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}{e.id === aiOwner?.id ? " · IRIS pick" : ""}</option>
                ))}
              </optgroup>
              <optgroup label={limited ? "Admins" : "Other staff"}>
                {rest.map((e) => (
                  <option key={e.id} value={e.id}>{e.name} ({DEPT_MAP[e.departmentCode]?.name ?? e.departmentCode})</option>
                ))}
              </optgroup>
            </Sel>
          </label>
        </div>
        {limited && <div className="text-[11px] text-muted-foreground">{limited}</div>}
        {ownerId && EMPLOYEE_MAP[ownerId] && (
          <div className="text-[10px] text-muted-foreground">
            {EMPLOYEE_MAP[ownerId].name} · {EMPLOYEE_MAP[ownerId].role}
            {state.priority && PRIORITY_CONFIG[state.priority] && (
              <> · SLA: respond in {slaPreview(state.priority).response}, resolve in {slaPreview(state.priority).resolution}</>
            )}
          </div>
        )}
      </div>
    </Row>
  );
}
