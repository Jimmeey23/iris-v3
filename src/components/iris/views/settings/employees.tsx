"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Trash2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MultiSelect } from "@/components/iris/multi-select";
import {
  type Bundle,
  useS,
  type Row,
  SettingsCard,
  AddButton,
  ReadOnlyNote,
  AddForm,
  Field,
  AutoInput,
  NativeSelect,
  deptOptions,
  withCurrent,
  CITIES,
  IconButton,
} from "@/components/iris/views/settings/shared";

const studioOptions = (d: Bundle) => d.studios.map((x) => ({ value: x.code, label: `${x.name} (${x.code})` }));

const AVAILABILITY = ["available", "busy", "offline", "on_leave"];

export function EmployeesSettings() {
  const { data, canEdit, isAdmin, myDepartmentCode, patch, create, remove } = useS();
  const [adding, setAdding] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [showInactive, setShowInactive] = React.useState(false);
  const defaultDept = !isAdmin && myDepartmentCode ? myDepartmentCode : (data.departments[0]?.code ?? "");
  const blank = {
    name: "",
    email: "",
    role: "",
    department_code: defaultDept,
    location: "Mumbai",
    studio_codes: [] as string[],
    reporting_manager: "",
  };
  const [n, setN] = React.useState(blank);
  const roleSuggestions = [
    ...new Set([...data.roles.map((r) => r.name), ...data.employees.map((e) => e.role).filter(Boolean)]),
  ].sort();
  const managerOptions = [
    { value: "", label: "No manager" },
    ...data.employees.filter((e) => e.is_active).map((e) => ({ value: e.name, label: e.name })),
  ];
  const list = data.employees.filter(
    (e) =>
      (showInactive || e.is_active) &&
      (!q || `${e.name} ${e.email} ${e.role} ${e.department_code}`.toLowerCase().includes(q.toLowerCase())),
  );

  // Enforce row-level write scope matching database RLS: admins edit everyone; managers edit their own department.
  const canEditRow = (emp: Row) => isAdmin || (canEdit && Boolean(myDepartmentCode) && emp.department_code === myDepartmentCode);

  return (
    <SettingsCard
      title="Employees"
      description="Staff records used for routing, workload and assignment. Managers can edit staff in their own department; admins can edit all departments."
      action={<AddButton label="Add Employee" onClick={() => setAdding(true)} disabled={!canEdit} />}
    >
      <ReadOnlyNote show={!canEdit} text="Only managers and admins can edit employees." />
      <AddForm
        open={adding}
        onCancel={() => {
          setAdding(false);
          setN(blank);
        }}
        onSubmit={() => create("employees", n)}
      >
        <Field label="Full name">
          <Input className="h-7 text-[12px]" required value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} />
        </Field>
        <Field label="Work email">
          <Input
            type="email"
            className="h-7 text-[12px]"
            required
            value={n.email}
            onChange={(e) => setN({ ...n, email: e.target.value })}
          />
        </Field>
        <Field label="Role / title">
          <AutoInput
            className="w-full"
            suggestions={roleSuggestions}
            value={n.role}
            onSave={(v) => setN({ ...n, role: v })}
            placeholder="Pick or type a role"
          />
        </Field>
        <Field label="Department">
          <NativeSelect
            className="w-full"
            value={n.department_code}
            disabled={!isAdmin && Boolean(myDepartmentCode)}
            onChange={(v) => setN({ ...n, department_code: v })}
            options={deptOptions(data)}
          />
        </Field>
        <Field label="Location">
          <NativeSelect
            className="w-full"
            value={n.location}
            onChange={(v) => setN({ ...n, location: v })}
            options={withCurrent(CITIES, n.location)}
          />
        </Field>
        <Field label="Studios">
          <MultiSelect
            size="md"
            value={n.studio_codes}
            onChange={(v) => setN({ ...n, studio_codes: v })}
            options={studioOptions(data)}
            placeholder="All / none"
          />
        </Field>
        <Field label="Reporting manager">
          <NativeSelect
            className="w-full"
            value={n.reporting_manager}
            onChange={(v) => setN({ ...n, reporting_manager: v })}
            options={managerOptions}
          />
        </Field>
      </AddForm>

      <div className="flex items-center gap-2 mb-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff" className="h-7 text-[12px] pl-7" />
        </div>
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Switch checked={showInactive} onCheckedChange={setShowInactive} />
          Show inactive
        </label>
        <span className="ml-auto text-[11px] text-muted-foreground">{list.length} shown</span>
      </div>

      <div className="overflow-x-auto iris-scrollbar">
        <table className="w-full text-[12px] min-w-[1200px]">
          <thead>
            <tr className="border-b border-border text-[10px] uppercase tracking-wider text-muted-foreground">
              <th className="text-left py-2 px-1.5 font-semibold">Name / email</th>
              <th className="text-left py-2 px-1.5 font-semibold">Role</th>
              <th className="text-left py-2 px-1.5 font-semibold">Department</th>
              <th className="text-left py-2 px-1.5 font-semibold">Studios</th>
              <th className="text-left py-2 px-1.5 font-semibold">Reports to</th>
              <th className="text-left py-2 px-1.5 font-semibold">Availability</th>
              <th className="text-right py-2 px-1.5 font-semibold">Load / max</th>
              <th className="text-center py-2 px-1.5 font-semibold" title="Can receive escalated tickets">
                Escalations
              </th>
              <th className="py-2 px-1.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {list.map((e) => {
              const rowEditable = canEditRow(e);
              return (
                <tr key={e.id} className={cn(!e.is_active && "opacity-50")}>
                  <td className="py-1.5 px-1.5 w-[260px]">
                    <AutoInput
                      value={e.name}
                      disabled={!rowEditable}
                      onSave={(v) => v && patch("employees", e.id, { name: v })}
                    />
                    <AutoInput
                      type="email"
                      className="mt-1 text-[11px] text-muted-foreground"
                      value={e.email}
                      disabled={!rowEditable}
                      onSave={(v) => v && patch("employees", e.id, { email: v })}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <AutoInput
                      suggestions={roleSuggestions}
                      value={e.role}
                      disabled={!rowEditable}
                      onSave={(v) => v && patch("employees", e.id, { role: v })}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <NativeSelect
                      value={e.department_code}
                      disabled={!isAdmin}
                      onChange={(v) => patch("employees", e.id, { department_code: v })}
                      options={deptOptions(data)}
                    />
                  </td>
                  <td className="py-1.5 px-1.5 w-[190px]">
                    <MultiSelect
                      value={e.studio_codes ?? []}
                      options={studioOptions(data)}
                      placeholder="None"
                      disabled={!rowEditable}
                      onChange={(v) => patch("employees", e.id, { studio_codes: v })}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <NativeSelect
                      value={e.reporting_manager ?? ""}
                      disabled={!rowEditable}
                      options={withCurrent(managerOptions.map((o) => o.value), e.reporting_manager).map((o) => ({
                        value: o.value,
                        label: o.value || "No manager",
                      }))}
                      onChange={(v) => patch("employees", e.id, { reporting_manager: v || null })}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <NativeSelect
                      value={e.availability}
                      disabled={!rowEditable}
                      onChange={(v) => patch("employees", e.id, { availability: v })}
                      options={AVAILABILITY.map((v) => ({ value: v, label: v.replace("_", " ") }))}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <div className="flex items-center gap-1 justify-end">
                      <span className="tabular-nums text-[11px] text-muted-foreground">{e.workload} /</span>
                      <AutoInput
                        type="number"
                        min={1}
                        className="w-14"
                        value={e.max_workload}
                        disabled={!rowEditable}
                        onSave={(v) => patch("employees", e.id, { max_workload: v })}
                      />
                    </div>
                  </td>
                  <td className="py-1.5 px-1.5 text-center">
                    <Switch
                      checked={!e.exclude_from_escalation}
                      disabled={!rowEditable}
                      aria-label={`${e.name} receives escalations`}
                      onCheckedChange={(v) => patch("employees", e.id, { exclude_from_escalation: !v })}
                    />
                  </td>
                  <td className="py-1.5 px-1.5 text-right">
                    {e.is_active ? (
                      <IconButton
                        label={`Deactivate ${e.name}`}
                        danger
                        disabled={!rowEditable}
                        onClick={() => remove("employees", e.id, e.name)}
                      >
                        <Trash2 className="w-3 h-3" />
                      </IconButton>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 text-[10px]"
                        disabled={!rowEditable}
                        onClick={() => patch("employees", e.id, { is_active: true })}
                      >
                        Restore
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SettingsCard>
  );
}
