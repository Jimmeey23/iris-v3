import type { ViewName } from "./store";

/**
 * The menu: a few places, each with its related screens as tabs. Every screen keeps its own
 * address (see routes.ts), so old links and bookmarks still work.
 */
export type NavView = {
  view: ViewName;
  label: string;
  /** Who can open it. Everyone when not set. */
  only?: "admin" | "manager";
};
export type NavSection = { id: string; label: string; views: NavView[] };

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "today",
    label: "Today",
    views: [
      { view: "today", label: "Today" },
      { view: "my_tickets", label: "My work" },
    ],
  },
  { id: "report", label: "Report", views: [{ view: "report", label: "Report an issue" }] },
  {
    id: "tickets",
    label: "Tickets",
    views: [
      { view: "all_tickets", label: "All" },
      { view: "department_queue", label: "My department" },
      { view: "escalations", label: "Escalated or late" },
    ],
  },
  { id: "feedback", label: "Feedback", views: [{ view: "feedback", label: "Feedback" }] },
  {
    id: "insights",
    label: "Insights",
    views: [
      { view: "overview", label: "Overview" },
      { view: "analytics", label: "Analytics" },
      { view: "reports", label: "Reports" },
      { view: "radar", label: "Radar" },
    ],
  },
  {
    id: "studio",
    label: "Studio",
    views: [
      { view: "equipment", label: "Equipment" },
      { view: "momence", label: "Members and classes" },
      { view: "trainers", label: "Trainers", only: "admin" },
    ],
  },
  {
    id: "knowledge",
    label: "Knowledge",
    views: [
      { view: "knowledge_base", label: "Guides" },
      { view: "templates", label: "Templates" },
    ],
  },
  { id: "ask", label: "Ask IRIS", views: [{ view: "ai_assistant", label: "Ask IRIS" }] },
  {
    id: "admin",
    label: "Settings",
    views: [
      { view: "settings", label: "Settings" },
      { view: "email_templates", label: "Emails", only: "manager" },
    ],
  },
];

export const sectionOf = (view: ViewName) => NAV_SECTIONS.find((s) => s.views.some((v) => v.view === view)) ?? null;

export const isLocked = (v: NavView, tier: string) =>
  (v.only === "admin" && tier !== "admin") || (v.only === "manager" && tier !== "admin" && tier !== "manager");

/** What each screen is called, e.g. in "who is online". */
export const VIEW_LABELS = Object.fromEntries(
  NAV_SECTIONS.flatMap((s) => s.views.map((v) => [v.view, v.view === "all_tickets" ? "All tickets" : v.label])),
) as Record<ViewName, string>;
