"use client";

import { absUrl } from "@/lib/iris/utils";
import { readJson } from "@/lib/iris/live-data";
import * as React from "react";
import { cn } from "@/lib/utils";
import { ALL_TICKETS } from "@/lib/iris/sample-tickets";
import { useAppStore } from "@/lib/iris/store";
import { MomenceMemberTabs, useCanWrite } from "@/components/iris/momence-member-panel";
import {
  Plug,
  CheckCircle2,
  RefreshCw,
  Search,
  Users,
  Calendar,
  CreditCard,
  Webhook,
  Tag,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Plus,
  Loader2,
  Sparkles,
  Settings,
  GraduationCap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { type RegionFilter, type MomenceStatusResponse, fmtDateTime, REGION_NAME, MetricBox } from "@/components/iris/views/momence/shared";
import { SessionRosterCard } from "@/components/iris/views/momence/sessions";
import { LiveCatalogueSection, LiveTrainersSection, LiveLeadsSection } from "@/components/iris/views/momence/catalogue";
import { LiveWebhooksAndHealthSection } from "@/components/iris/views/momence/health";

interface LiveMemberSummary {
  id: string;
  region: "mum" | "blr";
  name: string;
  email: string | null;
  phone: string | null;
  totalVisits: number;
  firstSeen: string | null;
  lastSeen: string | null;
  tags: string[];
}

interface LiveSessionSummary {
  id: string;
  region: "mum" | "blr";
  name: string;
  startsAt: string;
  durationMins: number | null;
  teacher: string | null;
  location: string | null;
  capacity: number | null;
  booked: number;
  cancelled: boolean;
}

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-";

export function MomenceView() {
  const { setCurrentView, selectTicket, dataVersion } = useAppStore();
  const canWrite = useCanWrite();

  const [region, setRegion] = React.useState<RegionFilter>("all");
  const [activeTab, setActiveTab] = React.useState("members");

  // Status & connection health
  const [status, setStatus] = React.useState<MomenceStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = React.useState(true);

  const loadStatus = React.useCallback(async () => {
    setStatusLoading(true);
    try {
      const r = await fetch(absUrl("/api/momence/status"), { cache: "no-store" });
      if (r.ok) setStatus(await readJson(r));
    } catch {
      /* offline safe */
    } finally {
      setStatusLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => loadStatus());
  }, [loadStatus]);

  // Member Directory state
  const [memberQuery, setMemberQuery] = React.useState("");
  const [debouncedMemberQuery, setDebouncedMemberQuery] = React.useState("");
  const [memberPage, setMemberPage] = React.useState(0);
  const [members, setMembers] = React.useState<LiveMemberSummary[]>([]);
  const [memberTotal, setMemberTotal] = React.useState(0);
  const [membersLoading, setMembersLoading] = React.useState(false);
  const [membersError, setMembersError] = React.useState<string | null>(null);
  const [selectedMember, setSelectedMember] = React.useState<LiveMemberSummary | null>(null);

  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedMemberQuery(memberQuery);
      setMemberPage(0);
    }, 280);
    return () => clearTimeout(t);
  }, [memberQuery]);

  const configuredRegionCount = status?.configuredRegions.length;
  // Latest-request-wins: a slow earlier response must not overwrite a newer page/region/query.
  const membersReq = React.useRef(0);
  const sessionsReq = React.useRef(0);

  const loadMembers = React.useCallback(async () => {
    const reqId = ++membersReq.current;
    if (configuredRegionCount === 0) {
      setMembers([]);
      setMemberTotal(0);
      setSelectedMember(null);
      setMembersLoading(false);
      return;
    }
    setMembersLoading(true);
    setMembersError(null);
    try {
      const qs = new URLSearchParams({
        list: "1",
        region,
        page: String(memberPage),
        pageSize: "25",
        ...(debouncedMemberQuery.trim() ? { q: debouncedMemberQuery.trim() } : {}),
      });
      const r = await fetch(absUrl(`/api/momence/members?${qs.toString()}`), { cache: "no-store" });
      const j = await readJson(r);
      if (reqId !== membersReq.current) return;
      if (!r.ok) throw new Error(j.error || `Failed to load members (${r.status})`);
      const rows = (j.members ?? []) as LiveMemberSummary[];
      setMembers(rows);
      setMemberTotal(Number(j.totalCount ?? rows.length));
      // Keep the selection only if it is on this page/region; otherwise fall to the first row.
      setSelectedMember((cur) => (cur && rows.find((m) => m.id === cur.id)) || rows[0] || null);
    } catch (e) {
      if (reqId !== membersReq.current) return;
      setMembersError(e instanceof Error ? e.message : "Could not reach Momence API");
    } finally {
      if (reqId === membersReq.current) setMembersLoading(false);
    }
  }, [region, memberPage, debouncedMemberQuery, configuredRegionCount]);

  React.useEffect(() => {
    if (!statusLoading) void Promise.resolve().then(() => loadMembers());
  }, [loadMembers, statusLoading]);

  // Sessions state
  const [sessionWindow, setSessionWindow] = React.useState<"today" | "next3d" | "next7d" | "past7d">("next3d");
  const [sessionQuery, setSessionQuery] = React.useState("");
  const [debouncedSessionQuery, setDebouncedSessionQuery] = React.useState("");
  const [sessions, setSessions] = React.useState<LiveSessionSummary[]>([]);
  const [sessionsLoading, setSessionsLoading] = React.useState(false);
  const [sessionsError, setSessionsError] = React.useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedSessionQuery(sessionQuery), 280);
    return () => clearTimeout(t);
  }, [sessionQuery]);

  const loadSessions = React.useCallback(async () => {
    const reqId = ++sessionsReq.current;
    if (configuredRegionCount === 0) {
      setSessions([]);
      setSessionsLoading(false);
      return;
    }
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const now = new Date();
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);
      let from = startOfToday;
      let to = new Date(startOfToday.getTime() + 3 * 24 * 3_600_000);
      if (sessionWindow === "today") {
        to = new Date(startOfToday.getTime() + 24 * 3_600_000);
      } else if (sessionWindow === "next7d") {
        to = new Date(startOfToday.getTime() + 7 * 24 * 3_600_000);
      } else if (sessionWindow === "past7d") {
        from = new Date(startOfToday.getTime() - 7 * 24 * 3_600_000);
        to = new Date(now.getTime() + 6 * 3_600_000);
      }

      const qs = new URLSearchParams({
        region,
        from: from.toISOString(),
        to: to.toISOString(),
        limit: "80",
        ...(debouncedSessionQuery.trim() ? { q: debouncedSessionQuery.trim() } : {}),
      });
      const r = await fetch(absUrl(`/api/momence/sessions?${qs.toString()}`), { cache: "no-store" });
      const j = await readJson(r);
      if (reqId !== sessionsReq.current) return;
      if (!r.ok) throw new Error(j.error || "Failed to load sessions");
      const list = (j.sessions ?? []) as LiveSessionSummary[];
      setSessions(list);
      setSelectedSessionId((cur) => (cur && list.some((x) => x.id === cur) ? cur : (list[0]?.id ?? null)));
    } catch (e) {
      if (reqId !== sessionsReq.current) return;
      setSessionsError(e instanceof Error ? e.message : "Failed to load sessions");
    } finally {
      if (reqId === sessionsReq.current) setSessionsLoading(false);
    }
  }, [region, sessionWindow, debouncedSessionQuery, configuredRegionCount]);

  React.useEffect(() => {
    if (!statusLoading && activeTab === "sessions") {
      void Promise.resolve().then(() => loadSessions());
    }
  }, [loadSessions, statusLoading, activeTab]);

  const handleRefreshAll = () => {
    void loadStatus();
    if (activeTab === "members") void loadMembers();
    if (activeTab === "sessions") void loadSessions();
  };

  const configuredCount = status?.configuredRegions.length ?? 0;

  // Linked tickets for currently selected member
  const memberLinkedTickets = React.useMemo(() => {
    void dataVersion;
    if (!selectedMember) return [];
    const rawNumeric = selectedMember.id.replace(/^\w+:/, "");
    const lowerName = selectedMember.name.toLowerCase();
    return ALL_TICKETS.filter(
      (t) =>
        t.clientMomenceId === selectedMember.id ||
        t.clientMomenceId === rawNumeric ||
        (t.affectedClient && t.affectedClient.toLowerCase() === lowerName),
    );
  }, [selectedMember, dataVersion]);

  const startTicketForMember = (m: LiveMemberSummary) => {
    useAppStore.getState().startReport({ text: "", member: { id: m.id, name: m.name } });
  };

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-4">
      {/* Header */}
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground mb-1">
            <Plug className="w-3 h-3 text-emerald-500" />
            Momence Host API v2 · Live Workspace Integration
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Momence Live Operations</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Real-time member 360 profiles, class rosters, memberships, instructors, leads, and webhooks fetched directly from Momence.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Region Filter Pills */}
          <div className="inline-flex items-center bg-muted/60 rounded-lg p-0.5 text-[11px]">
            {(
              [
                { id: "all", label: "All Regions" },
                { id: "mum", label: "Mumbai" },
                { id: "blr", label: "Bengaluru" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setRegion(opt.id);
                  setMemberPage(0);
                }}
                className={cn(
                  "px-2.5 py-1 rounded-md font-medium transition-colors",
                  region === opt.id
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            className="h-8 text-[12px]"
            onClick={handleRefreshAll}
            disabled={statusLoading || membersLoading || sessionsLoading}
          >
            <RefreshCw
              className={cn(
                "w-3.5 h-3.5 mr-1.5",
                (statusLoading || membersLoading || sessionsLoading) && "animate-spin",
              )}
            />
            Sync Live
          </Button>
          <Button variant="outline" size="sm" className="h-8 text-[12px]" onClick={() => setCurrentView("settings")}>
            <Settings className="w-3.5 h-3.5 mr-1.5" />
            Settings
          </Button>
        </div>
      </div>

      {/* Live Connection Status Banner */}
      <div
        className={cn(
          "iris-card p-3.5 border-l-4 flex items-center justify-between flex-wrap gap-3",
          status?.active ? "border-l-emerald-500" : "border-l-amber-500",
        )}
      >
        <div className="flex items-center gap-3">
          <div
            className={cn(
              "w-9 h-9 rounded-lg flex items-center justify-center shrink-0",
              status?.active
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : "bg-amber-500/10 text-amber-600 dark:text-amber-400",
            )}
          >
            {status?.active ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[13px] font-semibold">
                {statusLoading && !status
                  ? "Checking Momence Host API…"
                  : status?.active
                    ? "Connected to Momence Host API v2"
                    : configuredCount === 0
                      ? "Momence API Credentials Not Configured"
                      : "Momence Integration Paused in Settings"}
              </span>
              {status?.regions.map((r) => (
                <Badge
                  key={r.code}
                  variant="outline"
                  className={cn(
                    "text-[10px] h-5",
                    r.configured
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                      : "text-muted-foreground",
                  )}
                >
                  {r.label}: {r.configured ? "Connected" : "No credentials"}
                </Badge>
              ))}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {configuredCount > 0 ? (
                <>
                  OAuth 2.0 token auto-refresh active · Webhooks (24h):{" "}
                  <strong>{status?.webhook.received24h ?? 0}</strong> received
                  {status?.lastSyncedAt && <> · Last verified {fmtDateTime(status.lastSyncedAt)}</>}
                </>
              ) : (
                <>
                  Set <code className="font-mono">MOMENCE_CLIENT_ID</code>,{" "}
                  <code className="font-mono">MOMENCE_CLIENT_SECRET</code>,{" "}
                  <code className="font-mono">MOMENCE_USERNAME</code>, and{" "}
                  <code className="font-mono">MOMENCE_PASSWORD</code> (plus <code className="font-mono">*_BLR</code> for
                  Bengaluru) on the server to fetch live studio data.
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Live Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-muted/40 h-9 flex-wrap">
          <TabsTrigger value="members" className="text-[12px] data-[state=active]:bg-background">
            <Users className="w-3 h-3 mr-1.5" />
            Member Directory {memberTotal > 0 ? `(${memberTotal.toLocaleString()})` : ""}
          </TabsTrigger>
          <TabsTrigger value="sessions" className="text-[12px] data-[state=active]:bg-background">
            <Calendar className="w-3 h-3 mr-1.5" />
            Sessions &amp; Rosters
          </TabsTrigger>
          <TabsTrigger value="catalogue" className="text-[12px] data-[state=active]:bg-background">
            <CreditCard className="w-3 h-3 mr-1.5" />
            Membership Catalogue
          </TabsTrigger>
          <TabsTrigger value="trainers" className="text-[12px] data-[state=active]:bg-background">
            <GraduationCap className="w-3 h-3 mr-1.5" />
            Instructors
          </TabsTrigger>
          <TabsTrigger value="leads" className="text-[12px] data-[state=active]:bg-background">
            <Sparkles className="w-3 h-3 mr-1.5" />
            Leads
          </TabsTrigger>
          <TabsTrigger value="webhooks" className="text-[12px] data-[state=active]:bg-background">
            <Webhook className="w-3 h-3 mr-1.5" />
            Webhooks &amp; Health
          </TabsTrigger>
        </TabsList>

        {/* 1. Live Member Directory & Member 360 */}
        <TabsContent value="members" className="mt-3">
          <div className="grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-4">
            {/* Left: Paginated Live Search & Directory */}
            <div className="iris-card overflow-hidden flex flex-col h-fit">
              <div className="p-3 border-b border-border space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    value={memberQuery}
                    onChange={(e) => setMemberQuery(e.target.value)}
                    placeholder="Search name, email, phone, or Momence ID…"
                    className="h-8 pl-8 text-[12px]"
                  />
                </div>
                <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                  <span>
                    {membersLoading
                      ? "Fetching from Momence…"
                      : memberTotal > 0
                        ? `${memberTotal.toLocaleString()} live members`
                        : "Live Momence search"}
                  </span>
                  {memberTotal > 25 && (
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        disabled={memberPage === 0 || membersLoading}
                        onClick={() => setMemberPage((p) => Math.max(0, p - 1))}
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </Button>
                      <span className="tabular-nums">Page {memberPage + 1}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        disabled={(memberPage + 1) * 25 >= memberTotal || membersLoading}
                        onClick={() => setMemberPage((p) => p + 1)}
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              {membersLoading && members.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading live members from Momence…
                </div>
              ) : membersError ? (
                <div className="p-6 text-center space-y-2">
                  <AlertTriangle className="w-5 h-5 text-rose-500 mx-auto" />
                  <div className="text-[12px] text-rose-500 font-medium">{membersError}</div>
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void loadMembers()}>
                    Retry
                  </Button>
                </div>
              ) : configuredCount === 0 ? (
                <div className="p-6 text-center text-[12px] text-muted-foreground leading-relaxed">
                  Momence credentials are not set in this environment yet. Once{" "}
                  <code className="font-mono">MOMENCE_CLIENT_ID</code> &amp;{" "}
                  <code className="font-mono">MOMENCE_CLIENT_SECRET</code> are configured, live customer records appear
                  here automatically.
                </div>
              ) : members.length === 0 ? (
                <div className="py-12 text-center text-[12px] text-muted-foreground">
                  No Momence members matched &ldquo;{memberQuery}&rdquo;.
                </div>
              ) : (
                <div className="divide-y divide-border/60 max-h-[620px] overflow-y-auto iris-scrollbar">
                  {members.map((m) => {
                    const active = selectedMember?.id === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMember(m)}
                        className={cn(
                          "w-full text-left p-3 hover:bg-muted/30 transition-colors",
                          active && "bg-primary/5 border-l-2 border-l-primary",
                        )}
                      >
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-[12.5px] font-semibold truncate">{m.name}</span>
                          <Badge variant="outline" className="text-[9px] h-4 px-1.5 ml-auto shrink-0">
                            {REGION_NAME[m.region]}
                          </Badge>
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {m.email || m.phone || m.id}
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground">
                          <span className="font-mono">{m.id}</span>
                          <span>·</span>
                          <span>{m.totalVisits} visits</span>
                          {m.lastSeen && (
                            <>
                              <span>·</span>
                              <span>Last seen {fmtDate(m.lastSeen)}</span>
                            </>
                          )}
                        </div>
                        {m.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {m.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="text-[9px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 font-medium"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Live Member 360 Workspace */}
            <div className="iris-card p-5">
              {!selectedMember ? (
                <div className="py-16 text-center text-muted-foreground text-[12.5px]">
                  {configuredCount === 0
                    ? "Connect Momence credentials to inspect live Member 360 profiles, memberships, bookings, payments, and tags."
                    : "Select any member on the left to inspect their live Momence 360 profile."}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap pb-3 border-b border-border">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg font-semibold">{selectedMember.name}</h2>
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {selectedMember.id}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px]">
                          {REGION_NAME[selectedMember.region]}
                        </Badge>
                      </div>
                      <div className="text-[12px] text-muted-foreground mt-0.5">
                        {[selectedMember.email, selectedMember.phone].filter(Boolean).join(" · ") || "No email/phone on file"}
                      </div>
                    </div>
                    <Button size="sm" className="h-8 text-[12px]" onClick={() => startTicketForMember(selectedMember)}>
                      <Plus className="w-3.5 h-3.5 mr-1.5" />
                      Create Ticket for Member
                    </Button>
                  </div>

                  {/* Live MomenceMemberTabs (Overview, Memberships, Bookings, Payments, Notes, Tags) */}
                  <MomenceMemberTabs
                    key={selectedMember.id}
                    memberId={selectedMember.id}
                    overview={
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <MetricBox label="Total Visits" value={selectedMember.totalVisits} />
                          <MetricBox label="First Seen" value={fmtDate(selectedMember.firstSeen)} />
                          <MetricBox label="Last Seen" value={fmtDate(selectedMember.lastSeen)} />
                          <MetricBox label="IRIS Tickets" value={memberLinkedTickets.length} />
                        </div>

                        {selectedMember.tags.length > 0 && (
                          <div>
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                              Customer Tags
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedMember.tags.map((t) => (
                                <Badge key={t} variant="outline" className="text-[10.5px]">
                                  <Tag className="w-2.5 h-2.5 mr-1" />
                                  {t}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}

                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                            Linked IRIS Tickets ({memberLinkedTickets.length})
                          </div>
                          {memberLinkedTickets.length === 0 ? (
                            <div className="text-[11.5px] text-muted-foreground p-3 rounded-lg bg-muted/30">
                              No IRIS tickets linked to this member yet.
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              {memberLinkedTickets.slice(0, 8).map((tk) => (
                                <button
                                  key={tk.id}
                                  type="button"
                                  onClick={() => selectTicket(tk.id)}
                                  className="w-full text-left p-2.5 rounded-lg border border-border hover:border-primary/40 flex items-center justify-between gap-2 text-[12px]"
                                >
                                  <div className="min-w-0">
                                    <span className="font-mono text-[11px] text-primary mr-2">{tk.ticketId}</span>
                                    <span className="font-medium truncate">{tk.title}</span>
                                  </div>
                                  <Badge variant="outline" className="text-[10px] shrink-0">
                                    {tk.status.replace("_", " ")}
                                  </Badge>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    }
                  />
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* 2. Live Class Schedule & Roster */}
        <TabsContent value="sessions" className="mt-3 space-y-3">
          <div className="iris-card p-3 flex items-center justify-between flex-wrap gap-2">
            <div className="inline-flex items-center bg-muted/60 rounded-lg p-0.5 text-[11px]">
              {(
                [
                  { id: "today", label: "Today" },
                  { id: "next3d", label: "Next 3 Days" },
                  { id: "next7d", label: "Next 7 Days" },
                  { id: "past7d", label: "Past 7 Days" },
                ] as const
              ).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSessionWindow(w.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-md font-medium transition-colors",
                    sessionWindow === w.id
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {w.label}
                </button>
              ))}
            </div>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={sessionQuery}
                onChange={(e) => setSessionQuery(e.target.value)}
                placeholder="Filter class, instructor, studio…"
                className="h-8 pl-8 text-[12px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-4">
            <div className="iris-card overflow-hidden">
              {sessionsLoading ? (
                <div className="py-12 flex items-center justify-center gap-2 text-[12px] text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Fetching live class schedule from Momence…
                </div>
              ) : sessionsError ? (
                <div className="p-6 text-center text-rose-500 text-[12px]">{sessionsError}</div>
              ) : sessions.length === 0 ? (
                <div className="py-12 text-center text-[12px] text-muted-foreground">
                  {configuredCount === 0
                    ? "Configure Momence API credentials to view live class schedules."
                    : "No sessions found in this window."}
                </div>
              ) : (
                <div className="divide-y divide-border/60 max-h-[620px] overflow-y-auto iris-scrollbar">
                  {sessions.map((s) => {
                    const active = selectedSessionId === s.id;
                    const pct = s.capacity ? Math.min(100, Math.round((s.booked / s.capacity) * 100)) : 0;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedSessionId(s.id)}
                        className={cn(
                          "w-full text-left p-3.5 hover:bg-muted/25 transition-colors flex items-center gap-3",
                          active && "bg-primary/5 border-l-2 border-l-primary",
                        )}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13px] font-semibold truncate">{s.name}</span>
                            {s.cancelled && (
                              <Badge variant="outline" className="text-[9px] text-rose-500 border-rose-500/30">
                                Cancelled
                              </Badge>
                            )}
                            <Badge variant="outline" className="text-[9px]">
                              {REGION_NAME[s.region]}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            {fmtDateTime(s.startsAt)}
                            {s.durationMins ? ` (${s.durationMins}m)` : ""}
                            {s.teacher ? ` · ${s.teacher}` : ""}
                            {s.location ? ` · ${s.location}` : ""}
                          </div>
                        </div>
                        <div className="text-right shrink-0 w-24">
                          <div className="text-[12px] font-semibold tabular-nums">
                            {s.booked}
                            {s.capacity != null ? ` / ${s.capacity}` : ""}
                          </div>
                          {s.capacity != null && (
                            <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden mt-1">
                              <div
                                className={cn("h-full rounded-full", pct >= 95 ? "bg-amber-500" : "bg-emerald-500")}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <SessionRosterCard
              sessionId={selectedSessionId}
              canWrite={canWrite}
              onSelectMember={(memberId, name) => {
                const regionCode = (memberId.split(":")[0] === "blr" ? "blr" : "mum") as "mum" | "blr";
                setSelectedMember({
                  id: memberId,
                  region: regionCode,
                  name: name || memberId,
                  email: null,
                  phone: null,
                  totalVisits: 0,
                  firstSeen: null,
                  lastSeen: null,
                  tags: [],
                });
                setActiveTab("members");
              }}
            />
          </div>
        </TabsContent>

        {/* 3. Live Membership Catalogue */}
        <TabsContent value="catalogue" className="mt-3">
          <LiveCatalogueSection region={region} configured={configuredCount > 0} />
        </TabsContent>

        {/* 4. Live Trainers */}
        <TabsContent value="trainers" className="mt-3">
          <LiveTrainersSection region={region} configured={configuredCount > 0} />
        </TabsContent>

        {/* 5. Live Leads */}
        <TabsContent value="leads" className="mt-3">
          <LiveLeadsSection region={region === "blr" ? "blr" : "mum"} configured={configuredCount > 0} />
        </TabsContent>

        {/* 6. Real Webhooks & Capability Probe */}
        <TabsContent value="webhooks" className="mt-3">
          <LiveWebhooksAndHealthSection status={status} onRefresh={loadStatus} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
