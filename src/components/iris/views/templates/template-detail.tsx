"use client";

import type { TicketTemplate } from "@/lib/iris/templates";
import { resolveTemplateForm } from "@/lib/iris/template-form";
import { normalizeTemplateCategory, normalizeTemplateSubcategory } from "@/lib/iris/template-groups";
import { templateCategoryLabel } from "@/lib/iris/template-taxonomy";
import { DEPT_MAP, PRIORITY_CONFIG } from "@/lib/iris/types";
import { cn } from "@/lib/utils";
import { Copy, Edit2, Filter, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FIELD_TYPES } from "@/components/iris/views/templates/shared";

export function TemplateDetail({
  t,
  canEdit,
  busy,
  isOpenInBuilder,
  onUse,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  t: TicketTemplate;
  canEdit: boolean;
  busy: boolean;
  isOpenInBuilder: boolean;
  onUse: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const form = resolveTemplateForm(t);
  return (
    <DialogContent className="sm:max-w-3xl max-h-[88vh] overflow-y-auto iris-scrollbar">
      <DialogHeader>
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <span
            className={cn(
              "text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums",
              PRIORITY_CONFIG[t.defaultPriority].bg,
              PRIORITY_CONFIG[t.defaultPriority].text,
            )}
          >
            {t.defaultPriority}
          </span>
          <span className="text-[10px] font-mono text-muted-foreground">{t.code}</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-foreground/80 font-medium">
            {templateCategoryLabel(normalizeTemplateCategory(t.category))} › {normalizeTemplateSubcategory(t.subcategory)}
          </span>
        </div>
        <DialogTitle className="text-[16px] leading-tight">{t.title}</DialogTitle>
      </DialogHeader>
      <div className="space-y-4">
        <p className="text-[13px] text-foreground/90 leading-relaxed">
          {t.description || <span className="italic text-muted-foreground">No description</span>}
        </p>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <InfoBox label="Library category" value={templateCategoryLabel(normalizeTemplateCategory(t.category))} />
          <InfoBox label="Library sub-category" value={normalizeTemplateSubcategory(t.subcategory)} />
          <InfoBox label="Department" value={DEPT_MAP[t.departmentCode]?.name || t.departmentCode || "-"} />
          <InfoBox label="Default Priority" value={t.defaultPriority} />
          <InfoBox label="Default Severity" value={t.defaultSeverity || "-"} />
          <InfoBox label="Estimated Resolution" value={`${t.estimatedResolutionHours} hours`} />
          <InfoBox label="Ticket category" value={form.category || "-"} />
          <InfoBox label="Ticket sub-category" value={form.subcategory || "-"} />
          <InfoBox label="Requested outcome" value={form.requestedOutcome || "-"} />
          <InfoBox label="Suggested Assignee" value={t.suggestedAssigneeRole || "Auto-routed"} />
          {form.studioOptions && (
            <InfoBox label="Studios" value={form.studioOptions.map((s) => s.split(",")[0]).join(", ")} />
          )}
        </div>

        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
            <Filter className="w-3 h-3" />
            Scenario questions ({form.fields.length})
          </div>
          {form.fields.length === 0 ? (
            <div className="text-[11px] italic text-muted-foreground">
              This template only uses the standard ticket fields.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
              {form.fields.map((f) => (
                <div key={f.id} className="px-2.5 py-1.5 rounded-md bg-muted/40 border border-border text-[11px]">
                  <span className="font-medium">{f.label}</span>
                  {f.required && <span className="text-rose-500">*</span>}
                  <span className="text-muted-foreground">
                    {" "}
                    · {FIELD_TYPES.find((x) => x.value === f.type)?.label}
                  </span>
                  {f.options && <div className="text-muted-foreground mt-0.5 truncate">{f.options.join(" / ")}</div>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            Handling playbook (filed as the recommended resolution)
          </div>
          <div className="p-3 rounded-md bg-muted/30 border border-border text-[12px] whitespace-pre-line leading-relaxed">
            {t.recommendedActions || <span className="italic text-muted-foreground">No recommended actions defined</span>}
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-border flex-wrap">
          <Button className="h-8 flex-1 min-w-[160px] text-[12px]" onClick={onUse}>
            <Sparkles className="w-3 h-3 mr-1.5" />
            {isOpenInBuilder ? "Back to the ticket form" : "Build a ticket from this template"}
          </Button>
          {canEdit && (
            <>
              <Button variant="outline" className="h-8 text-[12px]" onClick={onEdit}>
                <Edit2 className="w-3 h-3 mr-1.5" />
                Edit
              </Button>
              <Button variant="outline" className="h-8 text-[12px]" onClick={onDuplicate} disabled={busy}>
                <Copy className="w-3 h-3 mr-1.5" />
                Duplicate
              </Button>
              <Button
                variant="ghost"
                className="h-8 text-[12px] text-rose-500 hover:text-rose-600 hover:bg-rose-500/10"
                onClick={onDelete}
                disabled={busy}
              >
                <Trash2 className="w-3 h-3 mr-1.5" />
                Delete
              </Button>
            </>
          )}
        </div>
      </div>
    </DialogContent>
  );
}

function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-2 rounded-md bg-muted/30 border border-border">
      <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-0.5">{label}</div>
      <div className="text-[12px] font-semibold">{value}</div>
    </div>
  );
}
