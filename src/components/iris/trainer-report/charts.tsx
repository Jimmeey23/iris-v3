"use client";

import type { RubricRow } from "@/lib/iris/trainer-directory";
import { THRESHOLD, indiaDate, scoreColor } from "@/components/iris/trainer-report/shared";

/** Score per assessment over time. Clicking a point loads that review into the rubric above. */
export function TrendChart({
  points, selectedId, onSelect,
}: {
  points: { id: string; at: string; score: number }[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  if (points.length < 2) {
    return (
      <p style={{ fontSize: 12, textAlign: "center", padding: "24px 0", color: "var(--muted-foreground)" }}>
        Two or more reviews are needed to plot a trend.
      </p>
    );
  }
  const w = 640, h = 150, pad = 22;
  const step = (w - pad * 2) / (points.length - 1);
  const y = (s: number) => h - pad - s / 100 * (h - pad * 2);
  const path = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${(pad + i * step).toFixed(1)},${y(p.score).toFixed(1)}`)
    .join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="tr-trend" role="img" aria-label="Assessment score trend">
      {[100, 80, 65, 50].map((g) => (
        <g key={g}>
          <line x1={pad} x2={w - pad} y1={y(g)} y2={y(g)} stroke="var(--border)" strokeDasharray="3 5" />
          <text x={2} y={y(g) + 3} style={{ fontSize: 10, fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)" }}>{g}</text>
        </g>
      ))}
      <line x1={pad} x2={w - pad} y1={y(THRESHOLD)} y2={y(THRESHOLD)} stroke="var(--tr-alert)" strokeOpacity=".5" strokeDasharray="2 3" />
      <text x={w - pad} y={y(THRESHOLD) - 4} textAnchor="end" style={{ fontSize: 9, fill: "var(--muted-foreground)", letterSpacing: ".08em" }}>THRESHOLD {THRESHOLD}</text>
      <path
        d={`${path} L${(pad + (points.length - 1) * step).toFixed(1)},${h - pad} L${pad},${h - pad} Z`}
        fill="var(--primary)" opacity=".08"
      />
      <path d={path} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((p, i) => {
        const active = p.id === selectedId;
        return (
          <g key={p.id} onClick={() => onSelect?.(p.id)} style={{ cursor: onSelect ? "pointer" : undefined }}>
            <circle
              cx={pad + i * step}
              cy={y(p.score)}
              r={active ? 5 : 3.5}
              fill={active ? "var(--primary)" : "var(--card)"}
              stroke="var(--primary)" strokeWidth="2"
            />
            <text
              x={pad + i * step}
              y={y(p.score) - 9}
              textAnchor="middle"
              style={{ fontSize: 10, fontWeight: 600, fill: active ? "var(--primary)" : "var(--foreground)" }}
            >
              {p.score}
            </text>
            <text x={pad + i * step} y={h - 5} textAnchor="middle" style={{ fontSize: 10, fill: "var(--muted-foreground)" }}>
              {indiaDate(p.at, true)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Criterion attainment against the trainer's own average. */
export function RadarChart({ rows, benchmark, size = 280, onPick }: { rows: RubricRow[]; benchmark: number; size?: number; onPick?: (category: string) => void }) {
  if (rows.length < 3) return null;
  const cx = size / 2, cy = size / 2, r = size * 0.29, n = rows.length, gutter = 52;
  const angle = (i: number) => i / n * Math.PI * 2 - Math.PI / 2;
  const pt = (i: number, frac: number) => [cx + Math.cos(angle(i)) * r * frac, cy + Math.sin(angle(i)) * r * frac];
  const poly = (frac: (i: number) => number) =>
    rows.map((_, i) => pt(i, Math.max(0, Math.min(1, frac(i)))).join(",")).join(" ");
  const short = (s: string) => s.length > 18 ? s.slice(0, 17).trimEnd() + "…" : s;
  return (
    <svg viewBox={`${-gutter} 0 ${size + gutter * 2} ${size}`} className="tr-radar" role="img" aria-label="Rubric attainment radar">
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon key={f} points={poly(() => f)} fill="none" stroke="var(--border)" />
      ))}
      {rows.map((_, i) => {
        const [x, y] = pt(i, 1);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--border)" />;
      })}
      <polygon points={poly(() => benchmark / 100)} fill="none" stroke="var(--muted-foreground)" strokeWidth="1.5" strokeDasharray="4 4" />
      <polygon points={poly((i) => rows[i].pct / 100)} fill="var(--primary)" fillOpacity=".16" stroke="var(--primary)" strokeWidth="2" />
      {rows.map((row, i) => {
        const [x, y] = pt(i, row.pct / 100);
        return (
          <circle key={row.category} cx={x} cy={y} r="4" fill={scoreColor(row.pct)} stroke="var(--card)" strokeWidth="1.5"
            onClick={() => onPick?.(row.category)} style={{ cursor: onPick ? "pointer" : undefined }}><title>{`${row.category}: ${row.pct}%`}</title></circle>
        );
      })}
      {rows.map((row, i) => {
        const [x, y] = pt(i, 1.3);
        return (
          <text
            key={row.category}
            x={x} y={y}
            textAnchor="middle"
            dominantBaseline="middle"
            style={{ fontSize: 10, fontWeight: 600, fill: "var(--muted-foreground)", cursor: onPick ? "pointer" : undefined }}
            onClick={() => onPick?.(row.category)}
            className={onPick ? "tr-radar-label" : undefined}
          >
            {short(row.category)}
          </text>
        );
      })}
    </svg>
  );
}
