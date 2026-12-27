"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CATEGORY_MAP } from "@/lib/iris/iris-constants";
import {
  type Bundle,
  CITIES,
  useS,
  withCurrent,
  NativeSelect,
  AutoInput,
  deptOptions,
  SettingsCard,
  ReadOnlyNote,
  AddButton,
  AddForm,
  Field,
  IconButton,
} from "@/components/iris/views/settings/shared";

// ── Routing condition builder ────────────────────────────────────────────────
type Clause = { join: "AND" | "OR"; field: string; op: string; value: string };

const COND_FIELDS: Record<string, { label: string; values: (d: Bundle) => string[] }> = {
  category: { label: "Category", values: () => Object.keys(CATEGORY_MAP) },
  subcategory: { label: "Subcategory", values: () => Object.values(CATEGORY_MAP).flat() },
  source: { label: "Source", values: () => ["manual", "ai_assistant", "email", "webhook", "form_intake", "voice"] },
  studio: { label: "Studio", values: (d) => d.studios.map((x) => x.code) },
  "studio.city": { label: "Studio city", values: () => CITIES },
  department: { label: "Department", values: (d) => d.departments.map((x) => x.code) },
  priority: { label: "Ticket priority", values: () => ["P0", "P1", "P2", "P3"] },
  tags: { label: "Tag", values: () => ["vip", "urgent", "recurring", "equipment", "billing", "hvac"] },
};

const parseCondition = (c: string): Clause[] => {
  const tokens = c.split(/\s+(AND|OR)\s+(?=[a-zA-Z0-9_.]+\s*(?:~=|!=|>=|<=|=))/i);
  const out: Clause[] = [];
  for (let i = 0; i < tokens.length; i += 2) {
    const join = i === 0 ? "AND" : (tokens[i - 1]?.toUpperCase() === "OR" ? "OR" : "AND");
    const part = (tokens[i] ?? "").trim();
    if (!part) continue;
    const m = part.match(/^([\w.]+)\s*(~=|!=|>=|<=|=)\s*(.*)$/);
    out.push(m ? { join, field: m[1], op: m[2], value: m[3] } : { join, field: "category", op: "=", value: "" });
  }
  return out;
};

const serializeCondition = (cl: Clause[]) =>
  cl
    .filter((c) => c.value)
    .map((c, idx) => `${idx > 0 ? `${c.join} ` : ""}${c.field}${c.op}${c.value}`)
    .join(" ");

