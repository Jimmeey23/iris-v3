/** Notes and system events of a ticket as one list, newest first. Pure. */
import type { Ticket } from "./sample-tickets";

export type TimelineEntry =
  | { kind: "note"; key: string; at: string; id?: string; author: string; label: string | null; prefix: string; text: string; internal: boolean }
  | { kind: "event"; key: string; at: string; type: string; text: string; actor?: string };

// Entries posted from the old log carry a "[follow up] " style marker in front of their text.
const MARKER = /^\[(follow up|observation|sla extension|resolution)\] ([\s\S]*)$/i;

export function buildTimeline(t: Pick<Ticket, "comments" | "activities">): TimelineEntry[] {
  const notes: TimelineEntry[] = t.comments.map((c, i) => {
    const m = MARKER.exec(c.content);
    return {
      kind: "note",
      key: `n${c.id ?? i}`,
      at: String(c.timestamp),
      id: c.id,
      author: c.author,
      label: m ? m[1].toLowerCase().replace("sla extension", "more time").replace(/^./, (x) => x.toUpperCase()) : null,
      prefix: m ? `[${m[1]}] ` : "",
      text: m ? m[2] : c.content,
      internal: c.isInternal,
    };
  });
  // The note itself is already listed, so its "comment added" event would say it twice.
  const events: TimelineEntry[] = t.activities
    .filter((a) => a.type !== "comment")
    .map((a, i) => ({ kind: "event", key: `e${i}`, at: String(a.timestamp), type: a.type, text: a.description, actor: a.actor }));
  return [...notes, ...events].sort((a, b) => +new Date(b.at) - +new Date(a.at));
}
