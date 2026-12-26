"use client";

import type { EmailTemplateOverridesMap } from "@/lib/iris/email-renderer";

export type EmailServiceStatus = {
  service: {
    active: boolean;
    configured: boolean;
    transport: "mailtrap_api" | "mailtrap_smtp" | "dry_run" | "unconfigured";
    from: string;
    replyTo: string;
    emailChannelEnabled: boolean;
    inAppChannelEnabled: boolean;
    integrationEnabled: boolean;
    outboxEnabled: boolean;
  };
  stats: {
    sentToday: number;
    sent7d: number;
    failed7d: number;
    queued: number;
    skippedToday: number;
    deliveryRatePct: number;
  };
  outbox: {
    pending: number;
    sending: number;
    failed: number;
  };
  rules: Array<{ event: string; in_app: boolean; email: boolean; whatsapp: boolean }>;
  overrides: EmailTemplateOverridesMap;
  digestSchedule: {
    dailyEnabled?: boolean;
    dailyTimeIst?: string;
    weeklyEnabled?: boolean;
    weeklyDay?: string;
    weeklyTimeIst?: string;
    recipients?: string;
  };
  recentLogs: Array<{
    id: string;
    event: string;
    ticket_id: string | null;
    recipient: string;
    subject: string;
    status: string;
    provider: string | null;
    provider_id: string | null;
    error: string | null;
    created_at: string;
    sent_at: string | null;
    outbox_id?: string | null;
    outbox_attempts?: number | null;
  }>;
};
