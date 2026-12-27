"use client";

import * as React from "react";
import { toast } from "sonner";
import { useAppStore } from "@/lib/iris/store";
import { TICKET_TEMPLATES, type TicketTemplate } from "@/lib/iris/templates";
import {
  GENERAL_SUBCATEGORY,
  groupTemplatesByCategoryAndSubcategory,
  normalizeTemplateCategory,
  normalizeTemplateSubcategory,
  type TemplateCategoryGroup,
} from "@/lib/iris/template-groups";
import { TEMPLATE_CATEGORY_ORDER, templateCategoryLabel, templateCategoryMeta } from "@/lib/iris/template-taxonomy";
import { templatesApi } from "@/lib/iris/library-api";
import { DEPARTMENTS, DEPT_MAP } from "@/lib/iris/types";
import { TemplateTicketBuilder } from "@/components/iris/template-ticket-builder";
import { useUserCollections, MAX_INTAKE_DRAFTS } from "@/lib/iris/user-collections";
import { formatRelativeTime } from "@/lib/iris/utils";
import { cn } from "@/lib/utils";
import { StepHeading, Stepper } from "@/components/iris/drilldown";
import { ArrowLeft, Clock, FolderTree, Layers, Plus, Search, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { SearchResults, CategoryCard, SubcategoryStep, TemplateStep } from "@/components/iris/views/templates/browse";
import { TemplateDetail } from "@/components/iris/views/templates/template-detail";
import { EditTemplateModal } from "@/components/iris/views/templates/edit-template";

/**
 * Ticket Templates - a three-step drill-down: Category → Sub-category → Template.
 *
 * Nothing is listed until a category and sub-category are chosen; picking a
 * template opens its Preset Ticket Builder, which files a real ticket. Templates
 * live in Neon (/api/templates) and are editable by managers/admins (or roles
 * granted `templates.edit`).
 */
export function TemplatesView() {
  const dataVersion = useAppStore((s) => s.dataVersion);
  const currentUser = useAppStore((s) => s.currentUser);
  const nav = useAppStore((s) => s.templateNav);
  const setNav = useAppStore((s) => s.setTemplateNav);
  const tier = currentUser?.tier;
  const hasPerm = currentUser?.permissions?.includes("templates.edit");
  const canEdit = tier === "admin" || tier === "manager" || Boolean(hasPerm);

  // TICKET_TEMPLATES is updated in place by library-api; dataVersion re-reads it.
  const templates = React.useMemo(() => {
    void dataVersion;
    return [...TICKET_TEMPLATES];
  }, [dataVersion]);
  const groups = React.useMemo<TemplateCategoryGroup[]>(() => groupTemplatesByCategoryAndSubcategory(templates), [templates]);
  const categories = React.useMemo(() => groups.map((g) => g.category), [groups]);
  const subcategoryTotal = React.useMemo(() => groups.reduce((n, g) => n + g.subcategoryCount, 0), [groups]);

  const [search, setSearch] = React.useState("");
  const [detailCode, setDetailCode] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<{ template: TicketTemplate; isNew: boolean } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const topRef = React.useRef<HTMLDivElement>(null);

  // Where we are in the drill-down (a deep-linked template implies its category / sub-category).
  const activeTemplate = nav.templateCode ? (templates.find((t) => t.code === nav.templateCode) ?? null) : null;
  const category = nav.category ?? (activeTemplate ? normalizeTemplateCategory(activeTemplate.category) : null);
  const subcategory = nav.subcategory ?? (activeTemplate ? normalizeTemplateSubcategory(activeTemplate.subcategory) : null);
  const catGroup = category ? (groups.find((g) => g.category === category) ?? null) : null;
  const subGroup = catGroup && subcategory ? (catGroup.subcategories.find((s) => s.subcategory === subcategory) ?? null) : null;
  const step: 1 | 2 | 3 | 4 = activeTemplate ? 4 : subGroup ? 3 : catGroup ? 2 : 1;
  const detailTemplate = detailCode ? (templates.find((t) => t.code === detailCode) ?? null) : null;

  const scrollTop = () => requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  const go = (next: { category?: string | null; subcategory?: string | null; templateCode?: string | null }) => {
    setNav({ category: next.category ?? null, subcategory: next.subcategory ?? null, templateCode: next.templateCode ?? null });
    setSearch("");
    scrollTop();
  };
  const goHome = () => go({});
  const goCategory = (c: string) => go({ category: c });
  const goSubcategory = (c: string, s: string) => go({ category: c, subcategory: s });
  const openBuilder = (t: TicketTemplate) =>
    go({
      category: normalizeTemplateCategory(t.category),
      subcategory: normalizeTemplateSubcategory(t.subcategory),
      templateCode: t.code,
    });

  const q = search.trim().toLowerCase();
  const results = React.useMemo(() => {
    if (!q) return [];
    const terms = q.split(/\s+/);
    return templates.filter((t) => {
      const hay = [
        t.code,
        t.title,
        t.description,
        t.category,
        templateCategoryLabel(t.category),
        t.subcategory ?? "",
        t.form?.subcategory ?? "",
        t.libraryGroup ?? "",
        DEPT_MAP[t.departmentCode]?.name ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }, [q, templates]);

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(okMsg);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (draft: TicketTemplate, isNew: boolean) => {
    const { code, ...body } = draft;
    const ok = await run(
      () => (isNew ? templatesApi.create({ ...body, ...(code ? { code } : {}) }) : templatesApi.update(code, body)),
      isNew ? "Template created" : "Template saved",
    );
    if (ok) setEditing(null);
  };

  const handleDelete = async (code: string) => {
    if (!window.confirm(`Delete template ${code}? This cannot be undone.`)) return;
    const ok = await run(() => templatesApi.remove(code), "Template deleted");
    if (ok) {
      setEditing(null);
      setDetailCode(null);
      if (nav.templateCode === code) setNav({ category, subcategory, templateCode: null });
    }
  };

  const handleDuplicate = async (t: TicketTemplate) => {
    const ok = await run(() => templatesApi.duplicate(t), "Template duplicated");
    if (ok) setDetailCode(null);
  };

  const handleNew = (presetCategory?: string | null, presetSubcategory?: string | null) => {
    const cat = presetCategory || category || TEMPLATE_CATEGORY_ORDER[0];
    const sub = presetSubcategory ?? subcategory;
    const meta = templateCategoryMeta(cat);
    setEditing({
      isNew: true,
      template: {
        code: "",
        title: "",
        description: "",
        category: cat,
        subcategory: sub && sub !== GENERAL_SUBCATEGORY ? sub : "",
        departmentCode: meta?.defaultDept && DEPT_MAP[meta.defaultDept] ? meta.defaultDept : DEPARTMENTS[0]?.code || "OPS",
        defaultPriority: "P2",
        defaultSeverity: "Medium",
        suggestedAssigneeRole: "",
        requiredFields: [],
        recommendedActions: "",
        estimatedResolutionHours: 24,
        form: { fields: [] },
      },
    });
  };

  const avgHours = templates.length
    ? Math.round(templates.reduce((n, t) => n + t.estimatedResolutionHours, 0) / templates.length)
    : 0;

  return (
    <div ref={topRef} className="p-6 max-w-[1600px] mx-auto space-y-4 scroll-mt-4">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground mb-1">
            <Wand2 className="w-3 h-3 text-violet-500" />
            {templates.length} Templates · {categories.length} Categories · {subcategoryTotal} Sub-categories
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Ticket Templates</h1>
          <p className="text-sm text-muted-foreground mt-0.5 max-w-3xl">
            Pick a category, then a sub-category, then the exact scenario. Each template is a preset ticket form - answer
            a few questions and submit a real ticket, already categorised, prioritised and routed.
          </p>
        </div>
        {canEdit && (
          <Button className="h-8 text-[12px]" onClick={() => handleNew()}>
            <Plus className="w-3 h-3 mr-1.5" />
            New Template
          </Button>
        )}
      </div>

      <Stepper
        ariaLabel="Template steps"
        step={q && step < 4 ? 0 : step}
        labels={[
          catGroup ? templateCategoryLabel(catGroup.category) : "Category",
          subGroup ? subGroup.subcategory : "Sub-category",
          activeTemplate ? activeTemplate.code : "Template",
          "Build ticket",
        ]}
        onStep={(n) => {
          if (n === 1) goHome();
          else if (n === 2 && catGroup) goCategory(catGroup.category);
          else if (n === 3 && catGroup && subGroup) goSubcategory(catGroup.category, subGroup.subcategory);
        }}
      />

      {step < 4 && (
        <div className="relative max-w-xl">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
          <Input
            placeholder="Search all templates by scenario, code, sub-category or team…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 pl-8 pr-8 text-[12px]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {q && step < 4 ? (
        <SearchResults results={results} query={search.trim()} onOpen={openBuilder} onDetails={(t) => setDetailCode(t.code)} />
      ) : step === 1 ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard label="Templates" value={templates.length} icon={Wand2} color="violet" />
            <StatCard label="Categories" value={categories.length} icon={Layers} color="sky" />
            <StatCard label="Sub-categories" value={subcategoryTotal} icon={FolderTree} color="emerald" />
            <StatCard label="Avg target resolution" value={templates.length ? `${avgHours}h` : "-"} icon={Clock} color="amber" />
          </div>
          <DraftsStrip templates={templates} onOpen={openBuilder} />
          <StepHeading
            n={1}
            title="Choose a category"
            subtitle="What area is the issue or request about?"
          />
          {groups.length === 0 ? (
            <div className="text-center py-20 iris-card">
              <Wand2 className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
              <div className="text-[13px] font-medium">No templates yet</div>
              {canEdit && <div className="text-[11px] text-muted-foreground mt-1">Use “New Template” to create the first one.</div>}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
              {groups.map((g, i) => (
                <CategoryCard key={g.category} group={g} index={i} onSelect={() => goCategory(g.category)} />
              ))}
            </div>
          )}
        </>
      ) : step === 2 && catGroup ? (
        <SubcategoryStep
          group={catGroup}
          canEdit={canEdit}
          onBack={goHome}
          onSelect={(s) => goSubcategory(catGroup.category, s)}
          onNew={(s) => handleNew(catGroup.category, s)}
        />
      ) : step === 3 && catGroup && subGroup ? (
        <TemplateStep
          category={catGroup}
          group={subGroup}
          canEdit={canEdit}
          onBack={() => goCategory(catGroup.category)}
          onOpen={openBuilder}
          onDetails={(t) => setDetailCode(t.code)}
          onNew={() => handleNew(catGroup.category, subGroup.subcategory)}
        />
      ) : activeTemplate ? (
        <div className="space-y-3">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[12px] -ml-2"
            onClick={() => (catGroup && subcategory ? goSubcategory(catGroup.category, subcategory) : goHome())}
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1" />
            Back to {subcategory ?? "templates"}
          </Button>
          <TemplateTicketBuilder
            template={activeTemplate}
            onBack={() => (catGroup && subcategory ? goSubcategory(catGroup.category, subcategory) : goHome())}
            onShowDetails={() => setDetailCode(activeTemplate.code)}
          />
        </div>
      ) : null}

      {/* Detail */}
      <Dialog open={!!detailTemplate} onOpenChange={(open) => !open && setDetailCode(null)}>
        {detailTemplate && (
          <TemplateDetail
            t={detailTemplate}
            canEdit={canEdit}
            busy={busy}
            isOpenInBuilder={activeTemplate?.code === detailTemplate.code}
            onUse={() => {
              openBuilder(detailTemplate);
              setDetailCode(null);
            }}
            onEdit={() => {
              setEditing({ template: detailTemplate, isNew: false });
              setDetailCode(null);
            }}
            onDuplicate={() => handleDuplicate(detailTemplate)}
            onDelete={() => handleDelete(detailTemplate.code)}
          />
        )}
      </Dialog>

      {/* Editor */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        {editing && (
          <EditTemplateModal
            key={editing.template.code || `${editing.template.category}-${editing.template.subcategory}-new`}
            template={editing.template}
            allTemplates={templates}
            isNew={editing.isNew}
            categories={categories}
            busy={busy}
            onSave={(d) => handleSave(d, editing.isNew)}
            onCancel={() => setEditing(null)}
            onDelete={() => handleDelete(editing.template.code)}
          />
        )}
      </Dialog>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: number | string;
  icon: React.ComponentType<{ className?: string }>;
  color: "violet" | "sky" | "emerald" | "amber";
}) {
  const colors = {
    violet: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
    sky: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
    emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  };
  return (
    <div className="iris-card p-3 flex items-center gap-3">
      <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center", colors[color])}>
        <Icon className="w-4 h-4" />
      </div>
      <div>
        <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">{label}</div>
        <div className="text-lg font-bold tabular-nums">{value}</div>
      </div>
    </div>
  );
}

/** Saved intake drafts (max 3 per person) — one click back into the builder. */
function DraftsStrip({ templates, onOpen }: { templates: TicketTemplate[]; onOpen: (t: TicketTemplate) => void }) {
  const drafts = useUserCollections((s) => s.drafts);
  const deleteDraft = useUserCollections((s) => s.deleteDraft);
  const rows = drafts
    .map((d) => ({ d, t: templates.find((t) => t.code === d.templateId) }))
    .filter((r): r is { d: (typeof drafts)[number]; t: TicketTemplate } => Boolean(r.t));
  if (!rows.length) return null;
  return (
    <div className="iris-card p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Your drafts</div>
        <div className="text-[10px] text-muted-foreground tabular-nums">{drafts.length}/{MAX_INTAKE_DRAFTS}</div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {rows.map(({ d, t }) => (
          <div key={d.id} className="group flex items-center gap-2 rounded-lg border border-border p-2.5 hover:bg-muted/50 transition-colors">
            <button className="flex-1 min-w-0 text-left" onClick={() => onOpen(t)}>
              <div className="text-[12px] font-medium truncate">{d.title}</div>
              <div className="text-[10px] text-muted-foreground truncate">{t.title} · {formatRelativeTime(d.updatedAt)}</div>
            </button>
            <button aria-label="Discard draft" className="p-1 rounded text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-rose-600"
              onClick={() => deleteDraft(d.id).catch((e) => toast.error(e instanceof Error ? e.message : "Couldn't discard"))}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
