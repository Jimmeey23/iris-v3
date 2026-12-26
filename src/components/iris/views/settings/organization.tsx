"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/iris/live-data";
import { useS, SettingsCard, ReadOnlyNote, Field, AutoInput, NativeSelect } from "@/components/iris/views/settings/shared";

// ─────────────────────────────────────────────────────────────────────────────
// Section 2: Organization & Operational Guardrails
// ─────────────────────────────────────────────────────────────────────────────

export function OrganizationSettings() {
  const { isAdmin, setting, saveSetting } = useS();
  return (
    <>
      <SettingsCard
        title="Organization Identity"
        description="Displayed in navigation headers, outgoing email footers, and executive reports."
      >
        <ReadOnlyNote show={!isAdmin} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field label="Workspace / Organization Name">
            <AutoInput
              value={setting("org.name") ?? "Physique 57 India"}
              disabled={!isAdmin}
              onSave={(v) => v && saveSetting("org.name", v)}
              className="h-8"
            />
          </Field>
          <Field label="Operational Timezone">
            <NativeSelect
              className="w-full h-8"
              value={setting("org.timezone") ?? "Asia/Kolkata"}
              disabled={!isAdmin}
              onChange={(v) => saveSetting("org.timezone", v)}
              options={[
                { value: "Asia/Kolkata", label: "Asia/Kolkata (IST, UTC+05:30)" },
                { value: "UTC", label: "UTC" },
                { value: "Asia/Dubai", label: "Asia/Dubai (GST)" },
                { value: "Asia/Singapore", label: "Asia/Singapore (SGT)" },
              ]}
            />
          </Field>
          <Field label="Date Display Format">
            <NativeSelect
              className="w-full h-8"
              value={setting("org.date_format") ?? "DD MMM YYYY"}
              disabled={!isAdmin}
              onChange={(v) => saveSetting("org.date_format", v)}
              options={[
                { value: "DD MMM YYYY", label: "08 Nov 2026 (DD MMM YYYY)" },
                { value: "DD/MM/YYYY", label: "08/11/2026 (DD/MM/YYYY)" },
                { value: "YYYY-MM-DD", label: "2026-11-08 (ISO)" },
              ]}
            />
          </Field>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Operational Rate Limits & Reliability"
        description="Live traffic and delivery controls enforced across server routes."
      >
        <ReadOnlyNote show={!isAdmin} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <Field label="Max Ticket Creations per User / Hour">
            <AutoInput
              type="number"
              min={5}
              value={setting("ops.ticket_create_limit") ?? 60}
              disabled={!isAdmin}
              onSave={(v) => {
                const n = Number(v);
                if (n >= 5 && n <= 10000) void saveSetting("ops.ticket_create_limit", Math.round(n));
                else toast.error("Enter a limit between 5 and 10,000");
              }}
              className="h-8 max-w-[180px]"
            />
          </Field>
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70">
            <div>
              <div className="text-[12px] font-semibold">Persistent Email Retry Outbox</div>
              <div className="text-[11px] text-muted-foreground">
                Queue outgoing notification emails in <code className="font-mono">iris.outbox</code> with automatic retry backoff
              </div>
            </div>
            <Switch
              checked={setting("ops.email_via_outbox") !== false}
              disabled={!isAdmin}
              onCheckedChange={(v) => saveSetting("ops.email_via_outbox", v)}
            />
          </label>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Repair Recurrence Checks"
        description="When a PowerCycle bike or microphone ticket is marked resolved, IRIS raises a check on each of these days after the resolution. A check appears in the queue only on its day; “Fault returned” reopens the original ticket."
      >
        <ReadOnlyNote show={!isAdmin} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70">
            <div>
              <div className="text-[12px] font-semibold">Raise recurrence checks</div>
              <div className="text-[11px] text-muted-foreground">Bikes and microphones only. AC and other repairs never trigger checks.</div>
            </div>
            <Switch
              checked={setting("recurrence.enabled") !== false}
              disabled={!isAdmin}
              onCheckedChange={(v) => saveSetting("recurrence.enabled", v)}
            />
          </label>
          <Field label="Check on these days after resolution">
            <AutoInput
              value={(Array.isArray(setting("recurrence.days")) ? setting("recurrence.days") : [5, 10]).join(", ")}
              disabled={!isAdmin}
              onSave={(v) => {
                const days = String(v).split(/[\s,]+/).filter(Boolean).map(Number);
                const ok = days.length >= 1 && days.length <= 4 && days.every((d, i) => Number.isInteger(d) && d >= 1 && d <= 60 && (i === 0 || d > days[i - 1]));
                if (ok) void saveSetting("recurrence.days", days);
                else toast.error("Enter 1–4 increasing whole days between 1 and 60, e.g. 5, 10");
              }}
              className="h-8 max-w-[180px]"
            />
          </Field>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Weekly Manager Digest"
        description="Every Monday from 9:00 am IST, each manager and admin gets an email with the last 7 days for what they can see: new and resolved tickets, open and past-SLA work, first-response time, the most reported issues, the oldest open tickets, repair re-checks, the lowest trainer scores and Settings health."
      >
        <ReadOnlyNote show={!isAdmin} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70">
            <div>
              <div className="text-[12px] font-semibold">Send the Monday digest</div>
              <div className="text-[11px] text-muted-foreground">Once per person per week, through the email outbox.</div>
            </div>
            <Switch
              checked={setting("email.weekly_digest") !== false}
              disabled={!isAdmin}
              onCheckedChange={(v) => saveSetting("email.weekly_digest", v)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={() => window.open("/api/digest", "_blank", "noopener")}>
              Preview my digest
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-[12px]"
              onClick={async () => {
                try {
                  const r = await api<{ to: string }>("/api/digest", { method: "POST" });
                  toast.success(`Digest queued to ${r.to}`);
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Couldn't send");
                }
              }}
            >
              Email it to me now
            </Button>
          </div>
        </div>
      </SettingsCard>
    </>
  );
}