function ConditionBuilder({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const { data } = useS();
  const clauses = value.trim() ? parseCondition(value) : [];
  const commit = (next: Clause[]) => onChange(serializeCondition(next));
  const fieldOpts = (cur: string) =>
    withCurrent(Object.keys(COND_FIELDS), cur).map((o) => ({
      value: o.value,
      label: COND_FIELDS[o.value]?.label ?? o.value,
    }));

  return (
    <div className="flex flex-col gap-1 flex-1 min-w-[280px]">
      {clauses.map((c, i) => {
        const vals = COND_FIELDS[c.field]?.values(data) ?? [];
        const opOptions =
          c.field === "priority"
            ? ["=", "!=", ">=", "<="]
            : c.field === "tags"
              ? ["=", "!=", "~="]
              : ["=", "!=", "~="];
        return (
          <div key={i} className="flex items-center gap-1">
            {i > 0 ? (
              <NativeSelect
                className="w-16 px-1 text-[10px] font-semibold"
                value={c.join}
                disabled={disabled}
                options={[
                  { value: "AND", label: "AND" },
                  { value: "OR", label: "OR" },
                ]}
                onChange={(jn) =>
                  commit(clauses.map((x, j) => (j === i ? { ...x, join: jn as "AND" | "OR" } : x)))
                }
              />
            ) : (
              clauses.length > 1 && <span className="w-16 text-[10px] text-muted-foreground pl-1">WHERE</span>
            )}
            <NativeSelect
              value={c.field}
              disabled={disabled}
              options={fieldOpts(c.field)}
              onChange={(f) =>
                commit(
                  clauses.map((x, j) =>
                    j === i ? { ...x, field: f, op: "=", value: COND_FIELDS[f]?.values(data)[0] ?? "" } : x,
                  ),
                )
              }
            />
            <NativeSelect
              value={c.op}
              disabled={disabled}
              options={withCurrent(opOptions, c.op)}
              onChange={(op) => commit(clauses.map((x, j) => (j === i ? { ...x, op } : x)))}
            />
            {vals.length > 0 ? (
              <NativeSelect
                className="flex-1 min-w-[120px]"
                value={c.value}
                disabled={disabled}
                options={withCurrent(vals, c.value || null)}
                onChange={(v) => commit(clauses.map((x, j) => (j === i ? { ...x, value: v } : x)))}
              />
            ) : (
              <AutoInput
                className="flex-1 min-w-[120px]"
                value={c.value}
                disabled={disabled}
                onSave={(v) => commit(clauses.map((x, j) => (j === i ? { ...x, value: v } : x)))}
              />
            )}
            <button
              type="button"
              aria-label="Remove condition"
              disabled={disabled}
              className="p-1 text-muted-foreground hover:text-destructive disabled:opacity-40"
              onClick={() => commit(clauses.filter((_, j) => j !== i))}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        disabled={disabled}
        className="self-start text-[11px] text-primary hover:underline disabled:opacity-40"
        onClick={() =>
          onChange(`${value.trim() ? `${value.trim()} AND ` : ""}category=${Object.keys(CATEGORY_MAP)[0]}`)
        }
      >
        + {clauses.length ? "Add condition" : "Add first condition"}
      </button>
    </div>
  );
}

const ROUTE_PRIORITIES = ["Auto", "P0", "P1", "P2", "P3", "Critical", "High", "Medium", "Low"].map((v) => ({
  value: v,
  label: v,
}));

export function RoutingSettings() {
  const { data, isAdmin, patch, create, remove, setting, saveSetting } = useS();
  const [adding, setAdding] = React.useState(false);
  const blank = {
    name: "",
    condition: "category=" + Object.keys(CATEGORY_MAP)[0],
    department_code: "",
    priority: "Auto",
    sort_order: 10,
  };
  const [n, setN] = React.useState(blank);
  const depts = [{ value: "", label: "Any department" }, ...deptOptions(data)];

  const policySwitches: Array<{ key: string; defaultOn: boolean; title: string; desc: string }> = [
    {
      key: "routing.auto_assign",
      defaultOn: true,
      title: "Automatic Owner Assignment",
      desc: "Automatically assign newly created tickets to the best eligible team member.",
    },
    {
      key: "routing.studio_affinity",
      defaultOn: true,
      title: "Studio Location Affinity",
      desc: "Prioritize staff members whose assigned studios include the ticket's studio.",
    },
    {
      key: "routing.load_balance",
      defaultOn: true,
      title: "Workload Utilization Balancing",
      desc: "Route to the specialist with the lowest active workload / max capacity ratio.",
    },
    {
      key: "routing.round_robin_fallback",
      defaultOn: true,
      title: "Capacity & Operations Fallback",
      desc: "When primary department specialists are full or offline, fall back to busy staff or Operations (MGT).",
    },
    {
      key: "routing.require_acknowledgment",
      defaultOn: false,
      title: "Require Owner Acknowledgment",
      desc: "Prompt assigned owners on the Ticket Workspace to explicitly acknowledge receipt and start first-response tracking.",
    },
  ];

  return (
    <>
      <SettingsCard title="Assignment Engine Policies" description="All 5 switches take effect immediately for new tickets.">
        <ReadOnlyNote show={!isAdmin} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {policySwitches.map((sw) => {
            const raw = setting(sw.key);
            const checked = raw === undefined ? sw.defaultOn : Boolean(raw);
            return (
              <label
                key={sw.key}
                className="flex items-start justify-between gap-3 p-3 rounded-xl border border-border/70 cursor-pointer"
              >
                <div>
                  <div className="text-[12px] font-semibold">{sw.title}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">{sw.desc}</div>
                </div>
                <Switch checked={checked} disabled={!isAdmin} onCheckedChange={(v) => saveSetting(sw.key, v)} />
              </label>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard
        title="Conditional Routing Rules"
        description="Evaluated in sort-order sequence on intake classification and ticket creation."
        action={<AddButton label="Add Rule" onClick={() => setAdding(true)} disabled={!isAdmin} />}
      >
        <AddForm
          open={adding}
          onCancel={() => {
            setAdding(false);
            setN(blank);
          }}
          onSubmit={() => create("routing_rules", { ...n, department_code: n.department_code || null })}
        >
          <Field label="Rule name">
            <Input className="h-7 text-[12px]" required value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} />
          </Field>
          <Field label="Condition" className="md:col-span-2">
            <ConditionBuilder value={n.condition} onChange={(v) => setN({ ...n, condition: v })} />
          </Field>
          <Field label="Route to">
            <NativeSelect
              className="w-full"
              value={n.department_code}
              onChange={(v) => setN({ ...n, department_code: v })}
              options={depts}
            />
          </Field>
          <Field label="Override Priority">
            <NativeSelect
              className="w-full"
              value={n.priority}
              onChange={(v) => setN({ ...n, priority: v })}
              options={ROUTE_PRIORITIES}
            />
          </Field>
          <Field label="Sort order">
            <Input
              type="number"
              className="h-7 text-[12px]"
              value={n.sort_order}
              onChange={(e) => setN({ ...n, sort_order: Number(e.target.value) || 10 })}
            />
          </Field>
        </AddForm>
        <div className="space-y-2">
          {data.routing_rules.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 p-2.5 rounded-md border border-border">
              <Switch
                checked={r.is_active}
                disabled={!isAdmin}
                onCheckedChange={(v) => patch("routing_rules", r.id, { is_active: v })}
                aria-label="Active"
              />
              <AutoInput
                type="number"
                className="w-14"
                value={r.sort_order}
                disabled={!isAdmin}
                onSave={(v) => patch("routing_rules", r.id, { sort_order: v })}
              />
              <AutoInput
                className="w-48"
                value={r.name}
                disabled={!isAdmin}
                onSave={(v) => v && patch("routing_rules", r.id, { name: v })}
              />
              <ConditionBuilder
                value={r.condition}
                disabled={!isAdmin}
                onChange={(v) => v && patch("routing_rules", r.id, { condition: v })}
              />
              <NativeSelect
                value={r.department_code ?? ""}
                disabled={!isAdmin}
                onChange={(v) => patch("routing_rules", r.id, { department_code: v || null })}
                options={depts}
              />
              <NativeSelect
                value={r.priority}
                disabled={!isAdmin}
                onChange={(v) => patch("routing_rules", r.id, { priority: v })}
                options={ROUTE_PRIORITIES}
              />
              <IconButton
                label={`Delete ${r.name}`}
                danger
                disabled={!isAdmin}
                onClick={() => remove("routing_rules", r.id, r.name)}
              >
                <Trash2 className="w-3 h-3" />
              </IconButton>
            </div>
          ))}
          {!data.routing_rules.length && <div className="text-[12px] text-muted-foreground">No rules configured yet.</div>}
        </div>
      </SettingsCard>
    </>
  );
}
