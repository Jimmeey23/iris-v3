"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MultiSelect } from "@/components/iris/multi-select";
import { useS, SettingsCard, AddButton, AddForm, Field, NativeSelect, IconButton } from "@/components/iris/views/settings/shared";

const KNOWN_PERMISSIONS = [
  "all",
  "tickets.all",
  "tickets.department",
  "tickets.create",
  "tickets.view",
  "tickets.view.own",
  "reports.all",
  "reports.department",
  "settings.limited",
  "settings.system",
  "memberships.read",
  "memberships.write",
  "users.manage",
];

const TIERS = [
  { value: "executive", label: "Executive - own & department tickets" },
  { value: "manager", label: "Manager - department + staff edits" },
  { value: "admin", label: "Admin - everything" },
];

export function PermissionsSettings() {
  const { data, isAdmin, patch, create, remove } = useS();
  const [addingRole, setAddingRole] = React.useState(false);
  const [r, setR] = React.useState({ name: "", access_tier: "executive", permissions: [] as string[] });
  const permOptions = [...new Set([...KNOWN_PERMISSIONS, ...data.roles.flatMap((x) => x.permissions ?? [])])]
    .sort()
    .map((v) => ({ value: v, label: v }));

  return (
    <>
      <SettingsCard
        title="Role Catalogue"
        description="Job roles and permissions synced to active user sessions in real time."
        action={<AddButton label="Add Role" onClick={() => setAddingRole(true)} disabled={!isAdmin} />}
      >
        <AddForm
          open={addingRole}
          onCancel={() => {
            setAddingRole(false);
            setR({ name: "", access_tier: "executive", permissions: [] });
          }}
          onSubmit={() => create("roles", r)}
        >
          <Field label="Role name">
            <Input required className="h-7 text-[12px]" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />
          </Field>
          <Field label="Access tier">
            <NativeSelect
              className="w-full"
              value={r.access_tier}
              onChange={(v) => setR({ ...r, access_tier: v })}
              options={TIERS}
            />
          </Field>
          <Field label="Permissions">
            <MultiSelect
              size="md"
              value={r.permissions}
              onChange={(v) => setR({ ...r, permissions: v })}
              options={permOptions}
              placeholder="None"
            />
          </Field>
        </AddForm>
        <div className="space-y-2">
          {data.roles.map((role) => (
            <div key={role.name} className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg border border-border">
              <div className="w-44 text-[12px] font-semibold">{role.name}</div>
              <NativeSelect
                value={role.access_tier}
                disabled={!isAdmin}
                onChange={(v) => patch("roles", role.name, { access_tier: v })}
                options={TIERS}
              />
              <div className="flex-1 min-w-[220px]">
                <MultiSelect
                  value={role.permissions ?? []}
                  options={permOptions}
                  placeholder="No permissions"
                  disabled={!isAdmin}
                  onChange={(v) => patch("roles", role.name, { permissions: v })}
                />
              </div>
              <IconButton
                label={`Delete ${role.name}`}
                danger
                disabled={!isAdmin}
                onClick={() => remove("roles", role.name, role.name)}
              >
                <Trash2 className="w-3 h-3" />
              </IconButton>
            </div>
          ))}
        </div>
      </SettingsCard>
    </>
  );
}
