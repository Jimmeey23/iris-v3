"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { ConfirmActionDialog, useMomenceSection, type PendingAction } from "@/components/iris/momence-member-panel";
import { RefreshCw, UserCheck, Ban, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fmtDateTime, MetricBox } from "@/components/iris/views/momence/shared";

export function SessionRosterCard({
  sessionId,
  canWrite,
  onSelectMember,
}: {
  sessionId: string | null;
  canWrite: boolean;
  onSelectMember: (id: string, name?: string | null) => void;
}) {
  const s = useMomenceSection<any>(sessionId ? `/api/momence/sessions/${encodeURIComponent(sessionId)}/roster` : null);
  const [pending, setPending] = React.useState<PendingAction | null>(null);

  if (!sessionId) {
    return (
      <div className="iris-card p-6 text-center text-[12px] text-muted-foreground h-fit">
        Select a session to inspect its live attendee roster.
      </div>
    );
  }

  return (
    <div className="iris-card p-4 space-y-3 h-fit">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Live Class Roster</div>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={s.reload}>
          <RefreshCw className={cn("w-3 h-3 mr-1", s.loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {s.loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading roster…
        </div>
      ) : s.error ? (
        <div className="py-6 text-center text-[12px] text-rose-500">{s.error}</div>
      ) : s.data ? (
        <>
          <div>
            <div className="text-[14px] font-semibold">{s.data.session.name}</div>
            <div className="text-[11px] text-muted-foreground">
              {fmtDateTime(s.data.session.startsAt)}
              {s.data.session.teacher ? ` · ${s.data.session.teacher}` : ""}
            </div>
            <div className="grid grid-cols-3 gap-2 mt-2.5">
              <MetricBox
                label="Booked"
                value={`${s.data.counts.booked}${s.data.session.capacity ? `/${s.data.session.capacity}` : ""}`}
              />
              <MetricBox label="Checked In" value={s.data.counts.checkedIn} />
              <MetricBox label="Waitlist" value={s.data.waitlist ?? 0} />
            </div>
          </div>

          <div className="divide-y divide-border/60 max-h-[420px] overflow-y-auto iris-scrollbar border-t border-border pt-1">
            {(s.data.roster ?? []).map((r: any) => (
              <div key={r.bookingId} className="py-2 flex items-center justify-between gap-2 text-[12px]">
                <div className="min-w-0">
                  {r.memberId ? (
                    <button
                      type="button"
                      onClick={() => onSelectMember(r.memberId, r.name)}
                      className="font-medium hover:text-primary truncate block text-left"
                    >
                      {r.name || r.memberId}
                    </button>
                  ) : (
                    <span className="font-medium">{r.name || r.bookingId}</span>
                  )}
                  <div className="text-[10px] text-muted-foreground font-mono">{r.bookingId}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {r.checkedIn ? (
                    <Badge variant="outline" className="text-[9px] bg-emerald-500/10 text-emerald-600 border-emerald-500/20">
                      Checked in
                    </Badge>
                  ) : (
                    canWrite && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() =>
                          setPending({
                            title: "Check in attendee",
                            detail: `Mark ${r.name || "this member"} as checked in for ${s.data.session.name}.`,
                            payload: { action: "check_in", bookingId: r.bookingId },
                            onDone: s.reload,
                          })
                        }
                      >
                        <UserCheck className="w-3 h-3 mr-1" />
                        Check in
                      </Button>
                    )
                  )}
                  {canWrite && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px] text-rose-500"
                      onClick={() =>
                        setPending({
                          title: "Cancel booking",
                          detail: `Cancel ${r.name || "this member"}'s booking in Momence and refund class credit if applicable.`,
                          danger: true,
                          payload: { action: "cancel_booking", bookingId: r.bookingId, refund: true },
                          onDone: s.reload,
                        })
                      }
                    >
                      <Ban className="w-3 h-3" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {(!s.data.roster || s.data.roster.length === 0) && (
              <div className="py-6 text-center text-[11.5px] text-muted-foreground">No active bookings on this class.</div>
            )}
          </div>
        </>
      ) : null}
      <ConfirmActionDialog pending={pending} onClose={() => setPending(null)} />
    </div>
  );
}
