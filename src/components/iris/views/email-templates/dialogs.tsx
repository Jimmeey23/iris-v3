"use client";

import * as React from "react";
import type { EmailTemplateOverride } from "@/lib/iris/email-renderer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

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
