"use client";

import * as React from "react";
import type { KnowledgeArticle } from "@/lib/iris/knowledge-base-data";
import { readingMinutes } from "@/lib/iris/knowledge-base/compose";
import { articlePriority, type ScoredArticle } from "@/lib/iris/knowledge-base/reader";
import { KB_GENERAL_SUBCATEGORY, type KnowledgeCategoryGroup, type KnowledgeSubcategoryGroup } from "@/lib/iris/knowledge-base/groups";
import { kbCategoryLabel, kbCategoryMeta, kbSubcategoryDescription } from "@/lib/iris/knowledge-base/taxonomy";
import { cn } from "@/lib/utils";
import { ACCENT_STYLES, PriorityMix, StepHeading, type AccentStyle } from "@/components/iris/drilldown";
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, Clock, FolderTree, ListChecks, Plus, ShieldAlert, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { IconOf, categoryIcon, PriorityPill, type IconType } from "@/components/iris/views/knowledge-base/shared";

/* ------------------------------------------------------------------ */
/* Drill-down steps                                                    */
/* ------------------------------------------------------------------ */

const categoryAccent = (category: string): AccentStyle => ACCENT_STYLES[kbCategoryMeta(category)?.accent ?? "slate"];

export function CategoryStep({
  groups,
  articles,
  onSelect,
}: {
  groups: KnowledgeCategoryGroup[];
  articles: KnowledgeArticle[];
  onSelect: (category: string) => void;
}) {
  const stats = React.useMemo(
    () => ({
      subcategories: groups.reduce((n, g) => n + g.subcategoryCount, 0),
      urgent: groups.reduce((n, g) => n + g.priorityCounts.P0 + g.priorityCounts.P1, 0),
      linked: new Set(articles.flatMap((a) => a.relatedTemplates ?? [])).size,
    }),
    [groups, articles],
  );
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <StatCard label="Guides" value={articles.length} icon={BookOpen} />
        <StatCard label="Sub-categories" value={stats.subcategories} icon={FolderTree} />
        <StatCard label="Urgent (P0/P1) guides" value={stats.urgent} icon={ShieldAlert} />
        <StatCard label="Linked ticket forms" value={stats.linked} icon={Ticket} />
      </div>
      <StepHeading n={1} title="Choose a category" subtitle="What is the situation about?" />
      {groups.length === 0 ? (
        <div className="text-center py-20 iris-card">
          <BookOpen className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <div className="text-[13px] font-medium">No guides yet</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
          {groups.map((g, i) => (
            <CategoryCard key={g.category} group={g} index={i} onSelect={() => onSelect(g.category)} />
          ))}
        </div>
      )}
    </>
  );
}

function CategoryCard({ group: g, index, onSelect }: { group: KnowledgeCategoryGroup; index: number; onSelect: () => void }) {
  const meta = kbCategoryMeta(g.category);
  const accent = categoryAccent(g.category);
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn("text-left iris-card p-4 transition-all hover:shadow-md group iris-fade-in-up relative overflow-hidden flex flex-col", accent.hover)}
      style={{ animationDelay: `${Math.min(index * 25, 300)}ms` }}
    >
      <span className={cn("absolute inset-x-0 top-0 h-0.5 opacity-70", accent.bar)} />
      <div className="flex items-start gap-3">
        <span className={cn("w-10 h-10 rounded-lg flex items-center justify-center shrink-0", accent.icon)}>
          <IconOf icon={categoryIcon(g.category)} className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold leading-snug group-hover:text-primary transition-colors">{meta?.label ?? g.category}</div>
          <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">{meta?.tagline ?? "Custom category"}</div>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground/50 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
      </div>
      <div className="flex items-center gap-2 mt-4 pt-3 border-t border-border/50 text-[11px] text-muted-foreground">
        <span className="tabular-nums">
          <span className="font-semibold text-foreground">{g.count}</span> {g.count === 1 ? "guide" : "guides"}
        </span>
        <span>·</span>
        <span className="tabular-nums">
          <span className="font-semibold text-foreground">{g.subcategoryCount}</span> sub-categories
        </span>
        <span className="ml-auto">
          <PriorityMix counts={{ P0: g.priorityCounts.P0, P1: g.priorityCounts.P1, P2: 0, P3: 0 }} />
        </span>
      </div>
    </button>
  );
}

