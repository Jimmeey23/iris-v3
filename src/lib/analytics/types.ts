import type { Bucket, CompareId, DateRange, PresetId } from "./period";

/** One ticket, reduced to what the numbers need. Times are epoch ms. */
export type Fact = {
  id: string;
  ref: string;
  title: string;
  category: string;
  subcategory: string | null;
  priority: string;
  status: string;
  studio: string | null;
  department: string | null;
  owner: string | null;
  source: string;
  createdAt: number;
  /** When it was resolved or closed; null while open. */
  doneAt: number | null;
  respondedAt: number | null;
  responseDue: number | null;
  resolutionDue: number | null;
  slaPaused: boolean;
  escalation: number;
  infoOnly: boolean;
  legacy: boolean;
  member: string | null;
  memberId: string | null;
  asset: string | null;
  sentiment: string | null;
  hasResolution: boolean;
  safetyWords: boolean;
};
export type Reopen = { id: string; at: number };

export type Filters = { studios: string[]; departments: string[]; priorities: string[]; categories: string[]; sources: string[]; owners: string[] };
export const NO_FILTERS: Filters = { studios: [], departments: [], priorities: [], categories: [], sources: [], owners: [] };
export type Query = { preset: PresetId; range: DateRange; compareId: CompareId; compare: DateRange | null; filters: Filters; now: number };

export type Names = { studios: Record<string, string>; departments: Record<string, string>; owners: Record<string, string>; capacity: Record<string, number> };

export type Dim = "studio" | "department" | "category" | "issue" | "priority" | "source" | "owner";
export type Metrics = {
  raised: number;
  resolved: number;
  open: number;
  overdue: number;
  slaDue: number;
  slaMet: number;
  slaPct: number | null;
  respDue: number;
  respMet: number;
  respPct: number | null;
  medianH: number | null;
  p90H: number | null;
  medianRespH: number | null;
  escalated: number;
  escalationPct: number | null;
  reopened: number;
  reopenPct: number | null;
  critical: number;
};
export type MetricKey = keyof Metrics;
export type Row = { key: string; label: string; cur: Metrics; prev: Metrics | null };
export type Slice =
  | "raised" | "resolved" | "open" | "overdue" | "sla_missed" | "resp_missed" | "escalated" | "reopened" | "critical"
  | "no_studio" | "no_subcategory" | "no_owner" | "no_response" | "no_resolution" | "no_member" | "safety_closed" | "closed_info";
export type Finding = { tone: "good" | "watch" | "act"; title: string; detail: string; slice: Slice; dim?: Dim; value?: string; studio?: string };
export type QualityCheck = { id: Slice; label: string; why: string; count: number; of: number };

export type AnalyticsResult = {
  range: DateRange;
  compare: DateRange | null;
  rangeLabel: string;
  compareLabel: string | null;
  bucket: Bucket;
  generatedAt: string;
  ticketsCovered: number;
  excluded: { infoOnly: number; legacy: number };
  total: { cur: Metrics; prev: Metrics | null };
  trend: Array<{ label: string; from: string; to: string; partial: boolean; raised: number; resolved: number; open: number; slaPct: number | null; medianH: number | null }>;
  by: Record<Dim, Row[]>;
  months: { columns: string[]; last: string; total: Metrics[]; byStudio: MonthRow[]; byDepartment: MonthRow[]; byCategory: MonthRow[] };
  heatmap: number[][];
  ageing: Array<{ label: string; P0: number; P1: number; P2: number; P3: number; total: number }>;
  dueSoon: { today: number; next3: number; overdue: number; noTarget: number };
  matrix: { studios: Array<{ key: string; label: string }>; categories: string[]; values: number[][] };
  repeats: Array<{ issue: string; studio: string; studioKey: string; count: number; open: number; previous: number | null; lastAt: number }>;
  members: Array<{ member: string; count: number; open: number; negative: number; lastAt: number; topIssue: string }>;
  assets: Array<{ asset: string; studio: string; count: number; open: number; lastAt: number }>;
  sentiment: Array<{ label: string; count: number }>;
  sentimentRecorded: number;
  findings: Finding[];
  quality: QualityCheck[];
};
export type MonthRow = { key: string; label: string; values: Metrics[] };
