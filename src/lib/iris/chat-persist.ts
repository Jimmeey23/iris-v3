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

// ── Recent chats: earlier conversations in this tab, same privacy rules as above ──

const RECENT = "iris.chats.v1";
const MAX_CHATS = 8;
export type RecentChat = { id: string; title: string; at: string; messages: AIMessage[]; transcript: unknown[] };

export function recentChats(): RecentChat[] {
  try {
    const s = JSON.parse(sessionStorage.getItem(RECENT) ?? "null") as { user: string; chats: RecentChat[] } | null;
    return s && s.user === useAppStore.getState().currentUser.userId && Array.isArray(s.chats) ? s.chats : [];
  } catch {
    return [];
  }
}

function storeChats(chats: RecentChat[]) {
  // Too big for the browser's storage: drop the oldest until it fits.
  for (let n = Math.min(chats.length, MAX_CHATS); n >= 0; n--) {
    try {
      sessionStorage.setItem(RECENT, JSON.stringify({ user: useAppStore.getState().currentUser.userId, chats: chats.slice(0, n) }));
      return;
    } catch {
      /* try with one fewer */
    }
  }
}

/** Keep the current chat under Recent. Nothing to keep until the person has said something. */
export function archiveChat() {
  const { aiMessages, aiTranscript, currentUser } = useAppStore.getState();
  const said = aiMessages.find((m) => m.role === "user");
  if (!said || !currentUser.userId) return;
  const id = aiMessages[0].id;
  const chat: RecentChat = { id, title: said.content.replace(/\s+/g, " ").slice(0, 70), at: aiMessages[aiMessages.length - 1].timestamp, messages: aiMessages.slice(-MAX), transcript: aiTranscript.slice(-MAX) };
  storeChats([chat, ...recentChats().filter((c) => c.id !== id && c.messages[0]?.id !== chat.messages[0].id)]);
}

/** Bring one back as the current chat; the one on screen takes its place in the list. */
export function openRecentChat(id: string): boolean {
  const chat = recentChats().find((c) => c.id === id);
  if (!chat) return false;
  archiveChat();
  storeChats(recentChats().filter((c) => c.id !== id));
  useAppStore.getState().restoreChat(chat.messages, chat.transcript as never[]);
  return true;
}

export function clearRecentChats() {
  try {
    sessionStorage.removeItem(RECENT);
  } catch {
    /* nothing to clear */
  }
}

export function clearSavedChat() {
  clearRecentChats();
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