export function SubcategoryStep({
  group,
  canEdit,
  onBack,
  onSelect,
  onNew,
}: {
  group: KnowledgeCategoryGroup;
  canEdit: boolean;
  onBack: () => void;
  onSelect: (subcategory: string) => void;
  onNew: (subcategory: string | null) => void;
}) {
  const meta = kbCategoryMeta(group.category);
  const accent = categoryAccent(group.category);
  const label = meta?.label ?? group.category;
  const present = new Set(group.subcategories.map((s) => s.subcategory));
  const emptyTaxonomySubs = canEdit ? (meta?.subcategories ?? []).filter((s) => !present.has(s.name)) : [];

  return (
    <div className="space-y-4">
      <div className="iris-card p-4 flex items-start gap-3 flex-wrap">
        <span className={cn("w-11 h-11 rounded-lg flex items-center justify-center shrink-0", accent.icon)}>
          <IconOf icon={categoryIcon(group.category)} className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-semibold">{label}</div>
          <p className="text-[12px] text-muted-foreground mt-0.5 max-w-3xl leading-relaxed">{meta?.description ?? "Guides in a custom category."}</p>
          <div className="flex items-center gap-3 mt-2 text-[11px] text-muted-foreground flex-wrap">
            <span>
              <span className="font-semibold text-foreground tabular-nums">{group.count}</span> guides
            </span>
            <span>
              <span className="font-semibold text-foreground tabular-nums">{group.subcategoryCount}</span> sub-categories
            </span>
            <span>
              <span className="font-semibold text-foreground tabular-nums">{group.steps}</span> action steps
            </span>
          </div>
        </div>
        <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1" />
          All categories
        </Button>
      </div>

      <StepHeading n={2} title="Choose a sub-category" subtitle={`Narrow down the ${label} situation.`}>
        {canEdit && (
          <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={() => onNew(null)}>
            <Plus className="w-3 h-3 mr-1" />
            New guide in {label}
          </Button>
        )}
      </StepHeading>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {group.subcategories.map((s, i) => (
          <SubcategoryCard key={s.key} group={s} index={i} accent={accent} onSelect={() => onSelect(s.subcategory)} />
        ))}
        {emptyTaxonomySubs.map((s) => (
          <button
            key={s.name}
            type="button"
            onClick={() => onNew(s.name)}
            className="text-left rounded-xl border border-dashed border-border p-4 hover:bg-muted/30 transition-colors"
          >
            <div className="text-[13px] font-semibold text-muted-foreground">{s.name}</div>
            <div className="text-[11px] text-muted-foreground mt-1">No guides yet - add the first one.</div>
          </button>
        ))}
      </div>
    </div>
  );
}

function SubcategoryCard({
  group: s,
  index,
  accent,
  onSelect,
}: {
  group: KnowledgeSubcategoryGroup;
  index: number;
  accent: AccentStyle;
  onSelect: () => void;
}) {
  const description = kbSubcategoryDescription(s.category, s.subcategory);
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn("text-left iris-card p-4 transition-all hover:shadow-md group iris-fade-in-up flex flex-col", accent.hover)}
      style={{ animationDelay: `${Math.min(index * 25, 300)}ms` }}
    >
      <div className="flex items-start gap-2">
        <FolderTree className={cn("w-4 h-4 mt-0.5 shrink-0", accent.text)} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-snug group-hover:text-primary transition-colors">{s.subcategory}</div>
          <div className="text-[11px] text-muted-foreground mt-1 leading-relaxed line-clamp-3">
            {description ?? (s.subcategory === KB_GENERAL_SUBCATEGORY ? "Guides without a sub-category." : "Custom sub-category.")}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground/50 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
      </div>
      <div className="flex items-center gap-2 mt-auto pt-3 text-[11px] text-muted-foreground">
        <span className="tabular-nums">
          <span className="font-semibold text-foreground">{s.count}</span> {s.count === 1 ? "guide" : "guides"}
        </span>
        <span className="ml-auto">
          <PriorityMix counts={s.priorityCounts} />
        </span>
      </div>
    </button>
  );
}

