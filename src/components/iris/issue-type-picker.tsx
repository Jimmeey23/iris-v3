"use client";

import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ISSUE_GROUPS, issueTypeFor, searchIssueTypes } from "@/lib/iris/issue-types";

/** One searchable list of plain-language issue types. Old sub-category names work as search words. */
export function IssueTypePicker({
  category,
  subcategory,
  onChange,
  id,
}: {
  category: string | null;
  subcategory: string | null;
  onChange: (category: string, subcategory: string) => void;
  id?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const current = issueTypeFor(category, subcategory);
  const matches = new Set(searchIssueTypes(query).map((t) => t.id));

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(""); }}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          className={cn(
            "flex h-10 w-full items-center gap-2 rounded-lg border border-input bg-background px-3 text-left text-[13px] shadow-xs transition-colors hover:border-foreground/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
            !category && "text-muted-foreground",
          )}
        >
          <span className="min-w-0 flex-1 truncate">
            {current ? (
              <>
                <span className="font-medium">{current.label}</span>
                <span className="text-muted-foreground"> · {current.group}</span>
              </>
            ) : (
              subcategory ?? category ?? "Pick what it's about"
            )}
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0">
        <Command shouldFilter={false}>
          <CommandInput className="focus-visible:shadow-none!" placeholder="Search: AC, refund, late trainer…" value={query} onValueChange={setQuery} />
          <CommandList className="max-h-[320px]">
            <CommandEmpty>Nothing matches. Try another word.</CommandEmpty>
            {ISSUE_GROUPS.map((g) => {
              const types = g.types.filter((t) => matches.has(t.id));
              if (!types.length) return null;
              return (
                <CommandGroup key={g.group} heading={g.group}>
                  {types.map((t) => (
                    <CommandItem
                      key={t.id}
                      value={t.id}
                      onSelect={() => {
                        // Re-picking the type it already has keeps the exact sub-category.
                        if (t.id !== current?.id) onChange(t.category, t.subcategory);
                        setOpen(false);
                        setQuery("");
                      }}
                      className="text-[12.5px]"
                    >
                      <Check className={cn("h-3.5 w-3.5", current?.id === t.id ? "opacity-100" : "opacity-0")} />
                      {t.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
