"use client";

import * as React from "react";
import { ArrowRight, BookOpen, CalendarCheck, PenLine, RefreshCw, Search, Sparkles } from "lucide-react";
import { KNOWLEDGE_ARTICLES } from "@/lib/iris/knowledge-base-data";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";
import { studioHours } from "@/lib/iris/sla-display";
import { useAppStore } from "@/lib/iris/store";
import { buildToday } from "@/lib/iris/today";
import { EMPLOYEE_MAP, STUDIO_MAP } from "@/lib/iris/types";
import { pickStarters, relevantStudios, starterPool, type ChatContext, type Starter } from "@/lib/iris/chat-starters";
import { cn } from "@/lib/utils";

export const shortStudio = (code: string) => (STUDIO_MAP[code]?.name ?? code).split(",")[0];
const ownerName = (id: string) => EMPLOYEE_MAP[id]?.name ?? null;

/** Everything the greeting and quick starts look at, read fresh from the live lists. */
export function chatContext(): ChatContext {
  const { currentUser: user, chatStudio } = useAppStore.getState();
  return {
    user,
    tickets: ALL_TICKETS,
    today: buildToday(ALL_TICKETS, { me: user.id, scope: "mine", canAssign: user.tier !== "executive", ownerName, hours: studioHours() }),
    studios: chatStudio ? [chatStudio] : relevantStudios(user, ALL_TICKETS),
    studioName: shortStudio,
    ownerName,
    articles: KNOWLEDGE_ARTICLES,
    now: new Date(),
  };
}

// What this person saw lately, so the next chat opens differently. Ids only, no ticket text.
const seenKey = (kind: string) => `iris.chat-seen.${kind}.${useAppStore.getState().currentUser.userId}`;
export function readSeen(kind: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(seenKey(kind)) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function noteSeen(kind: string, ids: string[], keep: number) {
  try {
    localStorage.setItem(seenKey(kind), JSON.stringify([...new Set([...ids, ...readSeen(kind)])].slice(0, keep)));
  } catch {
    /* blocked storage: the picks are still random */
  }
}

const SWAP_EVERY_MS = 12_000;

/** `n` quick starts for this person. While `live`, one changes every few seconds. */
export function useStarters(n: number, live: boolean) {
  const studio = useAppStore((s) => s.chatStudio);
  const [list, setList] = React.useState<Starter[]>([]);
  const paused = React.useRef(false);
  const swappedAt = React.useRef(0);

  const shuffle = React.useCallback(() => {
    // In fours (one group each for the chat and the panel beside it), so each is a mix.
    const pool = starterPool(chatContext());
    const next: Starter[] = [];
    while (next.length < n) {
      const more = pickStarters(pool, Math.min(4, n - next.length), { recent: readSeen("starters"), not: next });
      if (!more.length) break;
      next.push(...more);
    }
    noteSeen("starters", next.map((s) => s.id), 16);
    setList(next);
  }, [n]);
  React.useEffect(shuffle, [shuffle, studio]);

  React.useEffect(() => {
    if (!live) return;
    let slot = 0;
    const timer = window.setInterval(() => {
      if (paused.current || document.hidden) return;
      setList((cur) => {
        if (!cur.length) return cur;
        const at = slot++ % cur.length;
        const [next] = pickStarters(starterPool(chatContext()), 1, { recent: readSeen("starters"), not: cur });
        if (!next) return cur;
        noteSeen("starters", [next.id], 16);
        swappedAt.current = Date.now();
        return cur.map((s, i) => (i === at ? next : s));
      });
    }, SWAP_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [live]);

  /** Holds still while someone is pointing at or tabbing through them. */
  const hold = {
    onPointerEnter: () => { paused.current = true; },
    onPointerLeave: () => { paused.current = false; },
    onFocus: () => { paused.current = true; },
    onBlur: () => { paused.current = false; },
  };
  /** A tap that lands just as one changes was meant for the old one. */
  const settled = () => Date.now() - swappedAt.current > 500;
  return { list, shuffle, hold, settled };
}

const ICON = { yours: CalendarCheck, report: PenLine, ask: Search, guide: BookOpen } as const;

export function StarterButton({ starter, onPick, compact }: { starter: Starter; onPick: (s: Starter) => void; compact?: boolean }) {
  const Icon = starter.ai ? Sparkles : ICON[starter.group];
  return (
    <button
      type="button"
      onClick={() => onPick(starter)}
      title={starter.ai ? `${starter.label} (uses AI)` : starter.label}
      className={cn(
        "iris-fade-in group flex items-center gap-2 min-w-0 text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary",
        compact
          ? "shrink-0 max-w-[260px] h-7 px-2.5 rounded-full border border-border/70 text-[11.5px] text-muted-foreground hover:text-foreground hover:border-primary/40"
          : "w-full min-h-10 px-3 py-2 rounded-xl border border-border/70 text-[12.5px] hover:border-primary/40 hover:bg-muted/60",
      )}
    >
      <Icon className="w-3.5 h-3.5 shrink-0 text-primary" />
      <span className={cn("flex-1 min-w-0", compact ? "truncate" : "line-clamp-2 leading-snug")}>{starter.label}</span>
      {!compact && <ArrowRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" />}
    </button>
  );
}

export function ShuffleButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-[11.5px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
      <RefreshCw className="w-3 h-3" />Show others
    </button>
  );
}
