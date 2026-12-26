"use client";

import * as React from "react";
import { toast } from "sonner";
import { Trash2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/iris/live-data";
import { useAppStore } from "@/lib/iris/store";
import { useS, SettingsCard, ReadOnlyNote, Field, AutoInput, AddButton, AddForm, NativeSelect, IconButton } from "@/components/iris/views/settings/shared";

const KNOWN_EVENTS = [
  "Ticket created",
  "Ticket assigned",
  "Ticket in progress",
  "Awaiting response",
  "Ticket escalated",
  "SLA approaching",
  "SLA breached",
  "Ticket resolved",
  "Ticket reopened",
  "Ticket closed",
  "New comment",
  "Owner added",
  "Department added",
  "Update due",
  "Update missed",
  "Not made safe",
  "Late ticket review",
];

export function NotificationsSettings() {
  const { data, isAdmin, patch, create, remove, setting, saveSetting } = useS();
  const [adding, setAdding] = React.useState(false);
  const [event, setEvent] = React.useState("");
  const [testingEmail, setTestingEmail] = React.useState(false);
  const setCurrentView = useAppStore((s) => s.setCurrentView);

  const channels = [
    { key: "notifications.in_app_enabled", label: "In-app Bell Notifications" },
    { key: "notifications.email_enabled", label: "Transactional Email" },
    { key: "notifications.whatsapp_enabled", label: "WhatsApp Channel" },
  ];

  const handleQuickEmailTest = async () => {
    const to = data.me.email;
    if (!to) return toast.error("No email on current session");
    setTestingEmail(true);
    try {
      const json = await api<{ transport?: string }>("/api/notifications/email", {
        method: "POST",
        json: { action: "send_test", to, event: "ticket_created" },
      });
      toast.success(`Test email dispatched (${json.transport}) to ${to}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Test dispatch failed");
    } finally {
      setTestingEmail(false);
    }
  };

  return (
    <>
      <SettingsCard
        title="Workspace Channels & Sender Identity"
        description="Global master switches and outgoing sender configuration used by the IRIS notification service."
        action={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => setCurrentView("email_templates")}>
              Preview Templates
            </Button>
            <Button size="sm" className="h-7 text-[11px]" onClick={handleQuickEmailTest} disabled={testingEmail}>
              <Send className="w-3 h-3 mr-1" />
              {testingEmail ? "Sending…" : "Send Test to Me"}
            </Button>
          </div>
        }
      >
        <ReadOnlyNote show={!isAdmin} />
        <div className="flex flex-wrap gap-6 mb-4">
          {channels.map((c) => (
            <label key={c.key} className="flex items-center gap-2 text-[12px] font-medium">
              <Switch
                checked={setting(c.key) !== false}
                disabled={!isAdmin}
                onCheckedChange={(v) => saveSetting(c.key, v)}
              />
              {c.label}
            </label>
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-border/60">
          <Field label="Outgoing Email Sender Name">
            <AutoInput
              value={setting("notifications.sender_name") ?? "Physique 57 India · IRIS"}
              placeholder="Physique 57 India · IRIS"
              disabled={!isAdmin}
              onSave={(v) => saveSetting("notifications.sender_name", v)}
              className="h-8"
            />
          </Field>
          <Field label="Reply-To Email Address (optional)">
            <AutoInput
              type="email"
              value={setting("notifications.reply_to") ?? ""}
              placeholder="ops@physique57india.com"
              disabled={!isAdmin}
              onSave={(v) => saveSetting("notifications.reply_to", v)}
              className="h-8"
            />
          </Field>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Lifecycle Event Matrix"
        description="Choose which channels fire for each ticket lifecycle event."
        action={<AddButton label="Add Event" onClick={() => setAdding(true)} disabled={!isAdmin} />}
      >
        <AddForm
          open={adding}
          onCancel={() => {
            setAdding(false);
            setEvent("");
          }}
          onSubmit={() => (event ? create("notification_rules", { event, in_app: true, email: true }) : Promise.resolve(false))}
        >
          <Field label="Event" className="md:col-span-3">
            <NativeSelect
              className="w-full"
              value={event}
              onChange={setEvent}
              options={[
                { value: "", label: "Select an event…" },
                ...KNOWN_EVENTS.filter((k) => !data.notification_rules.some((r) => r.event === k)).map((v) => ({
                  value: v,
                  label: v,
                })),
              ]}
            />
          </Field>
        </AddForm>
        <div className="space-y-2">
          {data.notification_rules.map((n) => (
            <div key={n.event} className="flex flex-wrap items-center gap-3 p-2.5 rounded-md border border-border">
              <div className="flex-1 text-[12px] font-medium">{n.event}</div>
              {(["in_app", "email", "whatsapp"] as const).map((ch) => (
                <label key={ch} className="flex items-center gap-1.5 text-[11px]">
                  <Switch
                    checked={n[ch]}
                    disabled={!isAdmin}
                    onCheckedChange={(v) => patch("notification_rules", n.event, { [ch]: v })}
                  />
                  {ch === "in_app" ? "In-app" : ch === "email" ? "Email" : "WhatsApp"}
                </label>
              ))}
              <IconButton
                label={`Delete ${n.event}`}
                danger
                disabled={!isAdmin}
                onClick={() => remove("notification_rules", n.event, n.event)}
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
