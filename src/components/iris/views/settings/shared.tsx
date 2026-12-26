"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Plus, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// ─────────────────────────────────────────────────────────────────────────────
// Data + saving
// ─────────────────────────────────────────────────────────────────────────────

export type Row = Record<string, any>;

export type Bundle = {
  departments: Row[];
  studios: Row[];
  employees: Row[];
  sla_definitions: Row[];
  routing_rules: Row[];
  ai_models: Row[];
  notification_rules: Row[];
  roles: Row[];
  integrations: Row[];
  app_settings: Row[];
  audit_log: Row[];
  users: Row[];
  preferences?: Row | null;
  me: { tier: "admin" | "manager" | "executive"; userId: string; employeeId?: string | null; email?: string };
};

export type Resource = Exclude<keyof Bundle, "app_settings" | "audit_log" | "preferences" | "me">;

export type Ctx = {
  data: Bundle;
  setData: React.Dispatch<React.SetStateAction<Bundle | null>>;
  canEdit: boolean;
  isAdmin: boolean;
  myDepartmentCode: string | null;
  patch: (r: Resource, key: string, changes: Row) => Promise<boolean>;
  create: (r: Resource, row: Row) => Promise<boolean>;
  remove: (r: Resource, key: string, label: string) => Promise<void>;
  setting: (key: string) => any;
  saveSetting: (key: string, value: unknown) => Promise<void>;
  reload: () => Promise<void>;
};

export const SettingsCtx = React.createContext<Ctx | null>(null);

export const useS = () => React.useContext(SettingsCtx)!;

// ─────────────────────────────────────────────────────────────────────────────
// Small auto-saving inputs
// ─────────────────────────────────────────────────────────────────────────────

export function AutoInput({
  value,
  onSave,
  type = "text",
  className,
  placeholder,
  disabled,
  min,
  step,
  suggestions,
}: {
  suggestions?: string[];
  value: string | number | null | undefined;
  onSave: (v: string) => unknown;
  type?: "text" | "number" | "email";
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  min?: number;
  step?: number;
}) {
  const initial = value === null || value === undefined ? "" : String(value);
  const [draft, setDraft] = React.useState<string | null>(null);
  const v = draft ?? initial;
  const listId = React.useId();
  const commit = () => {
    if (draft === null) return;
    const trimmed = draft.trim();
    setDraft(null);
    if (trimmed === initial.trim()) return;
    if (type === "number" && trimmed !== "" && !Number.isFinite(Number(trimmed))) {
      return;
    }
    onSave(trimmed);
  };
  return (
    <>
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      )}
      <Input
        list={suggestions ? listId : undefined}
        type={type}
        value={v}
        min={min}
        step={step}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setDraft(null);
        }}
        className={cn("h-7 text-[12px]", className)}
      />
    </>
  );
}

export function NativeSelect({
  value,
  onChange,
  options,
  disabled,
  className,
}: {
  value: string | null | undefined;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  className?: string;
}) {
  // Some option lists (e.g. subcategories shared by two categories) repeat a value;
  // a <select> can't tell them apart anyway, so keep the first and avoid duplicate keys.
  const seen = new Set<string>();
  const unique = options.filter((o) => (seen.has(o.value) ? false : (seen.add(o.value), true)));
  return (
    <select
      value={value ?? ""}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-7 px-2 text-[12px] rounded-md border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-60",
        className,
      )}
    >
      {unique.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <div className="text-[10px] font-medium text-muted-foreground mb-1">{label}</div>
      {children}
    </label>
  );
}

export function SettingsCard({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="iris-card overflow-hidden mb-5 rounded-2xl border border-border/70 shadow-sm">
      <div className="px-5 sm:px-6 py-5 border-b border-border/70 flex items-center gap-3 flex-wrap">
        <div className="flex-1 min-w-[200px]">
          <div className="text-[15px] font-semibold tracking-tight">{title}</div>
          {description && <div className="text-[12px] text-muted-foreground mt-1 leading-relaxed">{description}</div>}
        </div>
        {action}
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </div>
  );
}

export function IconButton({
  onClick,
  label,
  danger,
  disabled,
  children,
}: {
  onClick: () => void;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn("h-7 w-7 shrink-0", danger && "text-rose-500 hover:text-rose-600")}
    >
      {children}
    </Button>
  );
}

export function AddForm({
  open,
  onCancel,
  onSubmit,
  children,
}: {
  open: boolean;
  onCancel: () => void;
  onSubmit: () => Promise<boolean>;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = React.useState(false);
  if (!open) return null;
  return (
    <form
      className="mb-3 p-3 rounded-lg border border-dashed border-primary/40 bg-primary/5 space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await onSubmit();
        setBusy(false);
        if (ok) onCancel();
      }}
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">{children}</div>
      <div className="flex gap-2 justify-end">
        <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" className="h-7 text-[11px]" disabled={busy}>
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : "Add"}
        </Button>
      </div>
    </form>
  );
}

export function AddButton({ onClick, label, disabled }: { onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <Button size="sm" className="h-7 text-[11px]" onClick={onClick} disabled={disabled}>
      <Plus className="w-3 h-3 mr-1" />
      {label}
    </Button>
  );
}

export const deptOptions = (d: Bundle) => d.departments.map((x) => ({ value: x.code, label: `${x.name} (${x.code})` }));

export const CITIES = ["Mumbai", "Bengaluru"];

export const withCurrent = (opts: string[], cur?: string | null) => {
  const list = cur && !opts.includes(cur) ? [cur, ...opts] : opts;
  return list.map((v) => ({ value: v, label: v }));
};

export function ReadOnlyNote({ show, text = "Only admins can change this section." }: { show: boolean; text?: string }) {
  if (!show) return null;
  return (
    <div className="mb-3 p-2.5 rounded-md bg-muted/40 border border-border flex items-center gap-2 text-[11px] text-muted-foreground">
      <Lock className="w-3.5 h-3.5 shrink-0" />
      {text}
    </div>
  );
}
