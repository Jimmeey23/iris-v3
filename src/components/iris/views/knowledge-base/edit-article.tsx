"use client";

import * as React from "react";
import { toast } from "sonner";
import type { KnowledgeArticle } from "@/lib/iris/knowledge-base-data";
import { KB_SECTIONS } from "@/lib/iris/knowledge-base/compose";
import { KB_GENERAL_SUBCATEGORY } from "@/lib/iris/knowledge-base/groups";
import { kbCategoryLabel } from "@/lib/iris/knowledge-base/taxonomy";
import { TEMPLATE_MAP } from "@/lib/iris/templates";
import { cn } from "@/lib/utils";
import { ChevronRight, Edit2, Plus, Save, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Md } from "@/components/iris/views/knowledge-base/shared";

/** Outline managers can start a new article from (the reader styles these sections). */
const ARTICLE_OUTLINE = [
  `## ${KB_SECTIONS.glance}`,
  "- **Typical priority:** P2",
  "- **Owner:** ",
  "- **First response:** ",
  "- **Target resolution:** ",
  "",
  `## ${KB_SECTIONS.firstFive}`,
  "- ",
  "",
  `## ${KB_SECTIONS.diagnose}`,
  "- **What you see** - what to do",
  "",
  `## ${KB_SECTIONS.say}`,
  "> **Moment** - “Words to use”",
  "",
  `## ${KB_SECTIONS.dos}`,
  "- ",
  "",
  `## ${KB_SECTIONS.donts}`,
  "- ",
  "",
  `## ${KB_SECTIONS.closeOut}`,
  "- ",
].join("\n");

/* ------------------------------------------------------------------ */
/* Edit modal - full editable form                                     */
/* ------------------------------------------------------------------ */

