"use client";

import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import { codeFromHref, linkifyCodes } from "@/lib/iris/knowledge-base/reader";
import { PRIORITY_CONFIG, type Priority } from "@/lib/iris/types";
import { cn } from "@/lib/utils";
import {
  BookOpen,
  Building2,
  Calendar,
  ClipboardList,
  CreditCard,
  Megaphone,
  MessageSquare,
  Monitor,
  PackageSearch,
  Shield,
  UserCheck,
  Users,
  Wifi,
  Wrench,
} from "lucide-react";

export type IconType = React.ComponentType<{ className?: string }>;

const CATEGORY_ICONS: Record<string, IconType> = {
  "Brand Feedback": Megaphone,
  "Class Experience": Users,
  "Customer Service and Communication": MessageSquare,
  "Internal Operations & Admin": ClipboardList,
  "Operating Systems": Monitor,
  "Pricing and Memberships": CreditCard,
  "Repair and Maintenance": Wrench,
  "Safety and Security": Shield,
  Scheduling: Calendar,
  "Studio Amenities and Facilities": Building2,
  "Tech Issues": Wifi,
  "Theft and Lost Items": PackageSearch,
  "Trainer Feedback": UserCheck,
};

export const categoryIcon = (category: string): IconType => CATEGORY_ICONS[category] ?? BookOpen;

/** Renders an icon chosen at runtime (keeps the component identity static for React). */
export function IconOf({ icon: Icon, className }: { icon: IconType; className?: string }) {
  return <Icon className={className} />;
}

const MD_CLASS =
  "text-[13px] leading-relaxed space-y-2 [&_h1]:text-[16px] [&_h1]:font-semibold [&_h2]:text-[14px] [&_h2]:font-semibold [&_h3]:text-[13px] [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1 [&_a]:text-primary [&_a]:underline [&_code]:bg-muted [&_code]:px-1 [&_code]:rounded [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground";

/* ------------------------------------------------------------------ */
/* Cross-references: TPL-… opens the preset ticket form, KB-… an article */
/* ------------------------------------------------------------------ */

export interface CodeLinks {
  isKnown: (code: string) => boolean;
  describe: (code: string) => string | undefined;
  open: (code: string) => void;
}

export const CodeLinkContext = React.createContext<CodeLinks>({
  isKnown: () => false,
  describe: () => undefined,
  open: () => {},
});

export function CodeChip({ code, children }: { code: string; children?: React.ReactNode }) {
  const links = React.useContext(CodeLinkContext);
  const isTemplate = code.startsWith("TPL-");
  const label = links.describe(code);
  return (
    <button
      type="button"
      onClick={(e) => {
        // Inside a checklist <label>: don't toggle the step.
        e.preventDefault();
        e.stopPropagation();
        links.open(code);
      }}
      title={isTemplate ? `Raise a ticket with ${code}${label ? ` - ${label}` : ""}` : `Open ${code}${label ? ` - ${label}` : ""}`}
      className={cn(
        "inline-flex items-center px-1 rounded font-mono text-[0.92em] font-medium no-underline align-baseline transition-colors",
        isTemplate
          ? "bg-primary/10 text-primary hover:bg-primary/20"
          : "bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300",
      )}
    >
      {children ?? code}
    </button>
  );
}

function MdLink({ href, children }: React.ComponentProps<"a"> & { node?: unknown }) {
  const code = codeFromHref(href);
  if (code) return <CodeChip code={code}>{children}</CodeChip>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function InlineParagraph({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

const BLOCK_COMPONENTS: Components = { a: MdLink };

const INLINE_COMPONENTS: Components = { a: MdLink, p: InlineParagraph };

/** Markdown with code links. `inline` renders a single paragraph without the <p>. */
export function Md({ text, inline = false }: { text: string; inline?: boolean }) {
  const links = React.useContext(CodeLinkContext);
  const source = React.useMemo(() => linkifyCodes(text, links.isKnown), [text, links]);
  if (inline) return <ReactMarkdown components={INLINE_COMPONENTS}>{source}</ReactMarkdown>;
  return (
    <div className={MD_CLASS}>
      <ReactMarkdown components={BLOCK_COMPONENTS}>{source}</ReactMarkdown>
    </div>
  );
}

export function PriorityPill({ priority, title }: { priority: Priority; title?: string }) {
  const pc = PRIORITY_CONFIG[priority];
  return (
    <span className={cn("text-[9px] font-semibold px-1 py-px rounded tabular-nums", pc.bg, pc.text)} title={title ?? pc.label}>
      {priority}
    </span>
  );
}
