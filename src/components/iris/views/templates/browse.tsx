"use client";

import type { TicketTemplate } from "@/lib/iris/templates";
import { resolveTemplateForm } from "@/lib/iris/template-form";
import { GENERAL_SUBCATEGORY, normalizeTemplateSubcategory, type TemplateCategoryGroup, type TemplateSubcategoryGroup } from "@/lib/iris/template-groups";
import { subcategoryDescription, templateCategoryLabel, templateCategoryMeta, type TemplateCategoryMeta } from "@/lib/iris/template-taxonomy";
import { DEPT_MAP, PRIORITY_CONFIG } from "@/lib/iris/types";
import { cn } from "@/lib/utils";
import { ACCENT_STYLES, PriorityMix, StepHeading } from "@/components/iris/drilldown";
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Bike,
  Building2,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  Clock,
  Eye,
  FolderTree,
  HeartHandshake,
  Layers,
  ListChecks,
  Megaphone,
  MonitorSmartphone,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";

type Accent = TemplateCategoryMeta["accent"] | "slate";

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Scheduling: CalendarClock,
  "Class Experience": Activity,
  "Trainer Feedback": Users,
  "Repair and Maintenance": Wrench,
  "Studio Amenities and Facilities": Bike,
  "Operating Systems": MonitorSmartphone,
  "Tech Issues": MonitorSmartphone,
  "Pricing and Memberships": BadgeCheck,
  "Customer Service and Communication": HeartHandshake,
  "Brand Feedback": Megaphone,
  "Safety and Security": ShieldAlert,
  "Theft and Lost Items": ClipboardList,
  Miscellaneous: Layers,
  "Internal Operations & Admin": ClipboardList,
};

function categoryVisual(category: string): { Icon: LucideIcon; accent: (typeof ACCENT_STYLES)[Accent] } {
  const meta = templateCategoryMeta(category);
  return { Icon: CATEGORY_ICONS[category] ?? Layers, accent: ACCENT_STYLES[meta?.accent ?? "slate"] };
}

/* === Drill-down chrome === */

