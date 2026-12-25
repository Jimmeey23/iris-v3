"use client";

import * as React from "react";
import type { EmailTemplateOverride } from "@/lib/iris/email-renderer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { EmailServiceStatus } from "@/components/iris/views/email-templates/service-status";

export function TemplateOverrideModal({
  templateKey,
  initial,
  onSave,
  onCancel,
}: {
  templateKey: string;
  initial: EmailTemplateOverride;
  onSave: (o: EmailTemplateOverride) => void;
  onCancel: () => void;
}) {
  const [subjectPrefix, setSubjectPrefix] = React.useState(initial.subjectPrefix ?? "");
  const [customHeading, setCustomHeading] = React.useState(initial.customHeading ?? "");
  const [customIntro, setCustomIntro] = React.useState(initial.customIntro ?? "");
  const [ctaLabel, setCtaLabel] = React.useState(initial.ctaLabel ?? "");
  const [footerNote, setFooterNote] = React.useState(initial.footerNote ?? "");

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="text-[15px]">Customize Email Template ({templateKey})</DialogTitle>
      </DialogHeader>
      <div className="space-y-3 text-[12px]">
        <p className="text-[11.5px] text-muted-foreground">
          Overrides take effect immediately for both live previews and outgoing server notifications. Leave any field
          blank to use the default IRIS copy.
        </p>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">Subject prefix (optional)</label>
          <Input
            value={subjectPrefix}
            onChange={(e) => setSubjectPrefix(e.target.value)}
            placeholder="e.g. [P57 Ops]"
            className="h-8 text-[12px]"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">Custom headline</label>
          <Input
            value={customHeading}
            onChange={(e) => setCustomHeading(e.target.value)}
            placeholder="Leave blank for event default"
            className="h-8 text-[12px]"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">Custom intro paragraph</label>
          <Textarea
            value={customIntro}
            onChange={(e) => setCustomIntro(e.target.value)}
            placeholder="Leave blank for dynamic ticket summary"
            className="min-h-[68px] text-[12px]"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground">CTA button label</label>
            <Input
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              placeholder="e.g. Open Ticket in IRIS"
              className="h-8 text-[12px]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground">Extra footer note</label>
            <Input
              value={footerNote}
              onChange={(e) => setFooterNote(e.target.value)}
              placeholder="e.g. Escalations desk: +91..."
              className="h-8 text-[12px]"
            />
          </div>
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-border">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-[11px]"
            onClick={() => onSave({})}
          >
            Reset to Defaults
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() =>
                onSave({ subjectPrefix, customHeading, customIntro, ctaLabel, footerNote })
              }
            >
              Save Changes
            </Button>
          </div>
        </div>
      </div>
    </DialogContent>
  );
}

export function DigestScheduleModal({
  initial,
  onSave,
  onCancel,
}: {
  initial: EmailServiceStatus["digestSchedule"];
  onSave: (s: EmailServiceStatus["digestSchedule"]) => void;
  onCancel: () => void;
}) {
  const [dailyEnabled, setDailyEnabled] = React.useState(initial.dailyEnabled !== false);
  const [dailyTimeIst, setDailyTimeIst] = React.useState(initial.dailyTimeIst || "08:00");
  const [weeklyEnabled, setWeeklyEnabled] = React.useState(initial.weeklyEnabled !== false);
  const [weeklyDay, setWeeklyDay] = React.useState(initial.weeklyDay || "Monday");
  const [weeklyTimeIst, setWeeklyTimeIst] = React.useState(initial.weeklyTimeIst || "08:00");
  const [recipients, setRecipients] = React.useState(initial.recipients || "managers_and_admins");

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="text-[15px]">Intelligence Digest Schedule</DialogTitle>
      </DialogHeader>
      <div className="space-y-4 text-[12px]">
        <div className="flex items-center justify-between p-2.5 rounded-lg border border-border">
          <div>
            <div className="font-medium">Daily Morning Digest</div>
            <div className="text-[11px] text-muted-foreground">24-hour studio summary &amp; personal queue</div>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="time"
              value={dailyTimeIst}
              onChange={(e) => setDailyTimeIst(e.target.value)}
              className="h-8 w-28 text-[12px]"
              disabled={!dailyEnabled}
            />
            <Switch checked={dailyEnabled} onCheckedChange={setDailyEnabled} />
          </div>
        </div>

        <div className="space-y-2 p-2.5 rounded-lg border border-border">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-medium">Weekly Operations Summary</div>
              <div className="text-[11px] text-muted-foreground">7-day trends, SLA score &amp; recurring patterns</div>
            </div>
            <Switch checked={weeklyEnabled} onCheckedChange={setWeeklyEnabled} />
          </div>
          {weeklyEnabled && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Select value={weeklyDay} onValueChange={setWeeklyDay}>
                <SelectTrigger className="h-8 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                type="time"
                value={weeklyTimeIst}
                onChange={(e) => setWeeklyTimeIst(e.target.value)}
                className="h-8 text-[12px]"
              />
            </div>
          )}
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">Audience</label>
          <Select value={recipients} onValueChange={setRecipients}>
            <SelectTrigger className="h-8 text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="managers_and_admins">Managers, Dept Heads &amp; Admins</SelectItem>
              <SelectItem value="all_active_staff">All Active Staff (with email enabled)</SelectItem>
              <SelectItem value="admins_only">Admins Only</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() =>
              onSave({ dailyEnabled, dailyTimeIst, weeklyEnabled, weeklyDay, weeklyTimeIst, recipients })
            }
          >
            Save Schedule
          </Button>
        </div>
      </div>
    </DialogContent>
  );
}
