"use client";

import * as React from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/iris/confirm-dialog";
import { cn } from "@/lib/utils";
import {
  Settings as SettingsIcon,
  Users,
  Building2,
  MapPin,
  Clock,
  Shield,
  Brain,
  Bell,
  Plug,
  Database,
  GitBranch,
  ChevronRight,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Search,
  Palette,
  Sliders,
  Activity,
  UserCog,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, reloadReference } from "@/lib/iris/live-data";
import { DEPARTMENTS, STUDIOS } from "@/lib/iris/types";
import { useAppStore } from "@/lib/iris/store";
import { useSettingsStore } from "@/lib/iris/settings-store";
import { HealthSettings, UsersAccessSettings } from "@/components/iris/views/settings-access";
import { type Resource, type Bundle, type Ctx, type Row, SettingsCtx } from "@/components/iris/views/settings/shared";
import { PreferencesSettings } from "@/components/iris/views/settings/preferences";
import { OrganizationSettings } from "@/components/iris/views/settings/organization";
import { DepartmentsSettings } from "@/components/iris/views/settings/departments";
import { EmployeesSettings } from "@/components/iris/views/settings/employees";
import { StudiosSettings } from "@/components/iris/views/settings/studios";
import { SLASettings } from "@/components/iris/views/settings/sla";
import { RoutingSettings } from "@/components/iris/views/settings/routing";
import { AIModelSettings } from "@/components/iris/views/settings/ai-model";
import { NotificationsSettings } from "@/components/iris/views/settings/notifications";
import { IntegrationsSettings } from "@/components/iris/views/settings/integrations";
import { PermissionsSettings } from "@/components/iris/views/settings/permissions";
import { AuditLogsSettings } from "@/components/iris/views/settings/audit-logs";

const PK: Record<Resource, string> = {
  departments: "code",
  studios: "code",
  employees: "id",
  sla_definitions: "priority",
  routing_rules: "id",
  ai_models: "id",
  notification_rules: "event",
  roles: "name",
  integrations: "id",
  users: "id",
};

/** Tables the rest of the app reads as live lookup data. */
const REFERENCE: Resource[] = ["departments", "studios", "employees", "sla_definitions", "roles"];

type SaveState = "idle" | "saving" | "saved" | "error";

