"use client";

import * as React from "react";
import { Building2, ChevronDown, MessageCircleQuestion, TicketPlus, Wand2 } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ChatCommand } from "@/lib/iris/chat-commands";
import { useAppStore, type ChatMode } from "@/lib/iris/store";
import { STUDIOS } from "@/lib/iris/types";
import { shortStudio } from "@/components/iris/chat-starters";
import { cn } from "@/lib/utils";

const MODES: Array<{ id: ChatMode; label: string; hint: string; icon: typeof Wand2 }> = [
  { id: "auto", label: "Auto", hint: "IRIS works out if it's a report or a question", icon: Wand2 },
  { id: "report", label: "Report", hint: "Always start or add to a ticket", icon: TicketPlus },
  { id: "ask", label: "Ask", hint: "Always answer, never open a form", icon: MessageCircleQuestion },
];
const pill = (on: boolean) =>
  cn("inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12px] font-medium transition-colors min-w-0", on ? "bg-primary/12 text-primary hover:bg-primary/20" : "text-muted-foreground hover:text-foreground hover:bg-muted");

export function ModePicker() {
  const mode = useAppStore((s) => s.chatMode);
  const set = useAppStore((s) => s.setChatPrefs);
  const cur = MODES.find((m) => m.id === mode)!;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={pill(mode !== "auto")} aria-label={`Message type: ${cur.label}`}>
        <cur.icon className="w-3.5 h-3.5 shrink-0" />{cur.label}<ChevronDown className="w-3 h-3 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-72">
        <DropdownMenuLabel className="text-[11px] text-muted-foreground font-medium">Treat my messages as</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={mode} onValueChange={(v) => set({ chatMode: v as ChatMode })}>
          {MODES.map((m) => (
            <DropdownMenuRadioItem key={m.id} value={m.id} className="py-2">
              <span><span className="block text-[12.5px] font-medium">{m.label}</span><span className="block text-[11px] text-muted-foreground">{m.hint}</span></span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function StudioPicker() {
  const studio = useAppStore((s) => s.chatStudio);
  const set = useAppStore((s) => s.setChatPrefs);
  const mine = useAppStore((s) => s.currentUser.studioCodes);
  const options = STUDIOS.filter((s) => !mine?.length || mine.includes(s.code));
  if (options.length < 2) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={pill(Boolean(studio))} aria-label={`Studio: ${studio ? shortStudio(studio) : "any"}`}>
        <Building2 className="w-3.5 h-3.5 shrink-0" /><span className={cn("truncate max-w-[110px]", !studio && "hidden sm:inline")}>{studio ? shortStudio(studio) : "Any studio"}</span><ChevronDown className="w-3 h-3 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-64 max-h-80 overflow-y-auto">
        <DropdownMenuLabel className="text-[11px] text-muted-foreground font-medium">Use this studio when I don&apos;t name one</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={studio ?? ""} onValueChange={(v) => set({ chatStudio: v || null })}>
          <DropdownMenuRadioItem value="" className="text-[12.5px]">Any studio</DropdownMenuRadioItem>
          {options.map((s) => <DropdownMenuRadioItem key={s.code} value={s.code} className="text-[12.5px]">{shortStudio(s.code)}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** List shown above the box while a message starts with "/". */
export function CommandMenu({ items, active, onHover, onPick }: { items: ChatCommand[]; active: number; onHover: (i: number) => void; onPick: (c: ChatCommand) => void }) {
  const ref = React.useRef<HTMLUListElement>(null);
  React.useEffect(() => { ref.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);
  return (
    <ul ref={ref} id="iris-commands" role="listbox" aria-label="Shortcuts" className="absolute bottom-full left-0 right-0 sm:right-auto sm:w-[380px] mb-2 z-20 max-h-72 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg">
      {items.length === 0 && <li className="px-3 py-2 text-[12px] text-muted-foreground">No shortcut by that name. Keep typing to send it as a message.</li>}
      {items.map((c, i) => (
        <li key={c.id} id={`iris-cmd-${c.id}`} role="option" aria-selected={i === active}
          onPointerMove={() => onHover(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c)}
          className={cn("cursor-pointer rounded-lg px-3 py-2", i === active && "bg-accent text-accent-foreground")}>
          <span className="block text-[12.5px] font-medium">{c.label}</span>
          <span className="block text-[11px] text-muted-foreground">{c.hint}</span>
        </li>
      ))}
    </ul>
  );
}
