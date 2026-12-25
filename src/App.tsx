import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import NotFound from "./pages/NotFound";
import ProLayout from "./components/pro/ProLayout";
import { ProAccounts, ProChart, ProDetails, ProHome, ProJournal, ProManual, ProMore, ProNotifications, ProPositions, ProSettings, ProStats, ProStrategy, ProTrading, ProValidation } from "./pages/pro/ProPages";

// Anciennes pages PC (MT5) chargées seulement à l'ouverture : démarrage plus léger de l'appli iPhone / PC.
const Index = lazy(() => import("./pages/Index"));
const FTMO20K = lazy(() => import("./pages/FTMO20K"));
const MonitorLayout = lazy(() => import("./components/monitor/MonitorLayout"));
const WorkspaceV85 = lazy(() => import("./pages/WorkspaceV85"));
const MonitorPositions = lazy(() => import("./pages/MonitorPositions"));
const MonitorJournalPage = lazy(() => import("./pages/MonitorJournalPage"));
const MonitorCalendarPage = lazy(() => import("./pages/MonitorCalendarPage"));
const MonitorStatistics = lazy(() => import("./pages/MonitorStatistics"));
const MonitorHealth = lazy(() => import("./pages/MonitorHealth"));
const ConnectionMT5 = lazy(() => import("./pages/ConnectionMT5"));
const CloudPaperPage = lazy(() => import("./pages/CloudPaperPage"));
const CloudMonitorPage = lazy(() => import("./pages/CloudMonitorPage"));
const Journal = lazy(() => import("./pages/Journal"));
const Settings = lazy(() => import("./pages/Settings"));
const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Suspense fallback={<p role="status" className="p-6 text-sm text-muted-foreground">Chargement de la rubrique…</p>}>
          <Routes>
            {/* Application Monitoring PRO (PC + iPhone) : compte PAPER Cloud GOLD M15. */}
            <Route element={<ProLayout />}>
              <Route path="/" element={<ProHome />} />
              <Route path="/graphique" element={<ProChart />} />
              <Route path="/details" element={<ProDetails />} />
              <Route path="/validation" element={<ProValidation />} />
              <Route path="/trading" element={<ProTrading />} />
              <Route path="/positions" element={<ProPositions />} />
              <Route path="/journal" element={<ProJournal />} />
              <Route path="/statistiques" element={<ProStats />} />
              <Route path="/mes-trades" element={<ProManual />} />
              <Route path="/strategie" element={<ProStrategy />} />
              <Route path="/parametres" element={<ProSettings />} />
              <Route path="/notifications" element={<ProNotifications />} />
              <Route path="/comptes" element={<ProAccounts />} />
              <Route path="/bilan" element={<Navigate to="/" replace />} />
              <Route path="/plus" element={<ProMore />} />
            </Route>
            {/* Ancien suivi du PC (MT5) : retiré du menu, conservé sous /pc. */}
            <Route element={<MonitorLayout />}>
              <Route path="/pc" element={<Index />} />
              <Route path="/pc/positions" element={<MonitorPositions />} />
              <Route path="/journal-paper" element={<MonitorJournalPage />} />
              <Route path="/calendrier-paper" element={<MonitorCalendarPage />} />
              <Route path="/pc/statistiques" element={<MonitorStatistics />} />
              <Route path="/etat" element={<MonitorHealth />} />
            </Route>
            <Route path="/cloud-paper" element={<CloudPaperPage />} />
            <Route path="/cloud-monitor" element={<Navigate to="/" replace />} />
            <Route path="/cloud-monitor-pc" element={<CloudMonitorPage />} />
            <Route element={<FTMO20K />}>
              <Route path="/v85" element={<WorkspaceV85 />} />
              <Route path="/mt5" element={<ConnectionMT5 />} />
              <Route path="/historique" element={<Journal />} />
              <Route path="/settings" element={<Settings />} />
            </Route>
            <Route path="/ftmo-20k" element={<Navigate to="/v85" replace />} />
            <Route path="/scalping" element={<Navigate to="/" replace />} />
            <Route path="/scalping-m1" element={<Navigate to="/" replace />} />
            <Route path="/scalping-m5" element={<Navigate to="/" replace />} />
            <Route path="/strategy-h1" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