export function GuideStep({
  category,
  group,
  canEdit,
  onBack,
  onOpen,
  onNew,
}: {
  category: KnowledgeCategoryGroup;
  group: KnowledgeSubcategoryGroup;
  canEdit: boolean;
  onBack: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const accent = categoryAccent(category.category);
  const description = kbSubcategoryDescription(group.category, group.subcategory);
  const label = kbCategoryLabel(category.category);
  return (
    <div className="space-y-4">
      <div className="iris-card p-4 flex items-start gap-3 flex-wrap">
        <span className={cn("w-11 h-11 rounded-lg flex items-center justify-center shrink-0", accent.icon)}>
          <IconOf icon={categoryIcon(category.category)} className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] text-muted-foreground">{label}</div>
          <div className="text-[16px] font-semibold">{group.subcategory}</div>
          {description && <p className="text-[12px] text-muted-foreground mt-0.5 max-w-3xl leading-relaxed">{description}</p>}
        </div>
        <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1" />
          {label} sub-categories
        </Button>
      </div>

      <StepHeading
        n={3}
        title="Choose the guide"
        subtitle={`${group.count} ${group.count === 1 ? "guide" : "guides"}, most urgent first - open one to work through it.`}
      >
        {canEdit && (
          <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={onNew}>
            <Plus className="w-3 h-3 mr-1" />
            New guide here
          </Button>
        )}
      </StepHeading>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {group.articles.map((a) => (
          <ArticleCard key={a.id} article={a} onOpen={onOpen} showTaxonomy={false} />
        ))}
      </div>
    </div>
  );
}

export function SearchResults({
  results,
  query,
  onOpen,
  onClear,
}: {
  results: ScoredArticle[];
  query: string;
  onOpen: (id: string) => void;
  onClear: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="text-[11px] text-muted-foreground">
        <span className="font-semibold text-foreground">{results.length}</span> guide{results.length === 1 ? "" : "s"} match “{query}” across all
        categories, best match first
      </div>
      {results.length === 0 ? (
        <div className="text-center py-16 iris-card">
          <BookOpen className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <div className="text-[13px] text-muted-foreground">No guides match your search</div>
          <div className="text-[11px] text-muted-foreground mt-1">Try a symptom (“no hot water”), a template code (“TPL-034”) or browse the categories.</div>
          <Button variant="outline" className="h-8 text-[12px] mt-3" onClick={onClear}>
            Clear search
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {results.map((r) => (
            <ArticleCard key={r.article.id} article={r.article} onOpen={onOpen} showTaxonomy />
          ))}
        </div>
      )}
    </div>
  );
}

function ArticleCard({ article: a, onOpen, showTaxonomy }: { article: KnowledgeArticle; onOpen: (id: string) => void; showTaxonomy: boolean }) {
  const priority = articlePriority(a);
  const linked = (a.relatedTemplates ?? []).length;
  return (
    <button
      type="button"
      onClick={() => onOpen(a.id)}
      className="text-left iris-card p-4 hover:border-primary/30 transition-colors group flex flex-col"
    >
      <div className="flex items-start gap-2.5 mb-2 w-full">
        <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
          <IconOf icon={categoryIcon(a.category)} className="w-3.5 h-3.5 text-muted-foreground" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-mono text-muted-foreground">{a.id}</span>
            {priority && <PriorityPill priority={priority} title={`Typical priority: ${priority}`} />}
          </div>
          <div className="text-[13px] font-semibold leading-tight group-hover:text-primary transition-colors line-clamp-2">{a.title}</div>
        </div>
        <ArrowRight className="w-3.5 h-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
      </div>
      <div className="text-[11px] text-muted-foreground line-clamp-2 mb-3 leading-relaxed">
        {a.summary || <span className="italic">No summary</span>}
      </div>
      <div className="mt-auto flex items-center gap-x-3 gap-y-1 flex-wrap text-[10px] text-muted-foreground">
        {showTaxonomy && (
          <Badge variant="outline" className="text-[10px] h-auto min-h-4 px-1 py-0 font-normal whitespace-normal text-left">
            {kbCategoryLabel(a.category)} › {a.subcategory ?? KB_GENERAL_SUBCATEGORY}
          </Badge>
        )}
        <span className="flex items-center gap-0.5">
          <ListChecks className="w-2.5 h-2.5" />
          {a.steps.length} steps
        </span>
        {linked > 0 && (
          <span className="flex items-center gap-0.5">
            <Ticket className="w-2.5 h-2.5" />
            {linked} ticket form{linked === 1 ? "" : "s"}
          </span>
        )}
        <span className="flex items-center gap-0.5">
          <Clock className="w-2.5 h-2.5" />
          {readingMinutes(a)} min
        </span>
      </div>
    </button>
  );
}

function StatCard({ label, value, icon: Icon }: { label: string; value: string | number; icon: IconType }) {
  return (
    <div className="iris-card p-3 flex items-center gap-3">
      <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center text-muted-foreground">
        <Icon className="w-3.5 h-3.5" />
      </div>
      <div>
        <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">{label}</div>
        <div className="text-[16px] font-bold tabular-nums">{value}</div>
      </div>
    </div>
  );
}
