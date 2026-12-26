"use client";

import * as React from "react";
import { toast } from "sonner";
import { useAppStore } from "@/lib/iris/store";
import type { KnowledgeArticle } from "@/lib/iris/knowledge-base-data";
import { KB_SECTIONS, readingMinutes, splitArticleBody, type ArticleSection } from "@/lib/iris/knowledge-base/compose";
import {
  articleGlance,
  articlePriority,
  parseBulletList,
  parseDiagnose,
  parseScripts,
  relatedArticles,
  splitCodes,
  stepsAsText,
} from "@/lib/iris/knowledge-base/reader";
import { KB_GENERAL_SUBCATEGORY } from "@/lib/iris/knowledge-base/groups";
import { kbCategoryLabel } from "@/lib/iris/knowledge-base/taxonomy";
import { TEMPLATE_MAP } from "@/lib/iris/templates";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  Edit2,
  Eye,
  FileText,
  Gauge,
  Layers,
  ListChecks,
  MessageSquareQuote,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Tag,
  ThumbsUp,
  Ticket,
  Timer,
  Trash2,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CodeLinkContext, CodeChip, type IconType, IconOf, categoryIcon, PriorityPill, Md } from "@/components/iris/views/knowledge-base/shared";

/** Plain text with known TPL-/KB- codes turned into links. */
function LinkedText({ text }: { text: string }) {
  const links = React.useContext(CodeLinkContext);
  return (
    <>
      {splitCodes(text, links.isKnown).map((piece, i) =>
        "code" in piece ? <CodeChip key={i} code={piece.code} /> : <React.Fragment key={i}>{piece.text}</React.Fragment>,
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Reader                                                              */
/* ------------------------------------------------------------------ */

/** Checklist progress per article for this session (survives leaving and reopening the guide). */
const CHECKLIST_PROGRESS = new Map<string, number[]>();

const GLANCE_ICONS: Array<[RegExp, IconType]> = [
  [/priority/i, Gauge],
  [/owner/i, UserRound],
  [/response|respond/i, Timer],
  [/resol/i, CheckCircle2],
];

export function ArticleReader({
  article,
  articles,
  canEdit,
  busy,
  backLabel,
  onBack,
  onOpenArticle,
  onTag,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  article: KnowledgeArticle;
  articles: KnowledgeArticle[];
  canEdit: boolean;
  busy: boolean;
  backLabel: string;
  onBack: () => void;
  onOpenArticle: (id: string) => void;
  onTag: (tag: string) => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const sections = React.useMemo(() => splitArticleBody(article.body), [article.body]);
  const glance = React.useMemo(() => articleGlance(article), [article]);
  const priority = React.useMemo(() => articlePriority(article), [article]);
  const related = React.useMemo(() => relatedArticles(article, articles), [article, articles]);

  const intro = sections.filter((s) => !s.heading && s.markdown);
  const firstFive = sections.find((s) => s.kind === "firstFive");
  const rest = sections.filter((s) => s.heading && s.kind !== "glance" && s.kind !== "firstFive");
  const dos = rest.find((s) => s.kind === "dos");
  const donts = rest.find((s) => s.kind === "donts");
  // Do / Don't sit side by side, at the position of whichever comes first.
  const pairAnchor = dos && donts ? (rest.indexOf(dos) < rest.indexOf(donts) ? dos : donts) : (dos ?? donts);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Button variant="ghost" size="sm" className="h-7 px-2 -ml-2 text-[12px]" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1" />
          {backLabel}
        </Button>
        {canEdit && (
          <div className="flex items-center gap-1.5">
            <Button variant="outline" className="h-8 text-[12px]" onClick={onEdit}>
              <Edit2 className="w-3 h-3 mr-1.5" />
              Edit
            </Button>
            <Button variant="outline" className="h-8 text-[12px]" disabled={busy} onClick={onDuplicate}>
              <Copy className="w-3 h-3 mr-1.5" />
              Duplicate
            </Button>
            <Button
              variant="ghost"
              className="h-8 text-[12px] text-rose-500 hover:text-rose-600 hover:bg-rose-500/10"
              disabled={busy}
              onClick={onDelete}
            >
              <Trash2 className="w-3 h-3 mr-1.5" />
              Delete
            </Button>
          </div>
        )}
      </div>

      <header className="space-y-2.5">
        <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
          <span className="font-mono">{article.id}</span>
          <Badge variant="outline" className="text-[10px] h-5 px-1.5 gap-1">
            <IconOf icon={categoryIcon(article.category)} className="w-2.5 h-2.5" />
            {kbCategoryLabel(article.category)}
            <ChevronRight className="w-2.5 h-2.5 opacity-60" />
            {article.subcategory ?? KB_GENERAL_SUBCATEGORY}
          </Badge>
          {priority && <PriorityPill priority={priority} title={`Typical priority: ${priority}`} />}
          <span className="flex items-center gap-1">
            <ListChecks className="w-3 h-3" />
            {article.steps.length} steps
          </span>
          <span className="flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {readingMinutes(article)} min read
          </span>
        </div>
        <h1 className="text-[22px] font-semibold tracking-tight leading-tight">{article.title}</h1>
        {article.summary && <p className="text-[13px] text-muted-foreground leading-relaxed max-w-3xl">{article.summary}</p>}
      </header>

      {glance.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2" aria-label="At a glance">
          {glance.map(([label, value]) => {
            return (
              <div key={label} className="iris-card p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1 mb-1">
                  <IconOf icon={GLANCE_ICONS.find(([re]) => re.test(label))?.[1] ?? Layers} className="w-3 h-3" />
                  {label}
                </div>
                <div className="text-[12px] leading-snug text-foreground/90">
                  <Md inline text={value} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div className="space-y-5 min-w-0">
          {intro.map((s, i) => (
            <div key={`intro-${i}`} className="iris-card p-4 sm:p-5">
              <Md text={s.markdown} />
            </div>
          ))}

          {firstFive && <FirstFiveCard section={firstFive} />}

          {article.steps.length > 0 && <StepChecklist article={article} />}

          {rest.map((s, i) => {
            if (s === pairAnchor) {
              return (
                <div key={`dd-${i}`} className={cn("grid gap-3", dos && donts && "sm:grid-cols-2")}>
                  {dos && <DoDontCard section={dos} positive />}
                  {donts && <DoDontCard section={donts} positive={false} />}
                </div>
              );
            }
            if (s === dos || s === donts) return null; // rendered with its pair
            return <SectionCard key={`${s.heading}-${i}`} section={s} />;
          })}
        </div>

        <aside className="space-y-4 min-w-0" aria-label="Related actions">
          <RaiseTicketCard codes={article.relatedTemplates ?? []} />

          {article.escalation && (
            <Callout tone="amber" icon={ShieldAlert} title="When to escalate">
              <LinkedText text={article.escalation} />
            </Callout>
          )}
          {article.prevention && (
            <Callout tone="emerald" icon={ShieldCheck} title="Prevent it next time">
              <LinkedText text={article.prevention} />
            </Callout>
          )}

          {related.length > 0 && (
            <section className="iris-card p-4">
              <h2 className="text-[12px] font-semibold flex items-center gap-1.5 mb-2">
                <BookOpen className="w-3.5 h-3.5 text-muted-foreground" />
                Related guides
              </h2>
              <div className="space-y-1">
                {related.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onOpenArticle(r.id)}
                    className="w-full text-left rounded-md px-2 py-1.5 hover:bg-muted transition-colors group"
                  >
                    <div className="text-[10px] font-mono text-muted-foreground">{r.id}</div>
                    <div className="text-[12px] leading-snug group-hover:text-primary transition-colors">{r.title}</div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {article.tags && article.tags.length > 0 && (
            <section className="iris-card p-4">
              <h2 className="text-[12px] font-semibold flex items-center gap-1.5 mb-2">
                <Tag className="w-3.5 h-3.5 text-muted-foreground" />
                Tags
              </h2>
              <div className="flex flex-wrap gap-1">
                {article.tags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onTag(t)}
                    title={`Find guides tagged “${t}”`}
                    className="px-2 py-0.5 text-[10px] rounded-full bg-muted text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors"
                  >
                    {t}
                  </button>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function StepChecklist({ article }: { article: KnowledgeArticle }) {
  const progressKey = `${article.id}|${article.steps.join("\u0001")}`;
  const [done, setDone] = React.useState<ReadonlySet<number>>(() => new Set(CHECKLIST_PROGRESS.get(progressKey) ?? []));
  const steps = article.steps;
  const doneCount = steps.filter((_, i) => done.has(i)).length;
  const pct = steps.length ? Math.round((doneCount / steps.length) * 100) : 0;

  const save = (next: Set<number>) => {
    CHECKLIST_PROGRESS.set(progressKey, [...next]);
    setDone(next);
  };
  const toggle = (i: number) => {
    const next = new Set(done);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    save(next);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(stepsAsText(article));
      toast.success("Steps copied");
    } catch {
      toast.error("Couldn't copy - select the steps and copy them manually");
    }
  };

  return (
    <section className="iris-card p-4 sm:p-5" aria-label="Step-by-step">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <h2 className="text-[13px] font-semibold flex items-center gap-1.5">
            <ListChecks className="w-4 h-4 text-primary" />
            Step-by-step
          </h2>
          <p className="text-[11px] text-muted-foreground mt-0.5">Tick each step as you go - your progress is kept while IRIS is open.</p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={copy}>
            <Copy className="w-3 h-3 mr-1" />
            Copy steps
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={() => save(new Set())} disabled={doneCount === 0}>
            <RotateCcw className="w-3 h-3 mr-1" />
            Reset
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <div
          className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={doneCount}
          aria-label="Steps completed"
        >
          <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-[11px] tabular-nums text-muted-foreground" aria-live="polite">
          {doneCount}/{steps.length} done
        </span>
      </div>

      <ol className="space-y-1.5">
        {steps.map((step, i) => {
          const isDone = done.has(i);
          return (
            <li key={i}>
              <label
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-2.5 cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  isDone ? "bg-muted/40 border-border" : "border-border hover:border-primary/30",
                )}
              >
                <input type="checkbox" className="sr-only" checked={isDone} onChange={() => toggle(i)} />
                <span
                  aria-hidden
                  className={cn(
                    "mt-px w-5 h-5 rounded-md border flex items-center justify-center shrink-0 text-[10px] font-bold tabular-nums transition-colors",
                    isDone ? "bg-primary border-primary text-primary-foreground" : "border-border text-muted-foreground",
                  )}
                >
                  {isDone ? <Check className="w-3 h-3" /> : i + 1}
                </span>
                <span
                  className={cn(
                    "text-[12.5px] leading-relaxed flex-1",
                    isDone ? "text-muted-foreground line-through decoration-muted-foreground/40" : "text-foreground/90",
                  )}
                >
                  <LinkedText text={step} />
                </span>
              </label>
            </li>
          );
        })}
      </ol>

      {steps.length > 0 && doneCount === steps.length && (
        <div className="mt-3 text-[12px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5" />
          All steps done - run through “{KB_SECTIONS.closeOut}” before resolving the ticket.
        </div>
      )}
    </section>
  );
}

function FirstFiveCard({ section }: { section: ArticleSection }) {
  const items = parseBulletList(section.markdown);
  return (
    <section className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-4 sm:p-5" aria-label={section.heading}>
      <h2 className="text-[13px] font-semibold flex items-center gap-1.5 text-rose-700 dark:text-rose-300 mb-2.5">
        <Zap className="w-4 h-4" />
        {section.heading}
        <span className="text-[11px] font-normal text-rose-700/70 dark:text-rose-300/70">- do these before anything else</span>
      </h2>
      {items ? (
        <ol className="space-y-1.5">
          {items.map((item, i) => (
            <li key={i} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed">
              <span className="w-5 h-5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0 text-[10px] font-bold tabular-nums mt-px">
                {i + 1}
              </span>
              <span className="flex-1">
                <Md inline text={item} />
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <Md text={section.markdown} />
      )}
    </section>
  );
}

const SECTION_STYLE: Partial<Record<NonNullable<ArticleSection["kind"]>, { icon: IconType; color: string }>> = {
  diagnose: { icon: Stethoscope, color: "text-sky-500" },
  say: { icon: MessageSquareQuote, color: "text-violet-500" },
  closeOut: { icon: ClipboardCheck, color: "text-primary" },
};

function SectionCard({ section }: { section: ArticleSection }) {
  const style = (section.kind && SECTION_STYLE[section.kind]) || { icon: FileText, color: "text-muted-foreground" };
  const Icon = style.icon;
  let content: React.ReactNode = null;

  if (section.kind === "diagnose") {
    const pairs = parseDiagnose(section.markdown);
    if (pairs) {
      content = (
        <div className="rounded-lg border border-border divide-y divide-border">
          <div className="hidden sm:grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted/40 rounded-t-lg">
            <span>If you see</span>
            <span>Do this</span>
          </div>
          {pairs.map(([see, act], i) => (
            <div key={i} className="grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-1 sm:gap-4 px-3 py-2.5">
              <div className="text-[12px] font-semibold leading-snug flex items-start gap-1.5">
                <Eye className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
                <span>
                  <Md inline text={see} />
                </span>
              </div>
              <div className="text-[12px] leading-snug text-foreground/90 flex items-start gap-1.5">
                <ArrowRight className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                <span>
                  <Md inline text={act} />
                </span>
              </div>
            </div>
          ))}
        </div>
      );
    }
  } else if (section.kind === "say") {
    const scripts = parseScripts(section.markdown);
    if (scripts) {
      content = (
        <div className="space-y-2">
          {scripts.map(([moment, words], i) => (
            <ScriptCard key={i} moment={moment} words={words} />
          ))}
        </div>
      );
    }
  } else if (section.kind === "closeOut") {
    const items = parseBulletList(section.markdown);
    if (items) {
      content = (
        <ul className="space-y-1.5">
          {items.map((item, i) => (
            <li key={i} className="flex items-start gap-2 text-[12.5px] leading-relaxed">
              <ClipboardCheck className="w-3.5 h-3.5 text-primary shrink-0 mt-1" />
              <span className="flex-1">
                <Md inline text={item} />
              </span>
            </li>
          ))}
        </ul>
      );
    }
  }

  return (
    <section className="iris-card p-4 sm:p-5" aria-label={section.heading}>
      <h2 className="text-[13px] font-semibold flex items-center gap-1.5 mb-3">
        <Icon className={cn("w-4 h-4", style.color)} />
        {section.heading}
      </h2>
      {content ?? <Md text={section.markdown} />}
    </section>
  );
}

function ScriptCard({ moment, words }: { moment: string; words: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(words);
      toast.success("Script copied");
    } catch {
      toast.error("Couldn't copy the script");
    }
  };
  return (
    <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-3">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-300">
          <Md inline text={moment} />
        </span>
        <button
          type="button"
          onClick={copy}
          className="text-[10px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
          aria-label={`Copy script: ${moment}`}
        >
          <Copy className="w-3 h-3" />
          Copy
        </button>
      </div>
      <p className="text-[12.5px] leading-relaxed text-foreground/90">“{words}”</p>
    </div>
  );
}

function DoDontCard({ section, positive }: { section: ArticleSection; positive: boolean }) {
  const items = parseBulletList(section.markdown);
  const Icon = positive ? ThumbsUp : Ban;
  const ItemIcon = positive ? Check : X;
  return (
    <section
      className={cn("rounded-xl border p-4", positive ? "border-emerald-500/20 bg-emerald-500/5" : "border-rose-500/20 bg-rose-500/5")}
      aria-label={section.heading}
    >
      <h2
        className={cn(
          "text-[13px] font-semibold flex items-center gap-1.5 mb-2.5",
          positive ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300",
        )}
      >
        <Icon className="w-4 h-4" />
        {section.heading}
      </h2>
      {items ? (
        <ul className="space-y-1.5">
          {items.map((item, i) => (
            <li key={i} className="flex items-start gap-2 text-[12px] leading-relaxed">
              <ItemIcon className={cn("w-3.5 h-3.5 shrink-0 mt-0.5", positive ? "text-emerald-600" : "text-rose-600")} />
              <span className="flex-1">
                <Md inline text={item} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Md text={section.markdown} />
      )}
    </section>
  );
}

function RaiseTicketCard({ codes }: { codes: string[] }) {
  const openTemplate = useAppStore((st) => st.openTemplate);
  const setCurrentView = useAppStore((st) => st.setCurrentView);
  return (
    <section className="iris-card p-4">
      <h2 className="text-[12px] font-semibold flex items-center gap-1.5">
        <Ticket className="w-3.5 h-3.5 text-primary" />
        Raise a ticket
      </h2>
      <p className="text-[11px] text-muted-foreground mt-0.5 mb-3">Opens the preset ticket form for this situation, ready to fill in and submit.</p>
      {codes.length === 0 ? (
        <Button variant="outline" className="h-8 text-[12px] w-full" onClick={() => setCurrentView("templates")}>
          Browse ticket templates
        </Button>
      ) : (
        <div className="space-y-1.5">
          {codes.map((code) => {
            const t = TEMPLATE_MAP[code];
            if (!t) {
              return (
                <div key={code} className="rounded-lg border border-dashed border-border p-2.5 text-[11px] text-muted-foreground">
                  <span className="font-mono">{code}</span> - template no longer available
                </div>
              );
            }
            return (
              <button
                key={code}
                type="button"
                onClick={() => openTemplate(code)}
                className="w-full text-left rounded-lg border border-border p-2.5 hover:border-primary/40 hover:bg-primary/5 transition-colors group"
              >
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className="text-[10px] font-mono text-muted-foreground">{code}</span>
                  <PriorityPill priority={t.defaultPriority} title={`Default priority: ${t.defaultPriority}`} />
                  <ArrowRight className="ml-auto w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="text-[12px] font-medium leading-snug group-hover:text-primary transition-colors">{t.title}</div>
                <div className="text-[10px] text-muted-foreground mt-0.5 truncate">
                  {t.category}
                  {t.subcategory ? ` › ${t.subcategory}` : ""}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Callout({
  tone,
  icon: Icon,
  title,
  children,
}: {
  tone: "amber" | "emerald";
  icon: IconType;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("p-4 rounded-xl border", tone === "amber" ? "bg-amber-500/5 border-amber-500/20" : "bg-emerald-500/5 border-emerald-500/20")}>
      <h2
        className={cn(
          "text-[10px] font-semibold uppercase tracking-wider mb-1.5 flex items-center gap-1",
          tone === "amber" ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400",
        )}
      >
        <Icon className="w-3 h-3" />
        {title}
      </h2>
      <div className="text-[12px] text-foreground/90 leading-relaxed">{children}</div>
    </section>
  );
}
