"use client";

import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { PRIORITY_CONFIG, type Priority } from "@/lib/iris/types";
import { useS, SettingsCard, ReadOnlyNote, AutoInput, Field } from "@/components/iris/views/settings/shared";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function SLASettings() {
  const { data, isAdmin, patch, setting, saveSetting } = useS();
  const hours: Record<string, string> = setting("sla.business_hours") ?? {
    Mon: "07:00-21:00",
    Tue: "07:00-21:00",
    Wed: "07:00-21:00",
    Thu: "07:00-21:00",
    Fri: "07:00-21:00",
    Sat: "08:00-20:00",
    Sun: "08:00-18:00",
  };
  const mins = (v: string) => (Number(v) > 0 ? v : null);
  return (
    <>
      <SettingsCard
        title="SLA Targets"
        description="Response and resolution targets per priority. Set business days to count whole open studio days (e.g. 5 business days); leave blank to use minutes. When 'Business hours only' is on, timers skip closed studio hours in IST. Changes apply to new tickets."
      >
        <ReadOnlyNote show={!isAdmin} />
        <div className="space-y-3">
          {data.sla_definitions.map((d) => {
            const cfg = PRIORITY_CONFIG[d.priority as Priority];
            return (
              <div key={d.priority} className={cn("p-3 rounded-lg border ring-1", cfg?.bg, cfg?.ring)}>
                <div className="flex items-center gap-3 mb-2">
                  <span className={cn("text-[14px] font-bold", cfg?.text)}>{d.priority}</span>
                  <AutoInput
                    className="w-48"
                    value={d.name}
                    disabled={!isAdmin}
                    onSave={(v) => v && patch("sla_definitions", d.priority, { name: v })}
                  />
                  <AutoInput
                    className="flex-1"
                    value={d.description}
                    disabled={!isAdmin}
                    onSave={(v) => v && patch("sla_definitions", d.priority, { description: v })}
                  />
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  <Field label="First response (mins)">
                    <AutoInput
                      type="number"
                      min={1}
                      value={d.response_target_mins}
                      disabled={!isAdmin}
                      onSave={(v) => mins(v) && patch("sla_definitions", d.priority, { response_target_mins: v })}
                    />
                  </Field>
                  <Field label="Resolution (mins)">
                    <AutoInput
                      type="number"
                      min={1}
                      value={d.resolution_target_mins}
                      disabled={!isAdmin}
                      onSave={(v) => mins(v) && patch("sla_definitions", d.priority, { resolution_target_mins: v })}
                    />
                  </Field>
                  <Field label="Escalate after (mins)">
                    <AutoInput
                      type="number"
                      min={1}
                      value={d.escalation_threshold_mins}
                      disabled={!isAdmin}
                      onSave={(v) => mins(v) && patch("sla_definitions", d.priority, { escalation_threshold_mins: v })}
                    />
                  </Field>
                  <Field label="First response (business days)">
                    <AutoInput
                      type="number"
                      min={1}
                      placeholder="use mins"
                      value={d.response_target_days ?? ""}
                      disabled={!isAdmin}
                      onSave={(v) => (v === "" || mins(v)) && patch("sla_definitions", d.priority, { response_target_days: v === "" ? null : v })}
                    />
                  </Field>
                  <Field label="Resolution (business days)">
                    <AutoInput
                      type="number"
                      min={1}
                      placeholder="use mins"
                      value={d.resolution_target_days ?? ""}
                      disabled={!isAdmin}
                      onSave={(v) => (v === "" || mins(v)) && patch("sla_definitions", d.priority, { resolution_target_days: v === "" ? null : v })}
                    />
                  </Field>
                  <label className="flex items-end gap-1.5 text-[11px] pb-1.5">
                    <Switch
                      checked={d.business_hours_only}
                      disabled={!isAdmin}
                      onCheckedChange={(v) => patch("sla_definitions", d.priority, { business_hours_only: v })}
                    />
                    Business hours only
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard
        title="Business Hours (IST)"
        description="Operating window per day in Asia/Kolkata (UTC+05:30). Used immediately for any priority with 'Business hours only' enabled."
      >
        <ReadOnlyNote show={!isAdmin} />
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
          {DAYS.map((day) => (
            <BusinessHoursRow
              key={day}
              day={day}
              value={hours[day] || "Closed"}
              disabled={!isAdmin}
              onSave={(value) => saveSetting("sla.business_hours", { ...hours, [day]: value })}
            />
          ))}
        </div>
      </SettingsCard>
    </>
  );
}

function BusinessHoursRow({
  day,
  value,
  disabled,
  onSave,
}: {
  day: string;
  value: string;
  disabled: boolean;
  onSave: (value: string) => void;
}) {
  const closed = value.toLowerCase() === "closed" || !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(value);
  const [start, end] = closed ? ["07:00", "21:00"] : value.split("-");
  const update = (nextStart: string, nextEnd: string) => {
    if (!nextStart || !nextEnd || nextStart >= nextEnd) {
      toast.error("Closing time must be after opening time");
      return;
    }
    onSave(`${nextStart}-${nextEnd}`);
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 px-4 py-3">
      <span className="w-10 text-xs font-semibold">{day}</span>
      <Switch
        checked={!closed}
        disabled={disabled}
        aria-label={`${day} open`}
        onCheckedChange={(open) => onSave(open ? "07:00-21:00" : "Closed")}
      />
      {closed ? (
        <span className="text-xs text-muted-foreground">Closed</span>
      ) : (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <input
            aria-label={`${day} opening time`}
            type="time"
            value={start}
            disabled={disabled}
            onChange={(e) => update(e.target.value, end)}
            className="h-8 rounded-md border border-input bg-background px-2 text-foreground disabled:opacity-60"
          />
          <span>to</span>
          <input
            aria-label={`${day} closing time`}
            type="time"
            value={end}
            disabled={disabled}
            onChange={(e) => update(start, e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2 text-foreground disabled:opacity-60"
          />
        </div>
      )}
    </div>
  );
}