export function EditArticleModal({
  article,
  isNew,
  categories,
  subcategoriesFor,
  busy,
  onSave,
  onCancel,
  onDelete,
}: {
  article: KnowledgeArticle;
  isNew: boolean;
  categories: string[];
  /** Suggested sub-categories for a category (taxonomy + ones already in use). */
  subcategoriesFor: (category: string) => string[];
  busy: boolean;
  onSave: (updated: KnowledgeArticle) => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = React.useState<KnowledgeArticle>({
    ...article,
    steps: [...article.steps],
    relatedTemplates: article.relatedTemplates ? [...article.relatedTemplates] : [],
  });
  const [newTemplate, setNewTemplate] = React.useState("");
  const [tagText, setTagText] = React.useState((article.tags ?? []).join(", "));
  const [preview, setPreview] = React.useState(false);

  const update = <K extends keyof KnowledgeArticle>(key: K, value: KnowledgeArticle[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };

  // Moving a guide to another category picks that category's first sub-category,
  // unless the current one also exists there.
  const changeCategory = (category: string) => {
    setDraft((d) => {
      const options = subcategoriesFor(category);
      const keep = d.subcategory && options.includes(d.subcategory);
      return { ...d, category, subcategory: keep ? d.subcategory : (options[0] ?? KB_GENERAL_SUBCATEGORY) };
    });
  };
  const subcategoryOptions = subcategoriesFor(draft.category);

  const updateStep = (index: number, value: string) => {
    const next = [...draft.steps];
    next[index] = value;
    update("steps", next);
  };

  const addStep = () => {
    update("steps", [...draft.steps, ""]);
  };

  const removeStep = (index: number) => {
    update(
      "steps",
      draft.steps.filter((_, i) => i !== index),
    );
  };

  const moveStep = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= draft.steps.length) return;
    const next = [...draft.steps];
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    update("steps", next);
  };

  const addRelatedTemplate = () => {
    const v = newTemplate.trim().toUpperCase();
    if (!v) return;
    if (!TEMPLATE_MAP[v]) {
      toast.error(`${v} isn't a template code - use a code like TPL-034`);
      return;
    }
    if (!draft.relatedTemplates?.includes(v)) update("relatedTemplates", [...(draft.relatedTemplates || []), v]);
    setNewTemplate("");
  };

  const removeRelatedTemplate = (t: string) => {
    update(
      "relatedTemplates",
      (draft.relatedTemplates || []).filter((x) => x !== t),
    );
  };

  const handleSave = () => {
    if (!draft.title.trim()) {
      toast.error("Title is required");
      return;
    }
    const cleanedSteps = draft.steps.map((s) => s.trim()).filter((s) => s.length > 0);
    if (cleanedSteps.length === 0 && !(draft.body ?? "").trim()) {
      toast.error("Add at least one step or a markdown body");
      return;
    }
    onSave({
      ...draft,
      id: draft.id.trim().toUpperCase(),
      title: draft.title.trim(),
      subcategory: draft.subcategory?.trim() || KB_GENERAL_SUBCATEGORY,
      body: draft.body ?? "",
      tags: tagText
        .split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
      summary: draft.summary.trim(),
      steps: cleanedSteps,
      prevention: draft.prevention?.trim() || undefined,
      escalation: draft.escalation?.trim() || undefined,
      relatedTemplates: draft.relatedTemplates && draft.relatedTemplates.length > 0 ? draft.relatedTemplates : undefined,
    });
  };

  return (
    <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto iris-scrollbar">
      <DialogHeader>
        <div className="flex items-center gap-2 mb-1">
          <Edit2 className="w-3.5 h-3.5 text-violet-500" />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{isNew ? "New Article" : "Edit Article"}</span>
        </div>
        <DialogTitle className="text-[16px] leading-tight">{draft.title || "Untitled Article"}</DialogTitle>
      </DialogHeader>

      <div className="space-y-4">
        {/* Title */}
        <div className="iris-edit-form-row">
          <label className="iris-edit-form-label">Title</label>
          <Input
            value={draft.title}
            onChange={(e) => update("title", e.target.value)}
            className="text-[13px] h-9"
            placeholder="e.g. Sound System Failure - Studio Audio Troubleshooting"
          />
        </div>

        {/* ID + Category */}
        <div className="grid grid-cols-2 gap-3">
          <div className="iris-edit-form-row">
            <label className="iris-edit-form-label">Article ID {isNew && <span className="font-normal">(auto if blank)</span>}</label>
            <Input
              disabled={!isNew}
              value={draft.id}
              onChange={(e) => update("id", e.target.value.toUpperCase())}
              className="text-[12px] font-mono h-9"
              placeholder="KB-XXX"
            />
          </div>
          <div className="iris-edit-form-row">
            <label className="iris-edit-form-label">Category</label>
            <select
              value={draft.category}
              onChange={(e) => changeCategory(e.target.value)}
              className="h-9 text-[12px] rounded-md border border-border bg-background px-2 w-full"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {kbCategoryLabel(c)}
                </option>
              ))}
              {/* Allow custom categories the user might add via a brand-new article */}
              {!categories.includes(draft.category) && <option value={draft.category}>{draft.category}</option>}
            </select>
          </div>
        </div>

        {/* Sub-category - the second step of the Knowledge Base drill-down */}
        <div className="iris-edit-form-row">
          <label className="iris-edit-form-label" htmlFor="iris-kb-subcategory">
            Sub-category <span className="font-normal">(pick one or type a new one)</span>
          </label>
          <Input
            id="iris-kb-subcategory"
            list="iris-kb-subcategories"
            value={draft.subcategory ?? ""}
            onChange={(e) => update("subcategory", e.target.value)}
            className="text-[12px] h-9"
            placeholder={subcategoryOptions[0] ?? KB_GENERAL_SUBCATEGORY}
          />
          <datalist id="iris-kb-subcategories">
            {subcategoryOptions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          {subcategoryOptions.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {subcategoryOptions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => update("subcategory", s)}
                  aria-pressed={draft.subcategory === s}
                  className={cn(
                    "px-2 py-0.5 text-[10px] rounded-full border transition-colors",
                    draft.subcategory === s
                      ? "bg-primary/10 border-primary/40 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground hover:bg-muted/60",
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Summary */}
        <div className="iris-edit-form-row">
          <label className="iris-edit-form-label">Summary</label>
          <Textarea
            value={draft.summary}
            onChange={(e) => update("summary", e.target.value)}
            className="text-[13px] min-h-[60px] resize-y"
            placeholder="One or two sentences describing what this article covers and when to use it."
          />
        </div>

        {/* Steps editor - the heart of the knowledge doc */}
        <div className="iris-edit-form-row">
          <label className="iris-edit-form-label">Troubleshooting Steps ({draft.steps.length})</label>
          <div className="iris-edit-field-list">
            {draft.steps.length === 0 && <div className="text-[11px] text-muted-foreground italic">No steps yet - add the first one below.</div>}
            {draft.steps.map((step, i) => (
              <div key={i} className="iris-edit-step-row">
                <div className="iris-edit-step-num">{i + 1}</div>
                <Textarea
                  value={step}
                  onChange={(e) => updateStep(i, e.target.value)}
                  className="text-[12px] min-h-[38px] resize-y"
                  placeholder={`Step ${i + 1} - what to do...`}
                />
                <div className="flex flex-col gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={() => moveStep(i, "up")}
                    disabled={i === 0}
                    title="Move up"
                  >
                    <ChevronRight className="w-3 h-3 -rotate-90" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={() => moveStep(i, "down")}
                    disabled={i === draft.steps.length - 1}
                    title="Move down"
                  >
                    <ChevronRight className="w-3 h-3 rotate-90" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0 text-muted-foreground hover:text-rose-500"
                    onClick={() => removeStep(i)}
                    title="Remove step"
                  >
                    <X className="w-3 h-3" />
                  </Button>
                </div>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="h-8 text-[11px] w-full" onClick={addStep}>
              <Plus className="w-3 h-3 mr-1.5" />
              Add Step
            </Button>
          </div>
        </div>

        {/* Markdown body */}
        <div className="iris-edit-form-row">
          <div className="flex items-center justify-between gap-2">
            <label className="iris-edit-form-label">Guide sections (markdown)</label>
            <div className="flex items-center gap-3">
              {!(draft.body ?? "").trim() && !preview && (
                <button type="button" className="text-[11px] text-primary hover:underline" onClick={() => update("body", ARTICLE_OUTLINE)}>
                  Insert outline
                </button>
              )}
              <button type="button" className="text-[11px] text-primary hover:underline" onClick={() => setPreview((p) => !p)}>
                {preview ? "Edit" : "Preview"}
              </button>
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground -mt-0.5">
            Sections titled {Object.values(KB_SECTIONS).map((h) => `“${h}”`).join(", ")} get special layouts in the reader. Mention TPL-… or KB-…
            codes to link them.
          </p>
          {preview ? (
            <div className="rounded-md border border-border p-3 min-h-[160px]">
              {(draft.body ?? "").trim() ? <Md text={draft.body ?? ""} /> : <span className="text-[13px] italic text-muted-foreground">Nothing to preview</span>}
            </div>
          ) : (
            <Textarea
              value={draft.body ?? ""}
              onChange={(e) => update("body", e.target.value)}
              className="text-[12px] min-h-[200px] resize-y font-mono"
              placeholder={"## First 5 minutes\n- What to check first\n\n## If you see… do this\n- **Symptom** - what to do"}
            />
          )}
        </div>

        {/* Tags */}
        <div className="iris-edit-form-row">
          <label className="iris-edit-form-label">Tags (comma separated)</label>
          <Input value={tagText} onChange={(e) => setTagText(e.target.value)} className="text-[12px] h-9" placeholder="ac, hvac, urgent" />
        </div>

        {/* Prevention */}
        <div className="iris-edit-form-row">
          <label className="iris-edit-form-label">Prevention (optional)</label>
          <Textarea
            value={draft.prevention || ""}
            onChange={(e) => update("prevention", e.target.value)}
            className="text-[12px] min-h-[50px] resize-y"
            placeholder="How to prevent this issue from recurring."
          />
        </div>

        {/* Escalation */}
        <div className="iris-edit-form-row">
          <label className="iris-edit-form-label">Escalation Criteria (optional)</label>
          <Textarea
            value={draft.escalation || ""}
            onChange={(e) => update("escalation", e.target.value)}
            className="text-[12px] min-h-[50px] resize-y"
            placeholder="When to escalate this issue and to whom."
          />
        </div>

        {/* Related templates */}
        <div className="iris-edit-form-row">
          <label className="iris-edit-form-label">Related Templates ({draft.relatedTemplates?.length || 0})</label>
          <div className="iris-edit-field-list">
            {draft.relatedTemplates && draft.relatedTemplates.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {draft.relatedTemplates.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded-md bg-primary/10 text-primary font-medium"
                    title={TEMPLATE_MAP[t]?.title ?? "Unknown template"}
                  >
                    {t}
                    {TEMPLATE_MAP[t] && <span className="font-normal text-primary/80 max-w-[180px] truncate">· {TEMPLATE_MAP[t].title}</span>}
                    <button type="button" onClick={() => removeRelatedTemplate(t)} className="hover:text-rose-500" title="Remove">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="iris-edit-field-row">
              <Input
                value={newTemplate}
                onChange={(e) => setNewTemplate(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addRelatedTemplate();
                  }
                }}
                placeholder="Add a related template code (e.g. TPL-034)"
                className="text-[12px] h-8"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-[11px] shrink-0"
                onClick={addRelatedTemplate}
                disabled={!newTemplate.trim()}
              >
                <Plus className="w-3 h-3 mr-1" />
                Add
              </Button>
            </div>
          </div>
        </div>

        {/* Actions */}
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
