"use client";

import * as React from "react";
import { api } from "@/lib/iris/live-data";
import type { IntakeRouting, IntakeState } from "@/lib/iris/store";

type Preview = IntakeRouting & { priority: IntakeState["priority"] };

/** A report about a trainer goes to that trainer's own manager. */
const trainerOf = (s: IntakeState) => s.trainer?.name ?? s.trainerNameHint ?? null;
const keyOf = (s: IntakeState) => [s.category, s.subcategory, s.studioCode, s.priority, trainerOf(s)].join("|");

/**
 * Keeps the owner and deadline shown on a report in step with its type, studio and priority.
 * The server works them out with the code that files the ticket.
 */
export function useRoutePreview(state: IntakeState | null, apply: (patch: Partial<IntakeState>) => void, enabled = true) {
  // The reading that came with the classification is already right for the first choices.
  const done = React.useRef(state?.routing ? keyOf(state) : "");
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const latest = React.useRef({ state, apply });
  React.useEffect(() => {
    latest.current = { state, apply };
  });
  const key = state?.category ? keyOf(state) : "";

  React.useEffect(() => {
    if (!enabled || !key || key === done.current) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const s = latest.current.state;
      if (!s) return;
      setLoading(true);
      setFailed(false);
      try {
        const { routing } = await api<{ routing: Preview }>("/api/intake/route-preview", {
          method: "POST",
          json: {
            title: s.title, description: s.text, category: s.category, subcategory: s.subcategory, studioCode: s.studioCode,
            priority: s.priority, manualPriority: !s.prioritySuggested, departmentCode: s.department, trainerName: trainerOf(s),
            // The AI's reading of the issue still holds while its type is unchanged.
            ...(s.routing?.decidedBy === "ai" ? { routingRule: s.routing.ruleId, routingAlso: s.routing.alsoRuleIds } : {}),
          },
        });
        if (stale) return;
        const priority = s.prioritySuggested ? routing.priority : s.priority;
        done.current = keyOf({ ...s, priority });
        latest.current.apply({ routing, department: routing.departmentCode, priority });
      } catch {
        if (!stale) setFailed(true);
      } finally {
        if (!stale) setLoading(false);
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key, enabled]);

  return { loading, failed };
}
