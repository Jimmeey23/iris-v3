"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useS, SettingsCard, AddButton, ReadOnlyNote, AddForm, Field, AutoInput, NativeSelect, IconButton } from "@/components/iris/views/settings/shared";

// ─────────────────────────────────────────────────────────────────────────────
// Departments / Employees / Studios / SLA / Routing / AI / Notifications / Integrations / Users / Audit
// ─────────────────────────────────────────────────────────────────────────────

export function DepartmentsSettings() {
  const { data, isAdmin, patch, create, remove } = useS();
  const [adding, setAdding] = React.useState(false);
  const [n, setN] = React.useState({ code: "", name: "", description: "" });
  return (
    <SettingsCard
      title="Departments"
      description="Departments tickets are routed to. Deactivating a department hides it from intake and routing pickers immediately."
      action={<AddButton label="Add Department" onClick={() => setAdding(true)} disabled={!isAdmin} />}
    >
      <ReadOnlyNote show={!isAdmin} />
      <AddForm
        open={adding}
        onCancel={() => {
          setAdding(false);
          setN({ code: "", name: "", description: "" });
        }}
        onSubmit={() => create("departments", { ...n, code: n.code.toUpperCase() })}
      >
        <Field label="Code (e.g. FAC)">
          <Input
            className="h-7 text-[12px]"
            required
            maxLength={6}
            value={n.code}
            onChange={(e) => setN({ ...n, code: e.target.value })}
          />
        </Field>
        <Field label="Name">
          <Input className="h-7 text-[12px]" required value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} />
        </Field>
        <Field label="Description">
          <Input className="h-7 text-[12px]" value={n.description} onChange={(e) => setN({ ...n, description: e.target.value })} />
        </Field>
      </AddForm>
      <div className="space-y-2">
        {data.departments.map((d) => {
          const staff = data.employees.filter((e) => e.department_code === d.code && e.is_active).length;
          return (
            <div key={d.code} className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg border border-border">
              <Badge variant="outline" className="text-[10px] h-5 px-1.5 font-mono">
                {d.code}
              </Badge>
              <AutoInput
                className="w-48"
                value={d.name}
                disabled={!isAdmin}
                onSave={(v) => v && patch("departments", d.code, { name: v })}
              />
              <AutoInput
                className="flex-1 min-w-[200px]"
                value={d.description}
                placeholder="Description"
                disabled={!isAdmin}
                onSave={(v) => patch("departments", d.code, { description: v })}
              />
              <NativeSelect
                className="w-40"
                value={d.head_employee_id ?? ""}
                disabled={!isAdmin}
                onChange={(v) => patch("departments", d.code, { head_employee_id: v || null })}
                options={[
                  { value: "", label: "No head" },
                  ...data.employees.filter((e) => e.is_active).map((e) => ({ value: e.id, label: e.name })),
                ]}
              />
              <Badge variant="secondary" className={cn("text-[10px] h-5 px-1.5", staff === 0 && "text-amber-600")}>
                {staff} staff
              </Badge>
              <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <Switch
                  checked={d.is_active}
                  disabled={!isAdmin}
                  onCheckedChange={(v) => patch("departments", d.code, { is_active: v })}
                />
                Active
              </label>
              <IconButton
                label={`Delete ${d.name}`}
                danger
                disabled={!isAdmin}
                onClick={() => remove("departments", d.code, d.name)}
              >
                <Trash2 className="w-3 h-3" />
              </IconButton>
            </div>
          );
        })}
      </div>
    </SettingsCard>
  );
}
