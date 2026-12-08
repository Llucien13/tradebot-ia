import { useState, type FormEvent } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { AccountSwitcher } from "./widgets";
import { BarChart3, Bell, BookOpen, CandlestickChart, Clock, Home, Layers, LogOut, Menu, NotebookPen, RefreshCw, Settings, ShieldCheck, Target, Wallet } from "lucide-react";
import { CloudProvider, useCloud } from "@/lib/pro/cloud-context";
import { money } from "@/lib/pro/metrics";
import { RELEASE } from "@/release";
import { Pill } from "./ui";

// Coque « TradeBot IA · Monitoring PRO » : menu à gauche sur PC, onglets en bas sur iPhone.
// Toutes les pages lisent le compte PAPER Cloud GOLD M15. PAPER uniquement, LIVE OFF.

const desktopLinks = [
  { to: "/", label: "Accueil", icon: Home },
  { to: "/trading", label: "Trading", icon: CandlestickChart },
  { to: "/positions", label: "Positions", icon: Layers },
  { to: "/journal", label: "Journal", icon: BookOpen },
  { to: "/statistiques", label: "Statistiques", icon: BarChart3 },
  { to: "/mes-trades", label: "Mes trades", icon: NotebookPen },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/strategie", label: "Stratégie", icon: Target },
  { to: "/parametres", label: "Paramètres", icon: Settings },
];
const mobileLinks = [
  { to: "/", label: "Accueil", icon: Home },
  { to: "/trading", label: "Trading", icon: CandlestickChart },
  { to: "/positions", label: "Positions", icon: Layers },
  { to: "/statistiques", label: "Stats", icon: BarChart3 },
  { to: "/plus", label: "Plus", icon: Menu },
];

function Logo() {
  return <span className="flex items-center gap-3">
    <span className="flex h-10 items-end gap-1" aria-hidden>
      <span className="h-4 w-2.5 rounded-sm bg-violet-500" /><span className="h-7 w-2.5 rounded-sm bg-violet-400" /><span className="h-10 w-2.5 rounded-sm bg-fuchsia-400" />
    </span>
    <span className="leading-tight">
      <span className="flex items-center gap-2 text-lg font-bold text-white">TradeBot IA <span className="rounded-md bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold">{RELEASE}</span></span>
      <span className="text-xs text-violet-200/70">Monitoring PRO</span>
    </span>
  </span>;
}

function Badges() {
  return <div className="flex flex-wrap items-center gap-2">
    <Pill tone="violet"><Wallet size={13} />PAPER · compte virtuel</Pill>
    <Pill tone="red"><span className="h-2 w-2 rounded-full bg-rose-500" />LIVE OFF · aucun ordre réel</Pill>
  </div>;
}

function Login() {
  const { login, busy, error, checkingSession } = useCloud();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const submit = (event: FormEvent) => { event.preventDefault(); void login(email, password).then(() => setPassword("")); };
  return <div className="flex min-h-screen items-center justify-center bg-[#0b0718] px-4 text-white">
    <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.25),transparent_60%)]" />
    <form onSubmit={submit} className="relative w-full max-w-sm space-y-4 rounded-3xl border border-violet-500/20 bg-[#15102a]/95 p-6 shadow-2xl">
      <Logo />
      <Badges />
      <h1 className="pt-2 text-lg font-semibold">Connexion</h1>
      {checkingSession && <p className="text-xs text-violet-200/60">Vérification de la session…</p>}
      <label className="block text-sm text-violet-100/80">E-mail
        <input required type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-violet-500/30 bg-black/30 px-3 text-white outline-none focus:border-violet-400" />
      </label>
      <label className="block text-sm text-violet-100/80">Mot de passe
        <input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-violet-500/30 bg-black/30 px-3 text-white outline-none focus:border-violet-400" />
      </label>
      {error && <p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>}
      <button type="submit" disabled={busy} className="min-h-11 w-full rounded-xl bg-violet-600 text-sm font-semibold hover:bg-violet-500 disabled:opacity-50">{busy ? "Connexion…" : "Se connecter"}</button>
      <p className="text-[11px] text-violet-200/50">PAPER uniquement. Le mot de passe n’est jamais enregistré par l’application.</p>
    </form>
  </div>;
}

