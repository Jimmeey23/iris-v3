"use client";
import { useAppStore, type AIMessage } from "./store";

/**
 * Keeps the assistant conversation (open report, unfiled draft) across a page refresh.
 * sessionStorage, so it belongs to one tab and is gone when the tab closes; keyed to the
 * signed-in user and wiped on sign-out, because studio devices are shared.
 */
const KEY = "iris.chat.v1";
const MAX = 40;

export function saveChat() {
  const { aiMessages, aiTranscript, currentUser } = useAppStore.getState();
  if (!currentUser.userId) return;
  try {
    if (aiMessages.length <= 1) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, JSON.stringify({ user: currentUser.userId, messages: aiMessages.slice(-MAX), transcript: aiTranscript.slice(-MAX) }));
  } catch {
    /* storage full or blocked: the chat simply won't survive a refresh */
  }
}

export function restoreSavedChat(): boolean {
  const { aiMessages, currentUser, restoreChat } = useAppStore.getState();
  if (aiMessages.length || !currentUser.userId) return false;
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { user: string; messages: AIMessage[]; transcript: any[] } | null;
    if (!s || s.user !== currentUser.userId || !Array.isArray(s.messages) || !s.messages.length) return false;
    restoreChat(s.messages, Array.isArray(s.transcript) ? s.transcript : []);
    return true;
  } catch {
    return false;
  }
}

export function clearSavedChat() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
