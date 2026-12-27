"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useS, SettingsCard, AddButton, ReadOnlyNote, AddForm, Field, NativeSelect, AutoInput, IconButton } from "@/components/iris/views/settings/shared";

export function StudiosSettings() {
  const { data, isAdmin, patch, create, remove } = useS();
  const [adding, setAdding] = React.useState(false);
  const blank = { code: "", name: "", city: "Mumbai", address: "" };
  const [n, setN] = React.useState(blank);
  return (
    <SettingsCard
      title="Studios"
      description="Physique 57 India studio locations. Changes propagate immediately to intake forms, filters, and digest selectors."
      action={<AddButton label="Add Studio" onClick={() => setAdding(true)} disabled={!isAdmin} />}
    >
      <ReadOnlyNote show={!isAdmin} />
      <AddForm
        open={adding}
        onCancel={() => {
          setAdding(false);
          setN(blank);
        }}
        onSubmit={() => create("studios", { ...n, code: n.code.toUpperCase() })}
      >
        <Field label="Code (e.g. KH)">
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
        <Field label="City">
          <NativeSelect
            className="w-full"
            value={n.city}
            onChange={(v) => setN({ ...n, city: v })}
            options={[
              { value: "Mumbai", label: "Mumbai" },
              { value: "Bengaluru", label: "Bengaluru" },
            ]}
          />
        </Field>
        <Field label="Address" className="md:col-span-3">
          <Input className="h-7 text-[12px]" value={n.address} onChange={(e) => setN({ ...n, address: e.target.value })} />
        </Field>
      </AddForm>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {data.studios.map((s) => (
          <div key={s.code} className="p-3 rounded-lg border border-border space-y-2">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px] h-5 px-1.5 font-mono">
                {s.code}
              </Badge>
              <AutoInput
                className="flex-1"
                value={s.name}
                disabled={!isAdmin}
                onSave={(v) => v && patch("studios", s.code, { name: v })}
              />
              <IconButton
                label={`Delete ${s.name}`}
                danger
                disabled={!isAdmin}
                onClick={() => remove("studios", s.code, s.name)}
              >
                <Trash2 className="w-3 h-3" />
              </IconButton>
            </div>
            <AutoInput
              value={s.address}
              placeholder="Address"
              disabled={!isAdmin}
              onSave={(v) => patch("studios", s.code, { address: v })}
            />
            <div className="flex items-center gap-2">
              <NativeSelect
                value={s.city}
                disabled={!isAdmin}
                onChange={(v) => patch("studios", s.code, { city: v })}
                options={[
                  { value: "Mumbai", label: "Mumbai" },
                  { value: "Bengaluru", label: "Bengaluru" },
                ]}
              />
              <Field label="" className="flex-1">
                <AutoInput
                  type="number"
                  placeholder="Momence location id"
                  value={s.momence_location_id}
                  disabled={!isAdmin}
                  onSave={(v) => patch("studios", s.code, { momence_location_id: v })}
                />
              </Field>
              <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <Switch
                  checked={s.is_active}
                  disabled={!isAdmin}
                  onCheckedChange={(v) => patch("studios", s.code, { is_active: v })}
                />
                Active
              </label>
            </div>
          </div>
        ))}
      </div>
    </SettingsCard>
  );
}
