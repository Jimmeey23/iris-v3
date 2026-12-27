"use client";

import { create } from "zustand";
import { api } from "./live-data";
import { ALL_TICKETS, type Ticket } from "./sample-tickets";
import { feedbackState, isInfoOnly, ownedBy } from "./ticket-rules";

type Receipt = { ticketId: string; readAt: string; doneAt: string | null; mine: boolean };

/** Feedback older than this no longer counts as "to read"; it stays in the full list. */
const FRESH_DAYS = 30;

export const useFeedback = create<{
  loaded: boolean;
  /** False until the database has the receipts table: marking is off, reading still works. */
  ready: boolean;
  receipts: Record<string, Receipt[]>;
  load: () => Promise<void>;
  mark: (ticketId: string, state: "read" | "done" | "reopen") => Promise<void>;
}>((set, get) => ({
  loaded: false,
  ready: false,
  receipts: {},
  load: async () => {
    const r = await api<{ ready: boolean; receipts: Receipt[] }>("/api/feedback-receipts");
    const receipts: Record<string, Receipt[]> = {};
    for (const x of r.receipts) (receipts[x.ticketId] ??= []).push(x);
    set({ loaded: true, ready: r.ready, receipts });
  },
  mark: async (ticketId, state) => {
    await api(`/api/feedback-receipts/${encodeURIComponent(ticketId)}`, { method: "POST", json: { state } });
    const now = new Date().toISOString();
    const list = get().receipts[ticketId] ?? [];
    const mine = list.find((r) => r.mine) ?? { ticketId, readAt: now, doneAt: null, mine: true };
    let next = [...list.filter((r) => !r.mine), { ...mine, doneAt: state === "done" ? now : mine.doneAt }];
    if (state === "reopen") next = next.map((r) => ({ ...r, doneAt: null }));
    set({ receipts: { ...get().receipts, [ticketId]: next } });
  },
}));

export const allFeedback = () => ALL_TICKETS.filter((t) => isInfoOnly(t));

/** Shared with me recently and not opened by me yet. */
export function isToRead(t: Ticket, me: string, receipts: Record<string, Receipt[]>, now = Date.now()) {
  const r = receipts[t.id] ?? [];
  return ownedBy(t, me) && !r.some((x) => x.mine) && feedbackState(r) !== "done" && now - new Date(t.createdAt).getTime() < FRESH_DAYS * 86_400_000;
}
