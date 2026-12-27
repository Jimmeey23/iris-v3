"use client";

import * as React from "react";
import { toast } from "sonner";
import type { TicketTemplate, TemplateField, TemplateFieldType } from "@/lib/iris/templates";
import { resolveTemplateForm } from "@/lib/iris/template-form";
import { GENERAL_SUBCATEGORY, templateSubcategories } from "@/lib/iris/template-groups";
import { TEMPLATE_CATEGORY_ORDER, templateCategoryMeta } from "@/lib/iris/template-taxonomy";
import { REQUESTED_OUTCOMES } from "@/lib/iris/template-types";
import { CATEGORIES, CATEGORY_MAP, IRIS_STUDIOS, OCCURRED_OPTIONS, REPORTED_BY_OPTIONS, SYSTEMS } from "@/lib/iris/iris-constants";
import { DEPARTMENTS, Priority } from "@/lib/iris/types";
import { cn } from "@/lib/utils";
import { ArrowDown, ArrowUp, Edit2, Plus, Save, Trash2, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FIELD_TYPES } from "@/components/iris/views/templates/shared";

const WIDE = "sm:max-w-4xl max-h-[90vh] overflow-y-auto iris-scrollbar";

/* === Editor === */

export function EditTemplateModal({
  template,
  allTemplates,
  isNew,
  categories,
  busy,
  onSave,
  onCancel,
  onDelete,
}: {
  template: TicketTemplate;
  allTemplates: TicketTemplate[];
  isNew: boolean;
  categories: string[];
  busy: boolean;
  onSave: (updated: TicketTemplate) => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const initial = React.useMemo(() => resolveTemplateForm(template), [template]);
  const [draft, setDraft] = React.useState<TicketTemplate>({ ...template });
  const [fields, setFields] = React.useState<TemplateField[]>(() =>
    initial.fields.map((f) => ({ ...f, options: f.options ? [...f.options] : undefined })),
  );
  const [fCategory, setFCategory] = React.useState(initial.category);
  const [fSub, setFSub] = React.useState(initial.subcategory);
  const [studioOptions, setStudioOptions] = React.useState<string[]>(initial.studioOptions ?? []);
  const [areaOptions, setAreaOptions] = React.useState((initial.areaOptions ?? []).join(", "));
  const [formStudio, setFormStudio] = React.useState(initial.studio ?? "");
  const [formArea, setFormArea] = React.useState(initial.area ?? "");
  const [requestedOutcome, setRequestedOutcome] = React.useState(initial.requestedOutcome ?? "");
  const [occurred, setOccurred] = React.useState(initial.occurred ?? "");
  const [reportedBy, setReportedBy] = React.useState(initial.reportedBy ?? "");
  const [system, setSystem] = React.useState(initial.system ?? "");
  const [titlePrefill, setTitlePrefill] = React.useState(initial.titlePrefill ?? "");
  const [summaryPrefill, setSummaryPrefill] = React.useState(initial.summaryPrefill ?? "");

  const subSuggestions = React.useMemo(() => {
    const fromTaxonomy = templateCategoryMeta(draft.category)?.subcategories.map((s) => s.name) ?? [];
    const inUse = templateSubcategories(allTemplates, draft.category || "all").filter((s) => s !== GENERAL_SUBCATEGORY);
    return [...new Set([...fromTaxonomy, ...inUse])];
  }, [allTemplates, draft.category]);

  const update = <K extends keyof TicketTemplate>(key: K, value: TicketTemplate[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const patchField = (i: number, p: Partial<TemplateField>) =>
    setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...p } : f)));
  const moveField = (i: number, dir: -1 | 1) =>
    setFields((fs) => {
      const j = i + dir;
      if (j < 0 || j >= fs.length) return fs;
      const next = [...fs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const addField = () => {
    let n = fields.length + 1;
    while (fields.some((f) => f.id === `field${n}`)) n++;
    setFields((fs) => [...fs, { id: `field${n}`, label: `Field ${n}`, type: "text" }]);
  };

  const handleSave = () => {
    if (!draft.title.trim()) return toast.error("Title is required");
    if (!draft.category.trim()) return toast.error("Category is required");
    const ids = new Set<string>();
    for (const f of fields) {
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(f.id))
        return toast.error(`Field id "${f.id}" must start with a letter and use only letters, numbers or _`);
      if (ids.has(f.id)) return toast.error(`Duplicate field id "${f.id}"`);
      ids.add(f.id);
      if (!f.label.trim()) return toast.error(`Field "${f.id}" needs a label`);
      if ((f.type === "select" || f.type === "multiselect") && !f.options?.length)
        return toast.error(`"${f.label}" needs at least one option`);
    }
    const cleaned = fields.map((f) => {
      const o: TemplateField = { id: f.id, label: f.label.trim(), type: f.type };
      if (f.required) o.required = true;
      if (f.options?.length && (f.type === "select" || f.type === "multiselect")) o.options = f.options;
      if (f.default !== undefined && f.default !== "" && !(Array.isArray(f.default) && !f.default.length))
        o.default = f.default;
      if (f.helper?.trim()) o.helper = f.helper.trim();
      return o;
    });
    onSave({
      ...draft,
      code: draft.code.trim().toUpperCase(),
      title: draft.title.trim(),
      description: draft.description.trim(),
      category: draft.category.trim(),
      subcategory: draft.subcategory?.trim() || undefined,
      suggestedAssigneeRole: draft.suggestedAssigneeRole?.trim() || undefined,
      defaultSeverity: draft.defaultSeverity?.trim() || undefined,
      recommendedActions: draft.recommendedActions.trim(),
      requiredFields: cleaned.filter((f) => f.required).map((f) => f.id),
      form: {
        fields: cleaned,
        category: fCategory || undefined,
        subcategory: fSub || undefined,
        studio: formStudio || undefined,
        area: formArea.trim() || undefined,
        studioOptions: studioOptions.length ? studioOptions : undefined,
        areaOptions: areaOptions
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        requestedOutcome: requestedOutcome.trim() || undefined,
        occurred: occurred || undefined,
        reportedBy: reportedBy || undefined,
        system: system || undefined,
        titlePrefill: titlePrefill.trim() || undefined,
        summaryPrefill: summaryPrefill.trim() || undefined,
      },
    });
  };

  const row = "space-y-1";
  const lbl = "text-[11px] font-semibold text-muted-foreground uppercase tracking-wider";

  return (
    <DialogContent className={WIDE}>
      <DialogHeader>
        <div className="flex items-center gap-2 mb-1">
          <Edit2 className="w-3.5 h-3.5 text-violet-500" />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {isNew ? "New Template" : `Edit Template · ${template.code}`}
          </span>
        </div>
        <DialogTitle className="text-[16px] leading-tight">{draft.title || "Untitled Template"}</DialogTitle>
      </DialogHeader>

      <div className="space-y-5">
        <div className={row}>
          <label className={lbl}>Title</label>
          <Input
            value={draft.title}
            onChange={(e) => update("title", e.target.value)}
            className="text-[13px] h-9"
            placeholder="e.g. Membership Incorrectly Frozen"
          />
        </div>
        <div className={row}>
          <label className={lbl}>Description</label>
          <Textarea
            value={draft.description}
            onChange={(e) => update("description", e.target.value)}
            className="text-[13px] min-h-[64px]"
            placeholder="Pre-fills the summary in the form."
          />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className={row}>
            <label className={lbl}>Code {isNew && <span className="normal-case font-normal">(auto if blank)</span>}</label>
            <Input
              value={draft.code}
              disabled={!isNew}
              onChange={(e) => update("code", e.target.value.toUpperCase())}
              className="text-[12px] font-mono h-9"
              placeholder="TPL-XXX"
            />
          </div>
          <div className={row}>
            <label className={lbl}>Library category</label>
            <Input
              list="iris-tpl-categories"
              value={draft.category}
              onChange={(e) => update("category", e.target.value)}
              className="text-[12px] h-9"
              placeholder="e.g. Membership"
            />
            <datalist id="iris-tpl-categories">
              {[...new Set([...TEMPLATE_CATEGORY_ORDER, ...categories, draft.category])].filter(Boolean).map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className={row}>
            <label className={lbl}>Library sub-category</label>
            <Input
              list="iris-tpl-subcategories"
              value={draft.subcategory || ""}
              onChange={(e) => update("subcategory", e.target.value)}
              className="text-[12px] h-9"
              placeholder="e.g. Freezes & Pauses"
            />
            <datalist id="iris-tpl-subcategories">
              {subSuggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
          <div className={row}>
            <label className={lbl}>Est. hours</label>
            <Input
              type="number"
              min={1}
              value={draft.estimatedResolutionHours}
              onChange={(e) => update("estimatedResolutionHours", Math.max(1, parseInt(e.target.value, 10) || 1))}
              className="text-[12px] h-9"
            />
          </div>
          <div className={row}>
            <label className={lbl}>Priority</label>
            <Select value={draft.defaultPriority} onValueChange={(v) => update("defaultPriority", v as Priority)}>
              <SelectTrigger className="h-9 text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="P0">P0 - Critical</SelectItem>
                <SelectItem value="P1">P1 - High</SelectItem>
                <SelectItem value="P2">P2 - Medium</SelectItem>
                <SelectItem value="P3">P3 - Low</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className={row}>
            <label className={lbl}>Department</label>
            <Select value={draft.departmentCode} onValueChange={(v) => update("departmentCode", v)}>
              <SelectTrigger className="h-9 text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DEPARTMENTS.map((d) => (
                  <SelectItem key={d.code} value={d.code}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className={row}>
            <label className={lbl}>Severity</label>
            <Select
              value={draft.defaultSeverity || "none"}
              onValueChange={(v) => update("defaultSeverity", v === "none" ? undefined : v)}
            >
              <SelectTrigger className="h-9 text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {["Critical", "High", "Medium", "Low", "Not sure"].map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className={row}>
            <label className={lbl}>Assignee role</label>
            <Input
              value={draft.suggestedAssigneeRole || ""}
              onChange={(e) => update("suggestedAssigneeRole", e.target.value)}
              className="text-[12px] h-9"
            />
          </div>
        </div>

        {/* Form builder prefill */}
        <div className="rounded-lg border border-border p-3 space-y-3">
          <div className="text-[12px] font-semibold flex items-center gap-1.5">
            <Wand2 className="w-3.5 h-3.5 text-violet-500" />
            Ticket form pre-fill
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className={row}>
              <label className={lbl}>Ticket category</label>
              <Select
                value={fCategory || "none"}
                onValueChange={(v) => {
                  setFCategory(v === "none" ? "" : v);
                  setFSub("");
                }}
              >
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Auto-detect</SelectItem>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={row}>
              <label className={lbl}>Ticket sub-category</label>
              <Select value={fSub || "none"} onValueChange={(v) => setFSub(v === "none" ? "" : v)} disabled={!fCategory}>
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value="none">Auto-detect</SelectItem>
                  {(CATEGORY_MAP[fCategory] ?? []).map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={row}>
              <label className={lbl}>Allowed studios (none selected = all)</label>
              <div className="flex flex-wrap gap-1.5">
                {IRIS_STUDIOS.map((s) => {
                  const on = studioOptions.includes(s.name);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStudioOptions((o) => (on ? o.filter((x) => x !== s.name) : [...o, s.name]))}
                      className={cn(
                        "px-2 py-1 rounded-md border text-[11px]",
                        on ? "border-violet-500 bg-violet-500/10 text-violet-600" : "border-border hover:bg-muted",
                      )}
                    >
                      {s.name.split(",")[0]}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className={row}>
              <label className={lbl}>Pre-selected studio</label>
              <Select value={formStudio || "none"} onValueChange={(v) => setFormStudio(v === "none" ? "" : v)}>
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Ask the user</SelectItem>
                  {IRIS_STUDIOS.map((s) => (
                    <SelectItem key={s.id} value={s.name}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={row}>
              <label className={lbl}>Area choices (comma separated)</label>
              <Input
                value={areaOptions}
                onChange={(e) => setAreaOptions(e.target.value)}
                className="text-[12px] h-9"
                placeholder="Studio 1, Studio 2, Reception"
              />
            </div>
            <div className={row}>
              <label className={lbl}>Pre-selected area</label>
              <Input value={formArea} onChange={(e) => setFormArea(e.target.value)} className="text-[12px] h-9" />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className={row}>
              <label className={lbl}>Ticket title prefill</label>
              <Input
                value={titlePrefill}
                onChange={(e) => setTitlePrefill(e.target.value)}
                className="text-[12px] h-9"
                placeholder={draft.title || "Defaults to the template title"}
              />
            </div>
            <div className={row}>
              <label className={lbl}>System involved (pre-selected)</label>
              <Select value={system || "none"} onValueChange={(v) => setSystem(v === "none" ? "" : v)}>
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value="none">None</SelectItem>
                  {SYSTEMS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={row}>
              <label className={lbl}>When it happened (pre-selected)</label>
              <Select value={occurred || "none"} onValueChange={(v) => setOccurred(v === "none" ? "" : v)}>
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Ask the user</SelectItem>
                  {OCCURRED_OPTIONS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={row}>
              <label className={lbl}>How it was reported (pre-selected)</label>
              <Select value={reportedBy || "none"} onValueChange={(v) => setReportedBy(v === "none" ? "" : v)}>
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Ask the user</SelectItem>
                  {REPORTED_BY_OPTIONS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className={row}>
            <label className={lbl}>Summary prefill</label>
            <Textarea
              value={summaryPrefill}
              onChange={(e) => setSummaryPrefill(e.target.value)}
              className="text-[12px] min-h-[56px]"
              placeholder="Defaults to the template description"
            />
          </div>
          <div className={row}>
            <label className={lbl}>Requested outcome (pre-selected)</label>
            <Select value={requestedOutcome || "none"} onValueChange={(v) => setRequestedOutcome(v === "none" ? "" : v)}>
              <SelectTrigger className="h-9 text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {REQUESTED_OUTCOMES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Field editor */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className={lbl}>Scenario questions ({fields.length})</label>
            <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={addField}>
              <Plus className="w-3 h-3 mr-1" />
              Add field
            </Button>
          </div>
          {fields.length === 0 && (
            <div className="text-[11px] italic text-muted-foreground">
              No scenario questions - the ticket form will only ask the basics.
            </div>
          )}
          {fields.map((f, i) => {
            const hasOptions = f.type === "select" || f.type === "multiselect";
            return (
              <div key={i} className="rounded-lg border border-border p-2.5 space-y-2 bg-muted/20">
                <div className="grid grid-cols-12 gap-2 items-center">
                  <Input
                    className="col-span-12 md:col-span-4 h-8 text-[12px]"
                    value={f.label}
                    placeholder="Label"
                    onChange={(e) =>
                      patchField(i, {
                        label: e.target.value,
                        ...(f.id.startsWith("field") ? { id: toId(e.target.value, f.id) } : {}),
                      })
                    }
                  />
                  <Input
                    className="col-span-6 md:col-span-3 h-8 text-[11px] font-mono"
                    value={f.id}
                    placeholder="id"
                    onChange={(e) => patchField(i, { id: e.target.value })}
                  />
                  <Select value={f.type} onValueChange={(v) => patchField(i, { type: v as TemplateFieldType, default: undefined })}>
                    <SelectTrigger className="col-span-6 md:col-span-2 h-8 text-[11px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FIELD_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <label className="col-span-4 md:col-span-1 flex items-center gap-1 text-[11px]">
                    <input
                      type="checkbox"
                      checked={!!f.required}
                      onChange={(e) => patchField(i, { required: e.target.checked })}
                      className="accent-violet-600"
                    />
                    Req.
                  </label>
                  <div className="col-span-8 md:col-span-2 flex justify-end gap-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={i === 0}
                      onClick={() => moveField(i, -1)}
                    >
                      <ArrowUp className="w-3 h-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={i === fields.length - 1}
                      onClick={() => moveField(i, 1)}
                    >
                      <ArrowDown className="w-3 h-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 hover:text-rose-500"
                      onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))}
                    >
                      <X className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
                {hasOptions && (
                  <Input
                    className="h-8 text-[12px]"
                    placeholder="Options, comma separated"
                    defaultValue={(f.options ?? []).join(", ")}
                    onBlur={(e) =>
                      patchField(i, {
                        options: e.target.value
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <DefaultEditor field={f} onChange={(d) => patchField(i, { default: d })} />
                  <Input
                    className="h-8 text-[12px]"
                    placeholder="Helper text (optional)"
                    value={f.helper ?? ""}
                    onChange={(e) => patchField(i, { helper: e.target.value })}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className={row}>
          <label className={lbl}>Recommended actions</label>
          <Textarea
            value={draft.recommendedActions}
            onChange={(e) => update("recommendedActions", e.target.value)}
            className="text-[12px] min-h-[90px] font-mono"
            placeholder={"1. Verify...\n2. Check..."}
          />
        </div>

        <div className="flex items-center gap-2 pt-3 border-t border-border">
          {!isNew && (
            <Button
              type="button"
              variant="ghost"
              className="h-8 text-[12px] text-rose-500 hover:text-rose-600 hover:bg-rose-500/10"
              onClick={onDelete}
              disabled={busy}
            >
              <Trash2 className="w-3 h-3 mr-1" />
              Delete
            </Button>
          )}
          <div className="flex-1" />
          <Button type="button" variant="outline" className="h-8 text-[12px]" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" className="h-8 text-[12px]" onClick={handleSave} disabled={busy}>
            <Save className="w-3 h-3 mr-1.5" />
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </DialogContent>
  );
}

function toId(label: string, fallback: string) {
  const words = label
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return fallback;
  const id = words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("");
  return /^[A-Za-z]/.test(id) ? id : fallback;
}

/** Default value control matching the field type (checkbox default, select default, ...). */
function DefaultEditor({
  field,
  onChange,
}: {
  field: TemplateField;
  onChange: (v: TemplateField["default"]) => void;
}) {
  const cls = "h-8 text-[12px]";
  if (field.type === "checkbox")
    return (
      <label className="flex items-center gap-2 text-[11px] h-8">
        <input
          type="checkbox"
          checked={field.default === true}
          onChange={(e) => onChange(e.target.checked)}
          className="accent-violet-600"
        />
        Checked by default
      </label>
    );
  if (field.type === "select")
    return (
      <Select value={(field.default as string) || "none"} onValueChange={(v) => onChange(v === "none" ? undefined : v)}>
        <SelectTrigger className={cls}>
          <SelectValue placeholder="Default option" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No default option</SelectItem>
          {(field.options ?? []).map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  if (field.type === "multiselect")
    return (
      <div className="flex flex-wrap gap-1 items-center min-h-8">
        <span className="text-[11px] text-muted-foreground mr-1">Default:</span>
        {(field.options ?? []).map((o) => {
          const cur = Array.isArray(field.default) ? field.default : [];
          const on = cur.includes(o);
          return (
            <button
              key={o}
              type="button"
              onClick={() => onChange(on ? cur.filter((x) => x !== o) : [...cur, o])}
              className={cn(
                "px-1.5 py-0.5 rounded border text-[10px]",
                on ? "border-violet-500 bg-violet-500/10 text-violet-600" : "border-border",
              )}
            >
              {o}
            </button>
          );
        })}
      </div>
    );
  return (
    <Input
      className={cls}
      placeholder="Default value (optional)"
      value={(field.default as string) ?? ""}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
