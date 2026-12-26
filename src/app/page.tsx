"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { AppShell } from "@/components/iris/app-shell";
import { IntroAnimation } from "@/components/iris/intro-animation";
import { IrisLoader } from "@/components/iris/iris-loader";
import { SantaFlight } from "@/components/iris/santa-flight";
import { useAppStore } from "@/lib/iris/store";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate } from "@/components/iris/auth-gate";
import { Lock } from "lucide-react";

const loading = () => (
  <div className="flex h-full items-center justify-center" role="status" aria-label="Loading">
    <IrisLoader />
  </div>
);
// Each screen is downloaded when it is first opened, so signing in does not wait for all of them.
const TodayView = dynamic(() => import("@/components/iris/views/today").then((m) => m.TodayView), { loading });
const OverviewView = dynamic(() => import("@/components/iris/views/overview").then((m) => m.OverviewView), { loading });
const ReportView = dynamic(() => import("@/components/iris/views/report").then((m) => m.ReportView), { loading });
const AIAssistantView = dynamic(() => import("@/components/iris/views/ai-assistant").then((m) => m.AIAssistantView), { loading });
const AllTicketsView = dynamic(() => import("@/components/iris/views/all-tickets").then((m) => m.AllTicketsView), { loading });
const AnalyticsView = dynamic(() => import("@/components/iris/views/analytics").then((m) => m.AnalyticsView), { loading });
const TemplatesView = dynamic(() => import("@/components/iris/views/templates").then((m) => m.TemplatesView), { loading });
const ReportsView = dynamic(() => import("@/components/iris/views/reports").then((m) => m.ReportsView), { loading });
const MomenceView = dynamic(() => import("@/components/iris/views/momence").then((m) => m.MomenceView), { loading });
const EmailTemplatesView = dynamic(() => import("@/components/iris/views/email-templates").then((m) => m.EmailTemplatesView), { loading });
const SettingsView = dynamic(() => import("@/components/iris/views/settings").then((m) => m.SettingsView), { loading });
const KnowledgeBaseView = dynamic(() => import("@/components/iris/views/knowledge-base").then((m) => m.KnowledgeBaseView), { loading });
const TrainersView = dynamic(() => import("@/components/iris/views/trainers").then((m) => m.TrainersView), { loading });
const EquipmentView = dynamic(() => import("@/components/iris/views/equipment").then((m) => m.EquipmentView), { loading });
const RadarView = dynamic(() => import("@/components/iris/views/radar").then((m) => m.RadarView), { loading });
const FeedbackView = dynamic(() => import("@/components/iris/views/feedback").then((m) => m.FeedbackView), { loading });

function LockedView({ title, who = "admins" }: { title: string; who?: string }) {
  return (
    <div className="h-full flex items-center justify-center p-6">
      <div className="iris-card p-8 max-w-sm text-center">
        <div className="w-11 h-11 rounded-full bg-muted mx-auto flex items-center justify-center mb-3">
          <Lock className="w-5 h-5 text-muted-foreground" />
        </div>
        <div className="text-[15px] font-semibold">{title} is locked</div>
        <p className="text-[12px] text-muted-foreground mt-1">Only {who} can open this module. Ask an admin if you need access.</p>
      </div>
    </div>
  );
}

export default function Home() {
  const currentView = useAppStore((s) => s.currentView);
  const isAdmin = useAppStore((s) => s.currentUser.tier === "admin");
  const isExecutive = useAppStore((s) => s.currentUser.tier === "executive");

  return (
    <TooltipProvider delayDuration={200}>
      <IntroAnimation />
      <SantaFlight />
      <AuthGate>
      <AppShell>
        {currentView === "today" && <TodayView />}
        {currentView === "overview" && <OverviewView />}
        {currentView === "report" && <ReportView />}
        {currentView === "feedback" && <FeedbackView />}
        {currentView === "ai_assistant" && <AIAssistantView />}
        {currentView === "all_tickets" && <AllTicketsView filterMode="all" />}
        {currentView === "my_tickets" && <AllTicketsView filterMode="my" />}
        {currentView === "department_queue" && <AllTicketsView filterMode="department" />}
        {currentView === "escalations" && <AllTicketsView filterMode="escalations" />}
        {currentView === "trainers" && (isAdmin ? <TrainersView /> : <LockedView title="Trainers" />)}
        {currentView === "equipment" && <EquipmentView />}
        {currentView === "radar" && <RadarView />}
        {currentView === "analytics" && <AnalyticsView />}
        {currentView === "templates" && <TemplatesView />}
        {currentView === "reports" && <ReportsView />}
        {currentView === "knowledge_base" && <KnowledgeBaseView />}
        {currentView === "momence" && <MomenceView />}
        {currentView === "email_templates" && (isExecutive ? <LockedView title="Emails" who="managers and admins" /> : <EmailTemplatesView />)}
        {currentView === "settings" && <SettingsView />}
      </AppShell>
      </AuthGate>
    </TooltipProvider>
  );
}
