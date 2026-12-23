"use client";

import * as React from "react";
import { useAppStore } from "@/lib/iris/store";
import { ticketsApi } from "@/lib/iris/live-data";
import { STUDIOS, DEPARTMENTS, EMPLOYEES, DEPT_MAP } from "@/lib/iris/types";
import { MultiSelect } from "@/components/iris/multi-select";
import type { TicketTemplate, TemplateField } from "@/lib/iris/templates";
import {
  resolveTemplateForm,
  initialFieldValues,
  isFieldFilled,
  formatFieldValue,
  PRIORITY_TO_FORM,
} from "@/lib/iris/template-form";
import { toast } from "sonner";
import { REQUESTED_OUTCOMES } from "@/lib/iris/template-types";
import {
  IRIS_STUDIOS,
  IRIS_DEPARTMENTS,
  CATEGORY_MAP,
  CATEGORIES,
  CLASS_FORMATS,
  STUDIO_AREAS,
  SYSTEMS,
  OCCURRED_OPTIONS,
  REPORTED_BY_OPTIONS,
  TRAINERS,
  MEMBERSHIPS,
  STUDIO_LAYOUTS,
  inferPriority,
  inferDepartment,
} from "@/lib/iris/iris-constants";
import { cn } from "@/lib/utils";
import { TrainerSelect } from "@/components/iris/trainer-select";
import { slaPreview } from "@/lib/iris/sla-display";
import { pinWhen } from "@/lib/iris/when";
import { realMomenceId } from "@/lib/iris/momence-id";
import { uploadAttachments } from "@/lib/iris/attachments";
import { AttachmentField } from "@/components/iris/attachment-picker";
import { MomenceSearchField, MomenceEntity } from "@/components/iris/momence-search-field";
import {
  X,
  ChevronRight,
  ChevronLeft,
  Check,
  FileText,
  Sparkles,
  User,
  Building2,
  Tag,
  Calendar,
  AlertTriangle,
  Zap,
  Send,
  Plus,
  RotateCcw,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface FormData {
  title: string;
  summary: string;
  category: string;
  subcategory: string;
  studio: string;
  area: string;
  priority: string;
  severity: string;
  affectedClient: string;
  clientMomenceId: string;
  membershipType: string;
  trainer: string;
  classFormat: string;
  system: string;
  occurred: string;
  reportedBy: string;
  memberContact: string;
  paymentAmount: string;
  paymentMethod: string;
  paymentReference: string;
  sessionTime: string;
  additionalContext: string;
  requestedOutcome: string;
}

const FORM_PRIORITY = { critical: "P0", high: "P1", medium: "P2", low: "P3" } as const;
/** Money questions belong to the issue, not the category: Stripe and Razorpay sit under Operating Systems. */
const isPaymentIssue = (category: string, subcategory: string) =>
  /stripe|razorpay|payment|charge|debit|receipt|invoice|refund|renewal|cash|pos system|billing|pricing|price/i.test(subcategory) || category === "Pricing and Memberships";

const DEPT_CODE: Record<string, string> = {
  training: "TRN", operations: "OPS", "sales-client-servicing": "SCS", marketing: "MKT", management: "MGT", accounts: "PAY",
};
const BASE_STEPS = [
  { id: "issue", title: "Describe Issue", icon: FileText, desc: "What happened?" },
  { id: "category", title: "Classify", icon: Tag, desc: "Category & subcategory" },
  { id: "location", title: "Location", icon: Building2, desc: "Where is it?" },
  { id: "people", title: "People", icon: User, desc: "Who's involved?" },
  { id: "details", title: "Details", icon: Zap, desc: "Additional context" },
  { id: "review", title: "Review", icon: Check, desc: "Confirm & submit" },
];

const TEMPLATE_STEP = { id: "template", title: "Template details", icon: Wand2, desc: "Fields this template collects" };

/**
 * Structured intake form. When `template` is given the form opens already
 * populated from it: category, subcategory, priority, severity, department,
 * studio/area restrictions and the template's own field set (with defaults)
 * as an extra "Template details" step.
 */
export function DynamicFormIntake({ onClose, template }: { onClose: () => void; template?: TicketTemplate | null }) {
  const { setCurrentView, setConversationState } = useAppStore();
  const tplForm = React.useMemo(() => (template ? resolveTemplateForm(template) : null), [template]);
  const steps = React.useMemo(() => {
    if (!tplForm || tplForm.fields.length === 0) return BASE_STEPS;
    const i = BASE_STEPS.findIndex((x) => x.id === "location") + 1;
    return [...BASE_STEPS.slice(0, i), TEMPLATE_STEP, ...BASE_STEPS.slice(i)];
  }, [tplForm]);
  const [step, setStep] = React.useState(0);
  const [extraDepts, setExtraDepts] = React.useState<string[]>([]);
  const [owners, setOwners] = React.useState<string[]>([]);
  const [templateValues, setTemplateValues] = React.useState<Record<string, string | boolean | string[]>>(() =>
    tplForm ? initialFieldValues(tplForm.fields) : {},
  );
  // Department code from the template (e.g. "MEM"); cleared once the user reclassifies.
  const [deptOverride, setDeptOverride] = React.useState<string>(template?.departmentCode ?? "");
  const [form, setForm] = React.useState<FormData>({
    title: tplForm?.titlePrefill ?? template?.title ?? "",
    summary: "",
    category: tplForm?.category ?? "",
    subcategory: tplForm?.subcategory ?? "",
    studio: tplForm?.studio ?? (tplForm?.studioOptions?.length === 1 ? tplForm.studioOptions[0] : ""),
    area: tplForm?.area ?? "",
    priority: template ? PRIORITY_TO_FORM[template.defaultPriority] : "",
    severity: template?.defaultSeverity ?? "",
    affectedClient: "",
    clientMomenceId: "",
    membershipType: "",
    trainer: "",
    classFormat: "",
    system: tplForm?.system ?? "",
    occurred: tplForm?.occurred ?? "",
    reportedBy: tplForm?.reportedBy ?? "",
    memberContact: "",
    paymentAmount: "",
    paymentMethod: "",
    paymentReference: "",
    sessionTime: "",
    additionalContext: "",
    requestedOutcome: tplForm?.requestedOutcome ?? "",
  });

  const updateForm = (field: keyof FormData, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  // Picking a subcategory re-infers priority/department. A template's own
  // priority and department stay in force until the user changes the classification.
  const chooseSubcategory = (sub: string) => {
    setForm((prev) => ({ ...prev, subcategory: sub, priority: inferPriority(sub) }));
    setDeptOverride("");
  };
  const chooseCategory = (cat: string) => {
    setForm((prev) => ({ ...prev, category: cat, subcategory: "" }));
    setDeptOverride("");
  };

  const studioChoices = React.useMemo(
    () => (tplForm?.studioOptions?.length ? IRIS_STUDIOS.filter((s) => tplForm.studioOptions!.includes(s.name)) : [...IRIS_STUDIOS]),
    [tplForm],
  );

  const availableAreas = React.useMemo(() => {
    if (tplForm?.areaOptions?.length) return [...tplForm.areaOptions];
    if (!form.studio) return [...STUDIO_AREAS];
    const studioKey = IRIS_STUDIOS.find((s) => s.name === form.studio)?.id;
    if (studioKey && STUDIO_LAYOUTS[studioKey]) {
      return [...STUDIO_LAYOUTS[studioKey].rooms.map((r) => r.name), "Reception / lobby", "Staircase / corridor", "Parking / valet"];
    }
    return [...STUDIO_AREAS];
  }, [form.studio, tplForm]);

  const availableSubcategories = React.useMemo(() => {
    return form.category ? CATEGORY_MAP[form.category] || [] : [];
  }, [form.category]);

  const computedDepartment = React.useMemo(() => {
    return form.category ? inferDepartment(form.category) : "";
  }, [form.category]);
  // Human-readable department: the template's (live DEPARTMENTS) or the inferred routing queue.
  const departmentName =
    (deptOverride && DEPT_MAP[deptOverride]?.name) || IRIS_DEPARTMENTS.find((d) => d.id === computedDepartment)?.name || "";

  const computedSLA = form.priority ? slaPreview(FORM_PRIORITY[form.priority as keyof typeof FORM_PRIORITY] ?? "P2") : null;

  const [submitting, setSubmitting] = React.useState(false);
  // One key per open form: pressing Create again after a timeout returns the first ticket.
  const idempotencyKey = React.useRef(`form-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`);
  const [files, setFiles] = React.useState<File[]>([]);
  const [pristine] = React.useState(() => JSON.stringify([form, templateValues]));
  const dirty = files.length > 0 || owners.length > 0 || JSON.stringify([form, templateValues]) !== pristine;
  const requestClose = () => {
    if (submitting) return;
    if (!dirty || window.confirm("Close this form? What you've entered will be lost.")) onClose();
  };
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const canProceed = React.useMemo(() => {
    switch (steps[step].id) {
      case "issue": return form.title.trim().length > 5 && form.summary.trim().length > 12;
      case "category": return form.category && form.subcategory;
      case "location": return form.studio;
      case "template": return (tplForm?.fields ?? []).every((f) => !f.required || isFieldFilled(f, templateValues[f.id]));
      case "people": return true; // Optional
      case "details": return true; // Optional
      case "review": return true;
      default: return false;
    }
  }, [step, form, steps, tplForm, templateValues]);

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    const DEPT = DEPT_CODE;
    const PRIORITY: Record<string, string> = { critical: "P0", high: "P1", medium: "P2", low: "P3" };
    const studio = STUDIOS.find((s) => s.name === form.studio);
    const templateExtras: Array<[string, string]> = (tplForm?.fields ?? []).map((f) => [f.label, formatFieldValue(templateValues[f.id])]);
    const extras: Array<[string, string]> = [
      ...templateExtras,
      ["Area", form.area], ["Trainer", form.trainer], ["Class format", form.classFormat], ["System", form.system],
      ["When", pinWhen(form.occurred)], ["Session", form.sessionTime], ["Payment", [form.paymentAmount, form.paymentMethod, form.paymentReference].filter(Boolean).join(" · ")],
      ["Requested outcome", form.requestedOutcome], ["Additional context", form.additionalContext],
    ];
    const details = extras.filter(([, v]) => v && v.trim()).map(([k, v]) => `${k}: ${v.trim()}`).join("\n");
    try {
      const t = await ticketsApi.create({
        title: form.title,
        description: [form.summary.trim(), details].filter(Boolean).join("\n\n"),
        category: form.category,
        subcategory: form.subcategory,
        priority: PRIORITY[form.priority] ?? "P2",
        severity: form.severity,
        studioCode: studio?.code,
        departmentCode: deptOverride && DEPT_MAP[deptOverride] ? deptOverride : DEPT[computedDepartment],
        departmentCodes: [...new Set([deptOverride && DEPT_MAP[deptOverride] ? deptOverride : DEPT[computedDepartment], ...extraDepts].filter(Boolean))],
        assigneeIds: owners,
        affectedClient: form.affectedClient,
        clientMomenceId: realMomenceId(form.clientMomenceId),
        idempotencyKey: idempotencyKey.current,
        // An owner picked here is a decision, not a suggestion: standing rules don't replace it.
        ...(owners.length ? { manualRouting: true, assigneeId: owners[0] } : {}),
        recommendedResolution: [form.requestedOutcome, template?.recommendedActions].filter(Boolean).join("\n\n") || undefined,
        source: "form_intake",
        tags: [form.category, form.subcategory, template?.code].filter(Boolean),
        collectedInfo: {
          ...form,
          occurred: pinWhen(form.occurred),
          ...(template ? { templateCode: template.code, templateFields: Object.fromEntries(templateExtras.filter(([, v]) => v)) } : {}),
        },
      });
      toast.success(`Ticket ${t.ticketId} created`);
      if (files.length) {
        const up = await uploadAttachments(t.id, files);
        up.failed.forEach((m) => toast.error(`Ticket created, but a file wasn't attached. ${m}`, { duration: 10000 }));
      }
      setCurrentView("all_tickets");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the ticket");
    } finally {
      setSubmitting(false);
    }
  };

  const progressPct = ((step + 1) / steps.length) * 100;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/60 backdrop-blur-md" onClick={requestClose}>
      <div
        className="bg-card border border-border rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col iris-shadow-hero iris-scale-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-border bg-gradient-to-r from-violet-500/5 to-indigo-500/5 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-white" />
            </div>
            <div className="flex-1">
              <div className="text-[14px] font-semibold">{template ? template.title : "Dynamic Form Intake"}</div>
              <div className="text-[11px] text-muted-foreground">
                {template ? `Template ${template.code} · structured intake` : "Structured form - alternative to AI chat"}
              </div>
            </div>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Close form" onClick={requestClose}>
              <X className="w-4 h-4" />
            </Button>
          </div>

          {/* Progress bar */}
          <div className="mt-3 flex items-center gap-1">
            {steps.map((s, i) => (
              <React.Fragment key={s.id}>
                <button
                  onClick={() => i < step && setStep(i)}
                  className={cn(
                    "flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium transition-all",
                    i === step ? "bg-violet-500/15 text-violet-600 dark:text-violet-400" :
                    i < step ? "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10" :
                    "text-muted-foreground/50"
                  )}
                >
                  {i < step ? <Check className="w-3 h-3" /> : <s.icon className="w-3 h-3" />}
                  <span className="hidden sm:inline">{s.title}</span>
                </button>
                {i < steps.length - 1 && <ChevronRight className="w-3 h-3 text-muted-foreground/40" />}
              </React.Fragment>
            ))}
          </div>
          <div className="mt-2 h-1 rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-gradient-to-r from-violet-500 to-indigo-500 rounded-full transition-all duration-300" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto iris-scrollbar p-5">
          {/* Step 1: Issue Description */}
          {steps[step].id === "issue" && (
            <div className="space-y-4">
              {template && (
                <div className="p-3 rounded-lg bg-gradient-to-br from-violet-500/10 to-indigo-500/5 border border-violet-500/20 flex items-start gap-2.5">
                  <Wand2 className="w-4 h-4 text-violet-500 mt-0.5 shrink-0" />
                  <div className="text-[11px] leading-relaxed">
                    <div className="text-[12px] font-semibold">
                      Template applied: <span className="font-mono">{template.code}</span> - {template.title}
                    </div>
                    <div className="text-muted-foreground">
                      Category, subcategory, priority ({template.defaultPriority}), department and {tplForm?.fields.length ?? 0} template field
                      {(tplForm?.fields.length ?? 0) === 1 ? "" : "s"} are pre-filled. Adjust anything that does not fit this case.
                    </div>
                  </div>
                </div>
              )}
              <StepHeader icon={FileText} title="Describe the Issue" desc="Tell us what happened in your own words" />
              <FormField label="Title" required hint="A clear, concise title for this ticket">
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => updateForm("title", e.target.value)}
                  placeholder="e.g. AC not working in Studio 2"
                  className="w-full h-10 px-3 text-[13px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 transition-all"
                />
              </FormField>
              <FormField label="Summary" required hint="Describe what happened in detail (min 12 characters)">
                <textarea
                  value={form.summary}
                  onChange={(e) => updateForm("summary", e.target.value)}
                  placeholder="The air conditioning in Studio 2 stopped working during the 9 AM class. Clients were uncomfortable..."
                  rows={4}
                  className="w-full px-3 py-2 text-[13px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 transition-all resize-none"
                />
                <div className="mt-1 text-[10px] text-muted-foreground tabular-nums">{form.summary.trim().length} chars · {form.summary.trim().split(/\s+/).filter(Boolean).length} words</div>
              </FormField>
              <FormField label="When did this occur?" hint="Approximate timing">
                <OptionButtons options={[...OCCURRED_OPTIONS]} value={form.occurred} onChange={(v) => updateForm("occurred", v)} />
              </FormField>
              <FormField label="How was this reported?" hint="Source of the report">
                <OptionButtons options={[...REPORTED_BY_OPTIONS]} value={form.reportedBy} onChange={(v) => updateForm("reportedBy", v)} />
              </FormField>
            </div>
          )}

          {/* Step 2: Category */}
          {steps[step].id === "category" && (
            <div className="space-y-4">
              <StepHeader icon={Tag} title="Classify the Issue" desc="Select category and subcategory" />
              <FormField label="Category" required hint="Main issue category">
                <div className="grid grid-cols-2 gap-1.5">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => chooseCategory(cat)}
                      className={cn(
                        "p-2.5 rounded-lg border text-[11px] font-medium text-left transition-all",
                        form.category === cat ? "border-violet-500 bg-violet-500/10 text-violet-600 dark:text-violet-400" : "border-border hover:border-violet-500/30 hover:bg-violet-500/5"
                      )}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </FormField>
              {form.category && (
                <FormField label="Subcategory" required hint={`Specific issue type under ${form.category}`}>
                  <div className="grid grid-cols-2 gap-1.5 max-h-[280px] overflow-y-auto iris-scrollbar p-1">
                    {availableSubcategories.map((sub) => (
                      <button
                        key={sub}
                        onClick={() => chooseSubcategory(sub)}
                        className={cn(
                          "p-2 rounded-md border text-[11px] text-left transition-all",
                          form.subcategory === sub ? "border-violet-500 bg-violet-500/10 text-violet-600 dark:text-violet-400" : "border-border hover:border-violet-500/30 hover:bg-violet-500/5"
                        )}
                      >
                        {sub}
                      </button>
                    ))}
                  </div>
                </FormField>
              )}
              {form.subcategory && (
                <div className="p-3 rounded-lg bg-gradient-to-br from-violet-500/10 to-indigo-500/5 border border-violet-500/20">
                  <div className="flex items-center gap-3">
                    <div className="flex-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-0.5">Auto-detected Priority</div>
                      <div className="flex items-center gap-2">
                        <Badge className={cn(
                          "text-[10px] font-bold",
                          form.priority === "critical" ? "bg-rose-500/15 text-rose-600" :
                          form.priority === "high" ? "bg-amber-500/15 text-amber-600" :
                          form.priority === "medium" ? "bg-sky-500/15 text-sky-600" :
                          "bg-emerald-500/15 text-emerald-600"
                        )}>
                          {form.priority.toUpperCase()}
                        </Badge>
                        <span className="text-[11px] text-muted-foreground">→ Routed to: <span className="font-semibold text-foreground">{departmentName}</span></span>
                      </div>
                    </div>
                    <Sparkles className="w-4 h-4 text-violet-500" />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 3: Location */}
          {steps[step].id === "location" && (
            <div className="space-y-4">
              <StepHeader icon={Building2} title="Location" desc="Where is the issue occurring?" />
              <FormField label="Studio" required hint="Which studio is affected">
                <div className="grid grid-cols-1 gap-1.5">
                  {studioChoices.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => updateForm("studio", s.name)}
                      className={cn(
                        "flex items-center gap-3 p-2.5 rounded-lg border text-left transition-all",
                        form.studio === s.name ? "border-violet-500 bg-violet-500/10" : "border-border hover:border-violet-500/30 hover:bg-violet-500/5"
                      )}
                    >
                      <Building2 className={cn("w-4 h-4", form.studio === s.name ? "text-violet-500" : "text-muted-foreground")} />
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-medium truncate">{s.name}</div>
                        <div className="text-[10px] text-muted-foreground">{s.city} · {s.region}</div>
                      </div>
                      {s.momenceLocationId && (
                        <Badge variant="outline" className="text-[9px] h-4 px-1 bg-emerald-500/10 text-emerald-600 border-emerald-500/20">
                          Momence
                        </Badge>
                      )}
                    </button>
                  ))}
                </div>
              </FormField>
              {form.studio && (
                <FormField label="Specific Area" hint="Where exactly in the studio?">
                  <OptionButtons options={availableAreas} value={form.area} onChange={(v) => updateForm("area", v)} />
                </FormField>
              )}
              {form.area && STUDIO_LAYOUTS[IRIS_STUDIOS.find((s) => s.name === form.studio)?.id || ""] && (
                <div className="p-2.5 rounded-lg bg-sky-500/5 border border-sky-500/20">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400 mb-1">Room Details</div>
                  {STUDIO_LAYOUTS[IRIS_STUDIOS.find((s) => s.name === form.studio)?.id || ""].rooms
                    .filter((r) => r.name === form.area)
                    .map((r) => (
                      <div key={r.name} className="text-[11px] text-muted-foreground">{r.description}</div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Template step: the exact field set the chosen template defines */}
          {steps[step].id === "template" && tplForm && (
            <div className="space-y-4">
              <StepHeader icon={Wand2} title={template?.title ?? "Template details"} desc={`${tplForm.fields.length} field${tplForm.fields.length === 1 ? "" : "s"} defined by template ${template?.code ?? ""}`} />
              {tplForm.fields.map((f) => (
                <FormField key={f.id} label={f.label} required={f.required} hint={f.helper}>
                  <TemplateFieldInput
                    field={f}
                    value={templateValues[f.id]}
                    onChange={(v) => setTemplateValues((prev) => ({ ...prev, [f.id]: v }))}
                  />
                </FormField>
              ))}
            </div>
          )}

          {/* Step 4: People */}
          {steps[step].id === "people" && (
            <div className="space-y-4">
              <StepHeader icon={User} title="People Involved" desc="Who is affected? (Optional but helpful)" />
              <FormField label="Affected Member" hint="Search their Momence profile">
                <MomenceSearchField
                  type="momence_member"
                  placeholder="Search by name, phone, or email..."
                  onSelect={(entity: MomenceEntity) => setForm((prev) => ({ ...prev, affectedClient: entity.name, clientMomenceId: realMomenceId(entity.id) ?? "" }))}
                />
              </FormField>
              {form.affectedClient && (
                <FormField label="Membership Type" hint="Choose the one on their account">
                  <select
                    value={form.membershipType}
                    onChange={(e) => updateForm("membershipType", e.target.value)}
                    className="w-full h-10 px-3 text-[12px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500"
                  >
                    <option value="">Select membership...</option>
                    {MEMBERSHIPS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </FormField>
              )}
              <FormField label="Trainer (if relevant)" hint="Select from trainer directory">
                <TrainerSelect value={form.trainer} onChange={(v) => updateForm("trainer", v)} options={TRAINERS} />
              </FormField>
              <FormField label="Class Format (if relevant)" hint="What type of class">
                <select
                  value={form.classFormat}
                  onChange={(e) => updateForm("classFormat", e.target.value)}
                  className="w-full h-10 px-3 text-[12px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500"
                >
                  <option value="">Select format...</option>
                  {CLASS_FORMATS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </FormField>
            </div>
          )}

          {/* Step 5: Details */}
          {steps[step].id === "details" && (
            <div className="space-y-4">
              <StepHeader icon={Zap} title="Additional Details" desc="Any other context that would help" />
              {form.category === "Tech Issues" || form.category === "Operating Systems" ? (
                <FormField label="Affected System" hint="Which system is involved">
                  <OptionButtons options={[...SYSTEMS]} value={form.system} onChange={(v) => updateForm("system", v)} />
                </FormField>
              ) : null}
              {isPaymentIssue(form.category, form.subcategory) ? (
                <>
                  <FormField label="Payment Amount (if relevant)" hint="Amount in question">
                    <input
                      type="text"
                      value={form.paymentAmount}
                      onChange={(e) => updateForm("paymentAmount", e.target.value)}
                      placeholder="e.g. ₹3,500"
                      className="w-full h-10 px-3 text-[13px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500"
                    />
                  </FormField>
                  <FormField label="Payment Method" hint="How was the payment made">
                    <OptionButtons options={["UPI", "Credit Card", "Debit Card", "Net Banking", "Cash"]} value={form.paymentMethod} onChange={(v) => updateForm("paymentMethod", v)} />
                  </FormField>
                  <FormField label="Payment Reference" hint="Transaction ID or bank reference">
                    <input
                      type="text"
                      value={form.paymentReference}
                      onChange={(e) => updateForm("paymentReference", e.target.value)}
                      placeholder="e.g. 884329176543210"
                      className="w-full h-10 px-3 text-[13px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500 font-mono"
                    />
                  </FormField>
                </>
              ) : null}
              <FormField label="Severity" hint="Business impact of the issue">
                <OptionButtons options={["Critical", "High", "Medium", "Low", "Not sure"]} value={form.severity} onChange={(v) => updateForm("severity", v)} />
              </FormField>
              <FormField label="Additional Context" hint="Anything else we should know">
                <textarea
                  value={form.additionalContext}
                  onChange={(e) => updateForm("additionalContext", e.target.value)}
                  placeholder="Any other details that would help with investigation or resolution..."
                  rows={3}
                  className="w-full px-3 py-2 text-[13px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500 resize-none"
                />
              </FormField>
              <FormField label="Photos or files" hint="Up to 6 files, 4 MB each">
                <AttachmentField files={files} onFiles={setFiles} />
              </FormField>
              <FormField label="Requested Outcome" hint="What resolution would you like?">
                <OptionButtons
                  options={REQUESTED_OUTCOMES}
                  value={form.requestedOutcome}
                  onChange={(v) => updateForm("requestedOutcome", v)}
                />
              </FormField>
            </div>
          )}

          {/* Step 6: Review */}
          {steps[step].id === "review" && (
            <div className="space-y-4">
              <StepHeader icon={Check} title="Review & Submit" desc="Confirm the details before creating the ticket" />
              <div className="iris-card-elevated p-4 space-y-3">
                <ReviewRow label="Title" value={form.title} />
                <ReviewRow label="Summary" value={form.summary} multiline />
                <div className="grid grid-cols-2 gap-3">
                  <ReviewRow label="Category" value={form.category} />
                  <ReviewRow label="Subcategory" value={form.subcategory} />
                  <ReviewRow label="Studio" value={form.studio} />
                  <ReviewRow label="Area" value={form.area || "-"} />
                  <ReviewRow label="Priority" value={form.priority.toUpperCase()} highlight={form.priority} />
                  <ReviewRow label="Department" value={departmentName || "-"} />
                  {form.severity && <ReviewRow label="Severity" value={form.severity} />}
                  {template && <ReviewRow label="Template" value={`${template.code} - ${template.title}`} />}
                  {form.affectedClient && <ReviewRow label="Client" value={form.affectedClient} />}
                  {form.membershipType && <ReviewRow label="Membership" value={form.membershipType} />}
                  {form.trainer && <ReviewRow label="Trainer" value={form.trainer} />}
                  {form.classFormat && <ReviewRow label="Class Format" value={form.classFormat} />}
                  {form.occurred && <ReviewRow label="Occurred" value={form.occurred} />}
                  {form.reportedBy && <ReviewRow label="Reported By" value={form.reportedBy} />}
                </div>
                {tplForm && tplForm.fields.length > 0 && (
                  <div className="pt-2 border-t border-border grid grid-cols-2 gap-3">
                    {tplForm.fields.map((f) => (
                      <ReviewRow key={f.id} label={f.label} value={formatFieldValue(templateValues[f.id]) || "-"} />
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border">
                  <div>
                    <div className="text-[10px] font-medium text-muted-foreground mb-1">Also involve departments (optional)</div>
                    <MultiSelect size="md" value={extraDepts} onChange={setExtraDepts}
                      options={DEPARTMENTS.filter((d) => d.code !== DEPT_CODE[computedDepartment]).map((d) => ({ value: d.code, label: d.name, hint: d.code }))}
                      placeholder="None" />
                  </div>
                  <div>
                    <div className="text-[10px] font-medium text-muted-foreground mb-1">Owners (optional, otherwise auto-assigned)</div>
                    <MultiSelect size="md" value={owners} onChange={setOwners}
                      options={EMPLOYEES.map((e) => ({ value: e.id, label: e.name, hint: e.departmentCode }))}
                      placeholder="Auto-assign" />
                  </div>
                </div>
                {computedSLA && (
                  <div className="pt-2 border-t border-border">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">SLA Resolution Target</div>
                        <div className="text-[14px] font-bold text-violet-600 dark:text-violet-400">{computedSLA.resolution}</div>
                        <div className="text-[11px] text-muted-foreground">Due {computedSLA.resolveByLabel} · first response within {computedSLA.response}</div>
                      </div>
                      <Sparkles className="w-5 h-5 text-violet-500" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border bg-muted/30 shrink-0 flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-[12px]"
            onClick={() => step > 0 ? setStep(step - 1) : requestClose()}
          >
            <ChevronLeft className="w-3 h-3 mr-1" />
            {step === 0 ? "Cancel" : "Back"}
          </Button>
          <div className="flex-1" />
          <div className="text-[10px] text-muted-foreground">
            Step {step + 1} of {steps.length}
          </div>
          {step < steps.length - 1 ? (
            <Button
              size="sm"
              className="h-8 text-[12px] iris-btn-premium"
              disabled={!canProceed}
              onClick={() => setStep(step + 1)}
            >
              Next
              <ChevronRight className="w-3 h-3 ml-1" />
            </Button>
          ) : (
            <Button
              size="sm"
              className="h-8 text-[12px] iris-btn-premium iris-action-shimmer"
              onClick={handleSubmit}
              disabled={submitting}
            >
              <Send className="w-3 h-3 mr-1" />
              Create Ticket
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function TemplateFieldInput({
  field, value, onChange,
}: {
  field: TemplateField;
  value: string | boolean | string[] | undefined;
  onChange: (v: string | boolean | string[]) => void;
}) {
  const inputCls = "w-full h-10 px-3 text-[13px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 transition-all";
  switch (field.type) {
    case "textarea":
      return <textarea value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} rows={3} className="w-full px-3 py-2 text-[13px] rounded-lg border border-border bg-card focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 resize-none" />;
    case "number":
      return <input type="number" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} className={inputCls} />;
    case "date":
      return <input type="date" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} className={inputCls} />;
    case "select":
      return <OptionButtons options={field.options ?? []} value={(value as string) ?? ""} onChange={onChange} />;
    case "multiselect": {
      const sel = Array.isArray(value) ? value : [];
      return (
        <div className="flex flex-wrap gap-1.5">
          {(field.options ?? []).map((opt) => {
            const on = sel.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() => onChange(on ? sel.filter((x) => x !== opt) : [...sel, opt])}
                className={cn("px-2.5 py-1.5 rounded-md border text-[11px] font-medium transition-all", on ? "border-violet-500 bg-violet-500/10 text-violet-600 dark:text-violet-400" : "border-border hover:border-violet-500/30 hover:bg-violet-500/5")}
              >
                {on && <Check className="w-3 h-3 inline mr-1" />}{opt}
              </button>
            );
          })}
        </div>
      );
    }
    case "checkbox":
      return (
        <label className="inline-flex items-center gap-2 text-[12px] cursor-pointer select-none">
          <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-violet-600" />
          {value === true ? "Yes" : "No"}
        </label>
      );
    default:
      return <input type="text" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} className={inputCls} />;
  }
}

function StepHeader({ icon: Icon, title, desc }: { icon: React.ComponentType<{ className?: string }>; title: string; desc: string }) {
  return (
    <div className="flex items-center gap-3 pb-3 border-b border-border">
      <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-violet-500/15 to-indigo-500/10 flex items-center justify-center">
        <Icon className="w-4 h-4 text-violet-600 dark:text-violet-400" />
      </div>
      <div>
        <div className="text-[14px] font-semibold">{title}</div>
        <div className="text-[11px] text-muted-foreground">{desc}</div>
      </div>
    </div>
  );
}

function FormField({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1.5">
        <label className="text-[12px] font-semibold">{label}{required && <span className="text-rose-500">*</span>}</label>
        {hint && <span className="text-[10px] text-muted-foreground">- {hint}</span>}
      </div>
      {children}
    </div>
  );
}

function OptionButtons({ options, value, onChange }: { options: readonly string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => (
        <button
          key={opt}
          onClick={() => onChange(opt)}
          className={cn(
            "px-2.5 py-1.5 rounded-md border text-[11px] font-medium transition-all",
            value === opt ? "border-violet-500 bg-violet-500/10 text-violet-600 dark:text-violet-400" : "border-border hover:border-violet-500/30 hover:bg-violet-500/5"
          )}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}

function ReviewRow({ label, value, multiline, highlight }: { label: string; value: string; multiline?: boolean; highlight?: string }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-0.5">{label}</div>
      <div className={cn(
        "text-[12px] font-medium",
        multiline && "leading-relaxed",
        highlight === "critical" && "text-rose-600 dark:text-rose-400",
        highlight === "high" && "text-amber-600 dark:text-amber-400",
        highlight === "medium" && "text-sky-600 dark:text-sky-400",
        highlight === "low" && "text-emerald-600 dark:text-emerald-400"
      )}>
        {value || "-"}
      </div>
    </div>
  );
}
