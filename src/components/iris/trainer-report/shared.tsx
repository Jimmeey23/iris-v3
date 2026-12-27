"use client";

import * as React from "react";
import type { Assessment, RubricRow, FeedbackRow } from "@/lib/iris/trainer-directory";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/* One restrained palette: ink and grey for structure, the app accent for data,
 * and a single alert colour reserved for results under the 65% threshold. */
export const ALERT = "var(--tr-alert)";

export const THRESHOLD = 65;

export const scoreColor = (v: number) => (v > 0 && v < THRESHOLD ? ALERT : "var(--primary)");

/** indiaDate from reference repo - formats in Asia/Kolkata timezone. */
export function indiaDate(v: unknown, short = false): string {
  if (!v) return "-";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    ...(short ? {} : { year: "numeric", hour: "numeric", minute: "2-digit" }),
  }).format(d);
}

export function RubricBar({ category, score, weightage, pct, onOpen }: RubricRow & { onOpen?: () => void }) {
  return (
    <div className={onOpen ? "tr-click tr-rubric-row" : undefined} role={onOpen ? "button" : undefined} tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen} onKeyDown={onOpen ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen()) : undefined}
      title={onOpen ? `See ${category} across every review` : undefined}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: "var(--foreground)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {category}
        </span>
        <span className="tr-num" style={{ flexShrink: 0 }}>
          <span style={{ color: "var(--muted-foreground)" }}>{score}/{weightage}</span>
          <b style={{ color: pct < THRESHOLD ? ALERT : "var(--foreground)", marginLeft: 8 }}>{pct}%</b>
        </span>
      </div>
      <div className="tr-bar">
        <div style={{ width: `${Math.max(2, Math.min(100, pct))}%`, background: scoreColor(pct) }} />
        <i className="tr-bar-tick" style={{ left: `${THRESHOLD}%` }} aria-hidden />
      </div>
    </div>
  );
}

export function IrisBadge({
  tone,
  children,
}: {
  tone?: string;
  children: React.ReactNode;
}) {
  const cls = tone === "red" ? "tr-chip tr-chip-alert" : tone === "blue" ? "tr-chip tr-chip-accent" : "tr-chip";
  return (
    <span className={cls}>
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Drill-down                                                          */
/* ------------------------------------------------------------------ */

export type Drill =
  | { kind: "reviews"; title: string; subtitle?: string; reviews: Assessment[] }
  | { kind: "criterion"; category: string }
  | { kind: "feedback"; title: string; subtitle?: string; items: FeedbackRow[] }
  | { kind: "compare" };
