"use client";

import { absUrl } from "@/lib/iris/utils";
import * as React from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Brain, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useS, SettingsCard, AddButton, ReadOnlyNote, AddForm, Field, NativeSelect, AutoInput, withCurrent, IconButton } from "@/components/iris/views/settings/shared";

const AI_MODELS: Record<string, string[]> = {
  Anthropic: ["claude-opus-5-5", "claude-sonnet-4-5", "claude-haiku-4-5"],
  OpenAI: ["gpt-4o", "gpt-4o-mini"],
};

const AI_PURPOSES = [
  "Primary Conversational",
  "Classification & Extraction",
  "Investigation & Reasoning",
  "Summarization",
  "Fallback (auto)",
];

export function AIModelSettings() {
  const { data, isAdmin, patch, create, remove, setting, saveSetting } = useS();
  const [adding, setAdding] = React.useState(false);
  const blank = {
    provider: "Anthropic",
    model: "claude-sonnet-4-5",
    purpose: "Primary Conversational",
    temperature: "0.5",
    max_tokens: "4096",
  };
  const [n, setN] = React.useState(blank);
  const [usage, setUsage] = React.useState<{
    model: string;
    today: { tokens: number; costUsd: number; calls: number };
    month: { tokens: number; costUsd: number };
  } | null>(null);

  React.useEffect(() => {
    fetch(absUrl("/api/ai/usage"), { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setUsage(j))
      .catch(() => {});
  }, [data.ai_models, data.app_settings]);

  const num = (key: string, v: string, min = 0) => {
    const x = Number(v);
    if (!Number.isFinite(x) || x < min) return toast.error("Enter a valid number");
    return saveSetting(key, x);
  };

  return (
    <>
      {usage && (
        <div className="iris-card p-4 mb-5 rounded-2xl border border-border/70 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Active Runtime Model
            </div>
            <div className="text-[14px] font-mono font-semibold text-primary mt-0.5">{usage.model}</div>
          </div>
          <div className="flex gap-6 text-[12px]">
            <div>
              <div className="text-[10px] text-muted-foreground uppercase">Today (IST)</div>
              <div className="font-semibold tabular-nums">
                {usage.today.tokens.toLocaleString()} tokens · ${usage.today.costUsd.toFixed(3)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground uppercase">Month to Date</div>
              <div className="font-semibold tabular-nums">
                {usage.month.tokens.toLocaleString()} tokens · ${usage.month.costUsd.toFixed(2)}
              </div>
            </div>
          </div>
        </div>
      )}

      <SettingsCard
        title="AI Models"
        description="Models IRIS uses per task. Setting a Claude model as PRIMARY immediately routes AI Assistant & Intake Classification turns through it."
        action={<AddButton label="Add Model" onClick={() => setAdding(true)} disabled={!isAdmin} />}
      >
        <ReadOnlyNote show={!isAdmin} />
        <AddForm
          open={adding}
          onCancel={() => {
            setAdding(false);
            setN(blank);
          }}
          onSubmit={() => create("ai_models", n)}
        >
          <Field label="Provider">
            <NativeSelect
              className="w-full"
              value={n.provider}
              onChange={(v) => setN({ ...n, provider: v, model: AI_MODELS[v]?.[0] ?? "" })}
              options={["Anthropic", "OpenAI"].map((v) => ({ value: v, label: v }))}
            />
          </Field>
          <Field label="Model id">
            <AutoInput
              className="w-full font-mono"
              suggestions={AI_MODELS[n.provider] ?? []}
              value={n.model}
              onSave={(v) => setN({ ...n, model: v })}
              placeholder="claude-opus-5-5"
            />
          </Field>
          <Field label="Used for">
            <NativeSelect
              className="w-full"
              value={n.purpose}
              onChange={(v) => setN({ ...n, purpose: v })}
              options={AI_PURPOSES.map((v) => ({ value: v, label: v }))}
            />
          </Field>
          <Field label="Temperature (0–2)">
            <Input
              type="number"
              step={0.1}
              min={0}
              max={2}
              className="h-7 text-[12px]"
              value={n.temperature}
              onChange={(e) => setN({ ...n, temperature: e.target.value })}
            />
          </Field>
          <Field label="Max tokens">
            <Input
              type="number"
              min={1}
              className="h-7 text-[12px]"
              value={n.max_tokens}
              onChange={(e) => setN({ ...n, max_tokens: e.target.value })}
            />
          </Field>
        </AddForm>
        <div className="space-y-2">
          {data.ai_models.map((m) => (
            <div
              key={m.id}
              className={cn("p-3 rounded-lg border", m.is_primary ? "border-primary/40 bg-primary/5" : "border-border")}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Brain className={cn("w-4 h-4", m.provider === "OpenAI" ? "text-emerald-500" : "text-orange-500")} />
                <NativeSelect
                  value={m.provider}
                  disabled={!isAdmin}
                  onChange={(v) => patch("ai_models", m.id, { provider: v })}
                  options={["Anthropic", "OpenAI"].map((v) => ({ value: v, label: v }))}
                />
                <NativeSelect
                  className="w-52 font-mono"
                  value={m.model}
                  disabled={!isAdmin}
                  options={withCurrent(AI_MODELS[m.provider] ?? [], m.model)}
                  onChange={(v) => patch("ai_models", m.id, { model: v })}
                />
                <NativeSelect
                  className="flex-1 min-w-[160px]"
                  value={m.purpose}
                  disabled={!isAdmin}
                  options={withCurrent(AI_PURPOSES, m.purpose)}
                  onChange={(v) => patch("ai_models", m.id, { purpose: v })}
                />
                {m.is_primary ? (
                  <Badge variant="outline" className="text-[9px] h-5 px-1.5 bg-primary/10 text-primary border-primary/30">
                    PRIMARY
                  </Badge>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 text-[10px]"
                    disabled={!isAdmin}
                    onClick={() => patch("ai_models", m.id, { is_primary: true })}
                  >
                    Make primary
                  </Button>
                )}
                <Switch
                  checked={m.is_active}
                  disabled={!isAdmin}
                  onCheckedChange={(v) => patch("ai_models", m.id, { is_active: v })}
                  aria-label="Active"
                />
                <IconButton
                  label={`Delete ${m.model}`}
                  danger
                  disabled={!isAdmin || m.is_primary}
                  onClick={() => remove("ai_models", m.id, `${m.provider} ${m.model}`)}
                >
                  <Trash2 className="w-3 h-3" />
                </IconButton>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2 max-w-sm">
                <Field label="Temperature (0–2)">
                  <AutoInput
                    type="number"
                    step={0.1}
                    min={0}
                    value={m.temperature}
                    disabled={!isAdmin}
                    onSave={(v) =>
                      Number(v) >= 0 && Number(v) <= 2
                        ? patch("ai_models", m.id, { temperature: v })
                        : toast.error("Temperature must be 0–2")
                    }
                  />
                </Field>
                <Field label="Max tokens">
                  <AutoInput
                    type="number"
                    min={1}
                    value={m.max_tokens}
                    disabled={!isAdmin}
                    onSave={(v) =>
                      Number(v) > 0 ? patch("ai_models", m.id, { max_tokens: v }) : toast.error("Must be above 0")
                    }
                  />
                </Field>
              </div>
            </div>
          ))}
        </div>
      </SettingsCard>

      <SettingsCard
        title="AI Behaviour & Spending Guardrails"
        description="Hard token and USD limits are enforced live before every model turn."
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <Field label="Daily token limit (0 = unlimited)">
            <AutoInput
              type="number"
              min={0}
              value={setting("ai.daily_token_limit")}
              disabled={!isAdmin}
              onSave={(v) => num("ai.daily_token_limit", v)}
            />
          </Field>
          <Field label="Monthly budget USD (0 = unlimited)">
            <AutoInput
              type="number"
              min={0}
              value={setting("ai.monthly_budget_usd")}
              disabled={!isAdmin}
              onSave={(v) => num("ai.monthly_budget_usd", v)}
            />
          </Field>
          <Field label="Alert at (% of budget)">
            <AutoInput
              type="number"
              min={1}
              value={setting("ai.alert_threshold_pct")}
              disabled={!isAdmin}
              onSave={(v) => num("ai.alert_threshold_pct", v, 1)}
            />
          </Field>
          <Field label="Min. confidence to skip AI (%)">
            <AutoInput
              type="number"
              min={0}
              value={setting("ai.confidence_threshold")}
              disabled={!isAdmin}
              onSave={(v) => num("ai.confidence_threshold", v)}
            />
          </Field>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70">
            <div>
              <div className="text-[12px] font-semibold">AI Intake Auto-Triage</div>
              <div className="text-[11px] text-muted-foreground">
                Invoke Claude fallback classification when deterministic rules score below threshold
              </div>
            </div>
            <Switch
              checked={setting("ai.auto_triage") !== false}
              disabled={!isAdmin}
              onCheckedChange={(v) => saveSetting("ai.auto_triage", v)}
            />
          </label>
          <label className="flex items-center justify-between p-3 rounded-xl border border-border/70">
            <div>
              <div className="text-[12px] font-semibold">Auto-Investigation Notes</div>
              <div className="text-[11px] text-muted-foreground">
                Pre-populate structured investigation triage notes on newly filed tickets
              </div>
            </div>
            <Switch
              checked={Boolean(setting("ai.auto_investigate"))}
              disabled={!isAdmin}
              onCheckedChange={(v) => saveSetting("ai.auto_investigate", v)}
            />
          </label>
        </div>
      </SettingsCard>
    </>
  );
}