function useSettingsData() {
  const [data, setData] = React.useState<Bundle | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saveState, setSaveState] = React.useState<SaveState>("idle");
  const pending = React.useRef(0);
  const failed = React.useRef(false);
  const [confirm, confirmDialog] = useConfirm();

  const load = React.useCallback(async () => {
    try {
      setError(null);
      if (process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_IRIS_PREVIEW_MODE === "true") {
        setData({
          departments: DEPARTMENTS.map((d) => ({ ...d, is_active: true })),
          studios: STUDIOS.map((studio) => ({ ...studio, is_active: true })),
          employees: [],
          sla_definitions: [],
          routing_rules: [],
          ai_models: [],
          notification_rules: [],
          roles: [],
          integrations: [],
          app_settings: [],
          audit_log: [],
          users: [],
          preferences: null,
          me: { tier: "admin", userId: "preview" },
        });
      } else {
        const bundle = await api<Bundle>("/api/settings");
        setData(bundle);
        if (bundle.preferences !== undefined) {
          useSettingsStore.getState().hydrateFromServer(bundle.preferences);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load settings");
    }
  }, []);
  React.useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  const track = async <T,>(fn: () => Promise<T>): Promise<T> => {
    if (pending.current === 0) failed.current = false;
    pending.current++;
    if (!failed.current) setSaveState("saving");
    try {
      const out = await fn();
      // An earlier failure in the same burst stays visible; don't flip it to "saved".
      if (--pending.current === 0 && !failed.current) setSaveState("saved");
      return out;
    } catch (e) {
      pending.current--;
      failed.current = true;
      setSaveState("error");
      throw e;
    }
  };

  const afterWrite = (r: Resource) => {
    if (REFERENCE.includes(r)) reloadReference().catch(() => {});
  };

  const patch: Ctx["patch"] = async (r, key, changes) => {
    // Remember only the fields this call touches, so a failure reverts that row's fields
    // and not concurrent edits to other rows/keys.
    const prevRow = (data?.[r] as Row[] | undefined)?.find((x) => x[PK[r]] === key);
    const previous = Object.fromEntries(Object.keys(changes).map((k) => [k, prevRow?.[k]]));
    setData((d) => d && { ...d, [r]: (d[r] as Row[]).map((x) => (x[PK[r]] === key ? { ...x, ...changes } : x)) });
    try {
      const { row } = await track(() => api(`/api/settings/${r}`, { method: "PATCH", json: { key, changes } }));
      setData((d) => {
        if (!d) return d;
        let list = (d[r] as Row[]).map((x) => (x[PK[r]] === key ? { ...x, ...row } : x));
        if (r === "ai_models" && changes.is_primary === true) {
          list = list.map((x) => (x.id === key ? x : { ...x, is_primary: false }));
        }
        return { ...d, [r]: list };
      });
      afterWrite(r);
      return true;
    } catch (e) {
      setData((d) => d && { ...d, [r]: (d[r] as Row[]).map((x) => (x[PK[r]] === key ? { ...x, ...previous } : x)) });
      toast.error(e instanceof Error ? e.message : "Couldn't save");
      return false;
    }
  };

  const create: Ctx["create"] = async (r, row) => {
    try {
      const res = await track(() => api(`/api/settings/${r}`, { method: "POST", json: row }));
      if (r === "users") await load();
      else setData((d) => d && { ...d, [r]: [...(d[r] as Row[]), res.row] });
      afterWrite(r);
      toast.success("Added");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't add");
      return false;
    }
  };

  const remove: Ctx["remove"] = async (r, key, label) => {
    if (!(await confirm({ title: `Remove ${label}?`, description: "This can't be undone.", confirmLabel: "Remove" }))) return;
    try {
      await track(() => api(`/api/settings/${r}?key=${encodeURIComponent(key)}`, { method: "DELETE" }));
      setData(
        (d) =>
          d && {
            ...d,
            [r]:
              r === "employees"
                ? (d[r] as Row[]).map((x) => (x.id === key ? { ...x, is_active: false } : x))
                : (d[r] as Row[]).filter((x) => x[PK[r]] !== key),
          },
      );
      afterWrite(r);
      toast.success(`${label} removed`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't remove");
    }
  };

  const setting = (key: string) => data?.app_settings.find((s) => s.key === key)?.value;

  const saveSetting: Ctx["saveSetting"] = async (key, value) => {
    const prevEntry = data?.app_settings.find((s) => s.key === key);
    const prevWorkspace = useAppStore.getState().workspaceSettings[key];
    setData((d) => {
      if (!d) return d;
      const exists = d.app_settings.some((s) => s.key === key);
      return {
        ...d,
        app_settings: exists
          ? d.app_settings.map((s) => (s.key === key ? { ...s, value } : s))
          : [...d.app_settings, { key, value }],
      };
    });
    // Propagate workspace setting into client app store immediately for zero-latency UI reactivity
    useAppStore.getState().setWorkspaceSettings({ [key]: value });
    try {
      await track(() => api("/api/settings", { method: "PUT", json: { key, value } }));
      if (key === "audit.retention_days") {
        void load();
      } else {
        reloadReference().catch(() => {});
      }
    } catch (e) {
      // Revert just this key, in both the settings bundle and the app store.
      setData((d) =>
        d && {
          ...d,
          app_settings: prevEntry
            ? d.app_settings.map((s) => (s.key === key ? prevEntry : s))
            : d.app_settings.filter((s) => s.key !== key),
        },
      );
      useAppStore.getState().setWorkspaceSettings({ [key]: prevWorkspace });
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    }
  };

  return { data, setData, error, saveState, load, patch, create, remove, setting, saveSetting, confirmDialog };
}

// ─────────────────────────────────────────────────────────────────────────────
// Shell
// ─────────────────────────────────────────────────────────────────────────────

const SETTINGS_SECTIONS = [
  { id: "preferences", label: "My Preferences", icon: Palette },
  { id: "health", label: "Health Check", icon: Activity },
  { id: "organization", label: "Organization & Limits", icon: Sliders },
  { id: "departments", label: "Departments", icon: Building2 },
  { id: "employees", label: "Employees", icon: Users },
  { id: "studios", label: "Studios", icon: MapPin },
  { id: "sla", label: "SLA Configuration", icon: Clock },
  { id: "routing", label: "Routing Rules", icon: GitBranch },
  { id: "ai", label: "AI Models", icon: Brain },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "integrations", label: "Integrations", icon: Plug },
  { id: "users", label: "Users & Access", icon: UserCog },
  { id: "permissions", label: "Roles & Permissions", icon: Shield },
  { id: "audit", label: "Audit Logs", icon: Database },
] as const;

type SectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

const SECTION_DESCRIPTIONS: Record<SectionId, string> = {
  preferences: "Personalize your theme, accent palette, density, notifications, and account password.",
  organization: "Workspace branding, timezone, operational rate limits, and reliability queues.",
  departments: "Organize the teams responsible for resolutions.",
  employees: "Manage your people, assignments, escalations, and availability.",
  studios: "Keep your Mumbai and Bengaluru studio locations and Momence IDs in sync.",
  sla: "Set response, resolution, and business-hours targets per priority.",
  routing: "Direct incoming tickets to the right department and specialist automatically.",
  ai: "Configure Claude/OpenAI models, triage thresholds, and token/spend guardrails.",
  notifications: "Control workspace channels, sender identity, and event-level delivery rules.",
  integrations: "Enable, configure, and test live external service connections.",
  users: "Accounts, sign-in methods, studio cover and the Google sign-in policy.",
  permissions: "Job roles and the permissions each access tier carries.",
  health: "Find routing, escalation, SLA and access problems before they strand a ticket.",
  audit: "Inspect, export, and manage retention of immutable workspace audit logs.",
};

export function SettingsView() {
  const [activeSection, setActiveSection] = React.useState<SectionId>("preferences");
  const s = useSettingsData();
  const [search, setSearch] = React.useState("");
  const currentUser = useAppStore((st) => st.currentUser);

  if (s.error) {
    return (
      <div className="p-6 max-w-xl mx-auto">
        <div className="iris-card p-6 text-center space-y-3">
          <AlertTriangle className="w-6 h-6 text-amber-500 mx-auto" />
          <div className="text-[13px]">{s.error}</div>
          <Button size="sm" onClick={s.load}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Retry
          </Button>
        </div>
      </div>
    );
  }
  if (!s.data) {
    return (
      <div className="p-6 flex items-center justify-center gap-2 text-[13px] text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading settings…
      </div>
    );
  }

  const tier = s.data.me.tier;
  const myEmp = s.data.employees.find((e) => e.id === (s.data?.me.employeeId ?? currentUser?.id));
  const ctx: Ctx = {
    data: s.data,
    setData: s.setData,
    canEdit: tier === "admin" || tier === "manager",
    isAdmin: tier === "admin",
    myDepartmentCode: myEmp?.department_code ?? currentUser?.departmentCode ?? null,
    patch: s.patch,
    create: s.create,
    remove: s.remove,
    setting: s.setting,
    saveSetting: s.saveSetting,
    reload: s.load,
  };

  return (
    <SettingsCtx.Provider value={ctx}>
      {s.confirmDialog}
      <div className="settings-workspace max-w-[1500px] mx-auto px-4 sm:px-8 py-8 sm:py-10">
        <div className="flex flex-wrap items-end gap-4 mb-8">
          <div className="flex-1 min-w-[240px]">
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-primary mb-3">
              <SettingsIcon className="w-3.5 h-3.5" /> Workspace / Configuration
            </div>
            <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
            <p className="text-sm text-muted-foreground mt-2">
              Real-time personal preferences and workspace configuration.
            </p>
          </div>
          <div className="flex items-center gap-3 rounded-full border border-border bg-card px-3 py-2 text-[11px] text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            {ctx.isAdmin ? "Admin access" : `${tier} access`}
            <span className="text-border">|</span>
            <span>Real-time sync on</span>
          </div>
          <SaveIndicator state={s.saveState} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)] gap-6 xl:gap-8">
          <aside className="iris-card rounded-2xl overflow-hidden h-fit lg:sticky lg:top-4 border border-border/70">
            <div className="p-4 border-b border-border/70">
              <div className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground mb-3">
                Explore settings
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find a section..."
                  aria-label="Find a settings section"
                  className="h-9 pl-9 text-xs bg-muted/30"
                />
              </div>
            </div>
            <nav aria-label="Settings sections" className="p-2.5">
              {[
                { label: "Personal", ids: ["preferences"] },
                ...(ctx.canEdit ? [{ label: "Overview", ids: ["health"] }] : []),
                { label: "Workspace", ids: ["organization", "departments", "employees", "studios"] },
                { label: "Operations", ids: ["sla", "routing", "ai", "notifications"] },
                { label: "Administration", ids: [...(ctx.isAdmin ? ["users"] : []), "permissions", "integrations", "audit"] },
              ].map((group) => {
                const sections = SETTINGS_SECTIONS.filter(
                  (sec) =>
                    group.ids.includes(sec.id) && sec.label.toLowerCase().includes(search.toLowerCase().trim()),
                );
                if (!sections.length) return null;
                return (
                  <div key={group.label} className="mb-2">
                    <div className="px-3 pt-3 pb-2 text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground/70">
                      {group.label}
                    </div>
                    {sections.map((sec) => (
                      <button
                        key={sec.id}
                        onClick={() => setActiveSection(sec.id)}
                        aria-current={activeSection === sec.id ? "page" : undefined}
                        className={cn(
                          "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[12px] font-medium transition-colors text-left",
                          activeSection === sec.id
                            ? "bg-primary/10 text-primary"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                        )}
                      >
                        <sec.icon className="w-4 h-4 shrink-0" />
                        {sec.label}
                        <ChevronRight
                          className={cn("w-3.5 h-3.5 ml-auto", activeSection === sec.id ? "opacity-100" : "opacity-0")}
                        />
                      </button>
                    ))}
                  </div>
                );
              })}
              {!SETTINGS_SECTIONS.some((sec) => sec.label.toLowerCase().includes(search.toLowerCase().trim())) && (
                <p className="px-3 py-4 text-xs text-muted-foreground">No sections found.</p>
              )}
            </nav>
            <div className="m-3 mt-1 rounded-xl bg-muted/50 p-3 text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-semibold text-foreground">Changes apply immediately.</span>
              <br />
              Every field persists to Neon and updates open views live.
            </div>
          </aside>

          <div className="min-w-0">
            <div className="mb-6 flex items-start gap-4">
              {(() => {
                const section = SETTINGS_SECTIONS.find((item) => item.id === activeSection)!;
                const Icon = section.icon;
                return (
                  <>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground mb-1">
                        {activeSection === "preferences" ? "Personal settings" : "Workspace settings"}
                      </div>
                      <h2 className="text-xl font-semibold tracking-tight">{section.label}</h2>
                      <p className="text-xs text-muted-foreground mt-1">{SECTION_DESCRIPTIONS[activeSection]}</p>
                    </div>
                  </>
                );
              })()}
            </div>
            {activeSection === "preferences" && <PreferencesSettings />}
            {activeSection === "organization" && <OrganizationSettings />}
            {activeSection === "departments" && <DepartmentsSettings />}
            {activeSection === "employees" && <EmployeesSettings />}
            {activeSection === "studios" && <StudiosSettings />}
            {activeSection === "sla" && <SLASettings />}
            {activeSection === "routing" && <RoutingSettings />}
            {activeSection === "ai" && <AIModelSettings />}
            {activeSection === "notifications" && <NotificationsSettings />}
            {activeSection === "integrations" && <IntegrationsSettings />}
            {activeSection === "health" && <HealthSettings onNavigate={(id) => setActiveSection(id as SectionId)} />}
            {activeSection === "users" && (
              <UsersAccessSettings
                data={ctx.data}
                patch={(r, key, changes) => ctx.patch(r, key, changes)}
                create={(r, row) => ctx.create(r, row)}
                setting={ctx.setting}
                saveSetting={ctx.saveSetting}
              />
            )}
            {activeSection === "permissions" && <PermissionsSettings />}
            {activeSection === "audit" && <AuditLogsSettings />}
          </div>
        </div>
      </div>
    </SettingsCtx.Provider>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "idle") return null;
  return (
    <div
      aria-live="polite"
      className={cn(
        "flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md",
        state === "saving" && "text-muted-foreground",
        state === "saved" && "text-emerald-600 dark:text-emerald-400",
        state === "error" && "text-rose-600 dark:text-rose-400",
      )}
    >
      {state === "saving" && (
        <>
          <Loader2 className="w-3 h-3 animate-spin" />
          Saving…
        </>
      )}
      {state === "saved" && (
        <>
          <CheckCircle2 className="w-3 h-3" />
          All changes saved
        </>
      )}
      {state === "error" && (
        <>
          <AlertTriangle className="w-3 h-3" />
          Last change not saved
        </>
      )}
    </div>
  );
}
