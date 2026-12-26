"use client";

import * as React from "react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";
import { KeyRound, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/iris/live-data";
import { useAppStore, type ViewName } from "@/lib/iris/store";
import { ACCENT_PALETTE, useSettingsStore, type AccentPreference } from "@/lib/iris/settings-store";
import { useS, SettingsCard, Field, NativeSelect } from "@/components/iris/views/settings/shared";

// ─────────────────────────────────────────────────────────────────────────────
// Section 1: My Preferences (Real-time Theme, Accent, Density, Channels, Password)
// ─────────────────────────────────────────────────────────────────────────────

const LANDING_VIEWS: Array<{ value: ViewName; label: string }> = [
  { value: "today", label: "Today" },
  { value: "overview", label: "Overview Dashboard" },
  { value: "report", label: "Report an issue" },
  { value: "ai_assistant", label: "Ask IRIS" },
  { value: "my_tickets", label: "My work" },
  { value: "all_tickets", label: "All tickets" },
  { value: "department_queue", label: "My department" },
  { value: "escalations", label: "Escalated or late" },
  { value: "feedback", label: "Feedback" },
  { value: "templates", label: "Ticket Templates" },
  { value: "momence", label: "Momence Directory" },
  { value: "analytics", label: "Analytics" },
];

export function PreferencesSettings() {
  const { data } = useS();
  const prefs = useSettingsStore();
  const { setTheme } = useTheme();
  const setCurrentView = useAppStore((s) => s.setCurrentView);

  const [oldPassword, setOldPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [changingPw, setChangingPw] = React.useState(false);

  const applyPref = async (patch: Parameters<typeof prefs.saveToServer>[0], msg?: string) => {
    try {
      if (patch.theme) setTheme(patch.theme);
      await prefs.saveToServer(patch);
      if (msg) toast.success(msg);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save preference");
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 10) return toast.error("New password must be at least 10 characters");
    if (newPassword !== confirmPassword) return toast.error("New passwords do not match");
    setChangingPw(true);
    try {
      await api("/api/auth/change-password", { method: "POST", json: { oldPassword, newPassword } });
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated successfully");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change password");
    } finally {
      setChangingPw(false);
    }
  };

  return (
    <>
      <SettingsCard
        title="Appearance & Workspace Feel"
        description="Updates your interface immediately and syncs across devices via your account profile."
      >
        <div className="space-y-5">
          {/* Theme mode */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Color Mode">
              <NativeSelect
                className="w-full h-8"
                value={prefs.theme}
                onChange={(v) => void applyPref({ theme: v as "dark" | "light" | "system" }, `Theme set to ${v}`)}
                options={[
                  { value: "dark", label: "Dark" },
                  { value: "light", label: "Light" },
                  { value: "system", label: "Match System" },
                ]}
              />
            </Field>
            <Field label="Default Landing View">
              <div className="flex gap-1.5">
                <NativeSelect
                  className="flex-1 h-8"
                  value={prefs.defaultLandingView}
                  onChange={(v) => void applyPref({ defaultLandingView: v as ViewName }, "Default view saved")}
                  options={LANDING_VIEWS}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-[11px]"
                  onClick={() => setCurrentView(prefs.defaultLandingView)}
                >
                  Open
                </Button>
              </div>
            </Field>
            <Field label="Preferred Studio">
              <NativeSelect
                className="w-full h-8"
                value={prefs.preferredStudioCode}
                onChange={(v) =>
                  void applyPref({ preferredStudioCode: v, momenceDefaultStudio: v }, "Preferred studio saved")
                }
                options={[
                  { value: "", label: "All Studios (No default)" },
                  ...data.studios.filter((s) => s.is_active !== false).map((s) => ({
                    value: s.code,
                    label: `${s.name} (${s.code})`,
                  })),
                ]}
              />
            </Field>
          </div>

          {/* 14-color Accent Palette */}
          <div>
            <div className="text-[11px] font-medium text-muted-foreground mb-2">
              Brand Accent Color ({prefs.accentColor === "random" ? "Fresh color on every page load" : `Pinned: ${prefs.accentColor}`})
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void applyPref({ accentColor: "random" }, "Dynamic accent rotation enabled")}
                className={cn(
                  "h-8 px-3 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-all",
                  prefs.accentColor === "random"
                    ? "border-primary bg-primary/10 text-primary ring-1 ring-primary/30"
                    : "border-border hover:bg-muted/40 text-muted-foreground",
                )}
              >
                <Sparkles className="w-3 h-3" />
                Auto-Rotate
              </button>
              {ACCENT_PALETTE.map((swatch) => {
                const selected = prefs.accentColor === swatch.id;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    title={swatch.label}
                    onClick={() =>
                      void applyPref({ accentColor: swatch.id as AccentPreference }, `Accent pinned to ${swatch.label}`)
                    }
                    className={cn(
                      "h-8 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-all",
                      selected
                        ? "border-foreground bg-muted/60 text-foreground ring-1 ring-foreground/20"
                        : "border-border/70 hover:bg-muted/30 text-muted-foreground",
                    )}
                  >
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: swatch.hex }} />
                    <span>{swatch.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Density & Motion Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center justify-between p-3 rounded-xl border border-border/70 cursor-pointer">
              <div>
                <div className="text-[12px] font-semibold">Compact Density</div>
                <div className="text-[11px] text-muted-foreground">Tighter card radii and vertical spacing</div>
              </div>
              <Switch
                checked={prefs.compactMode}
                onCheckedChange={(v) => void applyPref({ compactMode: v })}
              />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl border border-border/70 cursor-pointer">
              <div>
                <div className="text-[12px] font-semibold">Interface Motion &amp; Transitions</div>
                <div className="text-[11px] text-muted-foreground">Smooth animations across drawers and cards</div>
              </div>
              <Switch
                checked={prefs.animationsEnabled}
                onCheckedChange={(v) => void applyPref({ animationsEnabled: v })}
              />
            </label>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title="My Notification Channels"
        description="Controls how IRIS delivers updates addressed to you personally."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70 cursor-pointer">
            <span className="text-[12px] font-medium">In-App Alerts</span>
            <Switch
              checked={prefs.notificationChannels.inApp}
              onCheckedChange={(v) =>
                void applyPref({ notificationChannels: { ...prefs.notificationChannels, inApp: v } })
              }
            />
          </label>
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70 cursor-pointer">
            <span className="text-[12px] font-medium">Email Notifications</span>
            <Switch
              checked={prefs.notificationChannels.email}
              onCheckedChange={(v) =>
                void applyPref({ notificationChannels: { ...prefs.notificationChannels, email: v } })
              }
            />
          </label>
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70 cursor-pointer">
            <span className="text-[12px] font-medium">WhatsApp Alerts</span>
            <Switch
              checked={prefs.notificationChannels.whatsapp}
              onCheckedChange={(v) =>
                void applyPref({ notificationChannels: { ...prefs.notificationChannels, whatsapp: v } })
              }
            />
          </label>
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70 cursor-pointer">
            <span className="text-[12px] font-medium">Sound Chimes</span>
            <Switch
              checked={prefs.soundAlerts}
              onCheckedChange={(v) => void applyPref({ soundAlerts: v })}
            />
          </label>
        </div>
        <div className="max-w-xs">
          <Field label="Intelligence Digest Subscription">
            <NativeSelect
              className="w-full h-8"
              value={prefs.digestFrequency}
              onChange={(v) =>
                void applyPref({ digestFrequency: v as "none" | "daily" | "weekly" }, "Digest preference updated")
              }
              options={[
                { value: "daily", label: "Daily Morning Digest (08:00 IST)" },
                { value: "weekly", label: "Weekly Monday Summary Only" },
                { value: "none", label: "Unsubscribed from Digests" },
              ]}
            />
          </Field>
        </div>
      </SettingsCard>

      <SettingsCard title="Account Security" description="Update your IRIS sign-in password (minimum 10 characters).">
        <form onSubmit={handlePasswordChange} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Field label="Current password">
            <Input
              type="password"
              required
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              className="h-8 text-[12px]"
            />
          </Field>
          <Field label="New password (10+ chars)">
            <Input
              type="password"
              required
              minLength={10}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-8 text-[12px]"
            />
          </Field>
          <Field label="Confirm new password">
            <Input
              type="password"
              required
              minLength={10}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="h-8 text-[12px]"
            />
          </Field>
          <Button type="submit" size="sm" className="h-8 text-[12px]" disabled={changingPw}>
            <KeyRound className="w-3.5 h-3.5 mr-1.5" />
            {changingPw ? "Updating…" : "Update Password"}
          </Button>
        </form>
      </SettingsCard>
    </>
  );
}