export function CategoryCard({ group: g, index, onSelect }: { group: TemplateCategoryGroup; index: number; onSelect: () => void }) {
  const meta = templateCategoryMeta(g.category);
  const { Icon, accent } = categoryVisual(g.category);
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "text-left iris-card p-4 transition-all hover:shadow-md group iris-fade-in-up relative overflow-hidden flex flex-col",
        accent.hover,
      )}
      style={{ animationDelay: `${Math.min(index * 25, 300)}ms` }}
    >
      <span className={cn("absolute inset-x-0 top-0 h-0.5 opacity-70", accent.bar)} />
      <div className="flex items-start gap-3">
        <span className={cn("w-10 h-10 rounded-lg flex items-center justify-center shrink-0", accent.icon)}>
          <Icon className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold leading-snug group-hover:text-primary transition-colors">
            {meta?.label ?? g.category}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
            {meta?.tagline ?? "Custom category"}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground/50 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
      </div>
      <div className="flex items-center gap-2 mt-4 pt-3 border-t border-border/50 text-[11px] text-muted-foreground">
        <span className="tabular-nums">
          <span className="font-semibold text-foreground">{g.count}</span> templates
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
  group: TemplateCategoryGroup;
  canEdit: boolean;
  onBack: () => void;
  onSelect: (subcategory: string) => void;
  onNew: (subcategory: string | null) => void;
}) {
  const meta = templateCategoryMeta(group.category);
  const { Icon, accent } = categoryVisual(group.category);
  const present = new Set(group.subcategories.map((s) => s.subcategory));
  const emptyTaxonomySubs = canEdit ? (meta?.subcategories ?? []).filter((s) => !present.has(s.name)) : [];

  return (
    <div className="space-y-4">
      <div className="iris-card p-4 flex items-start gap-3 flex-wrap">
        <span className={cn("w-11 h-11 rounded-lg flex items-center justify-center shrink-0", accent.icon)}>
          <Icon className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-semibold">{meta?.label ?? group.category}</div>
          <p className="text-[12px] text-muted-foreground mt-0.5 max-w-3xl leading-relaxed">
            {meta?.description ?? "Templates in a custom category."}
          </p>
          <div className="flex items-center gap-3 mt-2 text-[11px] text-muted-foreground flex-wrap">
            <span>
              <span className="font-semibold text-foreground tabular-nums">{group.count}</span> templates
            </span>
            <span>
              <span className="font-semibold text-foreground tabular-nums">{group.subcategoryCount}</span> sub-categories
            </span>
            {meta?.defaultDept && (
              <span className="flex items-center gap-1">
                <Building2 className="w-3 h-3" />
                Usually {DEPT_MAP[meta.defaultDept]?.name ?? meta.defaultDept}
              </span>
            )}
          </div>
        </div>
        <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1" />
          All categories
        </Button>
      </div>

      <StepHeading n={2} title="Choose a sub-category" subtitle={`Narrow down the ${meta?.label ?? group.category} issue.`}>
        {canEdit && (
          <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={() => onNew(null)}>
            <Plus className="w-3 h-3 mr-1" />
            New template in {meta?.label ?? group.category}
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
            <div className="text-[11px] text-muted-foreground mt-1">No templates yet - add the first one.</div>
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
  group: TemplateSubcategoryGroup;
  index: number;
  accent: (typeof ACCENT_STYLES)[Accent];
  onSelect: () => void;
}) {
  const description = subcategoryDescription(s.category, s.subcategory);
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
            {description ?? (s.subcategory === GENERAL_SUBCATEGORY ? "Templates without a sub-category." : "Custom sub-category.")}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground/50 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
      </div>
      <div className="flex items-center gap-2 mt-auto pt-3 text-[11px] text-muted-foreground">
        <span className="tabular-nums">
          <span className="font-semibold text-foreground">{s.count}</span> {s.count === 1 ? "template" : "templates"}
        </span>
        <span className="ml-auto">
          <PriorityMix counts={s.priorityCounts} />
        </span>
      </div>
    </button>
  );
}

export function TemplateStep({
  category,
  group,
  canEdit,
  onBack,
  onOpen,
  onDetails,
  onNew,
}: {
  category: TemplateCategoryGroup;
  group: TemplateSubcategoryGroup;
  canEdit: boolean;
  onBack: () => void;
  onOpen: (t: TicketTemplate) => void;
  onDetails: (t: TicketTemplate) => void;
  onNew: () => void;
}) {
  const { Icon, accent } = categoryVisual(category.category);
  const description = subcategoryDescription(group.category, group.subcategory);
  return (
    <div className="space-y-4">
      <div className="iris-card p-4 flex items-start gap-3 flex-wrap">
        <span className={cn("w-11 h-11 rounded-lg flex items-center justify-center shrink-0", accent.icon)}>
          <Icon className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] text-muted-foreground">{templateCategoryLabel(category.category)}</div>
          <div className="text-[16px] font-semibold">{group.subcategory}</div>
          {description && <p className="text-[12px] text-muted-foreground mt-0.5 max-w-3xl leading-relaxed">{description}</p>}
        </div>
        <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1" />
          {templateCategoryLabel(category.category)} sub-categories
        </Button>
      </div>

      <StepHeading
        n={3}
        title="Choose the template"
        subtitle={`${group.count} preset ${group.count === 1 ? "form" : "forms"} - pick the one that matches the situation.`}
      >
        {canEdit && (
          <Button variant="ghost" size="sm" className="h-8 text-[12px]" onClick={onNew}>
            <Plus className="w-3 h-3 mr-1" />
            New template here
          </Button>
        )}
      </StepHeading>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {group.templates.map((t, i) => (
          <TemplateCard key={t.code} template={t} index={i} onOpen={() => onOpen(t)} onDetails={() => onDetails(t)} />
        ))}
      </div>
    </div>
  );
}

