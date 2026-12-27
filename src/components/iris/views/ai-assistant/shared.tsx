"use client";

import { useAppStore, type AgentTicketDraft } from "@/lib/iris/store";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";
import { uploadAttachments } from "@/lib/iris/attachments";
import { fileReport } from "@/lib/iris/report";
import { toast } from "sonner";

/** Ticket proposed by the agent; nothing is saved until the user clicks Create. */
/** Create a ticket from an agent draft and mark that draft message as done. */
export async function createAgentDraft(messageId: string, draft: AgentTicketDraft) {
  try {
    // One key per draft: retrying after a timeout returns the first ticket instead of filing a second.
    const t = await fileReport(draft, { source: "ai_assistant", key: `draft-${messageId}` });
    const store = useAppStore.getState();
    store.updateAIMessage(messageId, { createdTicket: { id: t.id, ticketId: t.ticketId } });
    const files = store.pendingFiles;
    if (files.length) {
      store.setPendingFiles([]);
      const up = await uploadAttachments(t.id, files);
      if (up.links.length) {
        const live = ALL_TICKETS.find((y) => y.id === t.id);
        if (live) { live.attachments = [...(live.attachments ?? []), ...up.links]; store.bumpData(); }
      }
      up.failed.forEach((m) => toast.error(`Ticket created, but a file wasn't attached. ${m}`, { duration: 10000 }));
    }
    toast.success(`Ticket ${t.ticketId} created`);
    return t;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Couldn't create the ticket");
    return null;
  }
}