function Shell() {
  const { session, checkingSession, error, notice, clearMessages, refresh, refreshing, logout, gold, chartSymbol } = useCloud();
  const location = useLocation();
  if (!session) return checkingSession ? <div className="min-h-screen bg-[#0b0718]" /> : <Login />;
  const now = new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return <div className="min-h-screen bg-[#0b0718] text-white">
    <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(124,58,237,0.18),transparent_55%)]" />
    {/* Menu PC */}
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-violet-500/10 bg-[#0e0920]/95 p-5 lg:flex">
      <Logo />
      <nav aria-label="Navigation principale" className="mt-8 flex flex-col gap-1">
        {desktopLinks.map(l => <NavLink key={l.to} to={l.to} end={l.to === "/"} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm ${isActive ? "border border-violet-400/40 bg-violet-600/30 text-white" : "text-violet-100/70 hover:bg-white/5 hover:text-white"}`}>
          <l.icon size={18} />{l.label}</NavLink>)}
      </nav>
      <div className="mt-auto space-y-2 rounded-xl border border-violet-500/15 bg-black/20 p-3 text-xs">
        <p className="font-semibold">{chartSymbol} · {gold?.rules.name ?? "Compte PAPER"}</p>
        <p className={gold?.running ? "text-emerald-400" : "text-amber-300"}>● {gold?.running ? "Système actif" : gold ? "Moteur arrêté" : "Compte non créé"}</p>
        <button onClick={() => void logout()} className="flex min-h-9 items-center gap-2 text-violet-200/70 hover:text-white"><LogOut size={14} />Se déconnecter</button>
      </div>
    </aside>

    <div className="relative lg:pl-60">
      <header className="sticky top-0 z-10 border-b border-violet-500/10 bg-[#0b0718]/85 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="lg:hidden"><Logo /></div>
          <div className="hidden lg:block"><h1 className="text-xl font-bold">TradeBot IA</h1><p className="text-xs text-violet-200/60">Système de trading automatisé · or et forex · PAPER</p></div>
          <div className="flex items-center gap-2">
            <div className="hidden sm:block"><Badges /></div>
            <button onClick={() => void refresh()} aria-label="Actualiser" className="flex h-10 w-10 items-center justify-center rounded-xl border border-violet-500/20 text-violet-200 hover:bg-white/5"><RefreshCw size={16} className={refreshing ? "animate-spin" : ""} /></button>
          </div>
        </div>
        <div className="mt-2 sm:hidden"><Badges /></div>
      </header>

      <main key={location.pathname} className="mx-auto max-w-7xl space-y-4 px-4 py-5 pb-28 sm:px-6 lg:pb-16">
        {(error || notice) && <div role={error ? "alert" : "status"} className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-sm ${error ? "border-rose-400/30 bg-rose-500/10 text-rose-100" : "border-violet-400/30 bg-violet-500/10 text-violet-50"}`}>
          <span>{error || notice}</span><button onClick={clearMessages} className="text-xs underline">OK</button>
        </div>}
        {/* Accueil : le tableau Bilan sert de sélecteur ; pages sans compte : pas de sélecteur. */}
        {!["/", "/mes-trades", "/notifications"].includes(location.pathname) && <AccountSwitcher />}
        <Outlet />
      </main>

      {/* Barre d'état PC */}
      <footer className="fixed inset-x-0 bottom-0 z-10 hidden items-center gap-6 border-t border-violet-500/10 bg-[#0e0920]/95 px-6 py-2 text-xs text-violet-100/70 lg:left-60 lg:flex">
        <span className={`flex items-center gap-2 font-semibold ${gold?.running ? "text-emerald-400" : "text-amber-300"}`}><ShieldCheck size={14} />{gold?.running ? "MONITORING" : "EN PAUSE"}</span>
        <span>Stratégie : {gold?.rules.name ?? "—"}{gold ? ` · ${String(gold.rules.reference.takeProfitR).replace(".", ",")}R` : ""}</span><span>Risque : {gold ? `${gold.rules.reference.riskPercent.toFixed(2).replace(".", ",")} %` : "—"}</span>
        <span>PAPER : {money(gold?.balance ?? null)}</span><span>LIVE : <b className="text-rose-400">OFF</b></span>
        <span className="ml-auto flex items-center gap-1"><Clock size={13} />{now} (Paris)</span>
      </footer>
    </div>

    {/* Onglets iPhone */}
    <nav aria-label="Navigation mobile" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-violet-500/15 bg-[#0e0920]/95 px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
      {mobileLinks.map(l => <NavLink key={l.to} to={l.to} end={l.to === "/"} className={({ isActive }) => `flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[10px] ${isActive ? "text-violet-300" : "text-violet-100/60"}`}>
        <l.icon size={21} /><span>{l.label}</span></NavLink>)}
    </nav>
  </div>;
}

export default function ProLayout() {
  return <CloudProvider><Shell /></CloudProvider>;
}