function TemplateCard({
  template: t,
  index,
  showTaxonomy,
  onOpen,
  onDetails,
}: {
  template: TicketTemplate;
  index: number;
  showTaxonomy?: boolean;
  onOpen: () => void;
  onDetails: () => void;
}) {
  const dept = DEPT_MAP[t.departmentCode];
  const pc = PRIORITY_CONFIG[t.defaultPriority];
  const form = resolveTemplateForm(t);
  const nFields = form.fields.length;
  const nRequired = form.fields.filter((f) => f.required).length;

  return (
    <div
      onClick={onOpen}
      className="text-left iris-card p-4 hover:border-primary/40 hover:shadow-md transition-all iris-fade-in-up group cursor-pointer flex flex-col"
      style={{ animationDelay: `${Math.min(index * 20, 240)}ms` }}
    >
      <div className="flex items-center gap-1.5 mb-2 flex-wrap">
        <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums", pc.bg, pc.text)}>{t.defaultPriority}</span>
        <span className="text-[10px] font-mono text-muted-foreground">{t.code}</span>
        {showTaxonomy && (
          <span className="text-[10px] text-muted-foreground ml-auto truncate max-w-[220px]">
            {templateCategoryLabel(t.category)} › {normalizeTemplateSubcategory(t.subcategory)}
          </span>
        )}
      </div>
      <div className="text-[14px] font-semibold leading-snug mb-1.5 group-hover:text-primary transition-colors">{t.title}</div>
      <div className="text-[12px] text-muted-foreground line-clamp-3 mb-3 leading-relaxed">
        {t.description || <span className="italic">No description</span>}
      </div>
      <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-[11px] text-muted-foreground mt-auto">
        {dept && (
          <span className="flex items-center gap-1">
            <Building2 className="w-3 h-3" />
            {dept.name}
          </span>
        )}
        <span className="flex items-center gap-1 tabular-nums">
          <Clock className="w-3 h-3" />
          {t.estimatedResolutionHours}h target
        </span>
        <span className="flex items-center gap-1 tabular-nums">
          <ListChecks className="w-3 h-3" />
          {nFields} {nFields === 1 ? "question" : "questions"}
          {nRequired > 0 && <span className="opacity-75">({nRequired} required)</span>}
        </span>
      </div>
      <div className="flex items-center gap-2 pt-3 mt-3 border-t border-border/50">
        <Button
          size="sm"
          className="h-8 text-[12px] flex-1"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          <Sparkles className="w-3 h-3 mr-1.5" />
          Use template
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-[12px]"
          onClick={(e) => {
            e.stopPropagation();
            onDetails();
          }}
        >
          <Eye className="w-3 h-3 mr-1.5" />
          Details
        </Button>
      </div>
    </div>
  );
}

export function SearchResults({
  results,
  query,
  onOpen,
  onDetails,
}: {
  results: TicketTemplate[];
  query: string;
  onOpen: (t: TicketTemplate) => void;
  onDetails: (t: TicketTemplate) => void;
}) {
  if (!results.length) {
    return (
      <div className="text-center py-16 iris-card">
        <Search className="w-7 h-7 mx-auto text-muted-foreground mb-2" />
        <div className="text-[13px] font-medium">No templates match “{query}”</div>
        <div className="text-[11px] text-muted-foreground mt-1">Try fewer words, or browse by category.</div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="text-[12px] text-muted-foreground">
        {results.length} {results.length === 1 ? "template matches" : "templates match"} “{query}”
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {results.slice(0, 60).map((t, i) => (
          <TemplateCard key={t.code} template={t} index={i} showTaxonomy onOpen={() => onOpen(t)} onDetails={() => onDetails(t)} />
        ))}
      </div>
      {results.length > 60 && (
        <div className="text-[11px] text-muted-foreground text-center">Showing the first 60 - refine the search to see more.</div>
      )}
    </div>
  );
}
