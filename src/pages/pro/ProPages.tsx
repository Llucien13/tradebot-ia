import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { changeCloudEmail, changeCloudPassword, readCloudAccountEmail, readCloudExport } from "@/lib/cloud-paper-api";
import { Link } from "react-router-dom";
import { BarChart3, Bell, BookOpen, ChevronRight, Download, Layers, LogOut, NotebookPen, ScrollText, Settings, ShieldCheck, Target, UserRound } from "lucide-react";
import type { ChartPosition } from "@/components/pro/GoldChart";
// Graphique (lightweight-charts, ~180 Ko) chargé seulement sur les pages qui l'affichent : l'accueil s'ouvre plus vite.
const LazyGoldChart = lazy(() => import("@/components/pro/GoldChart"));
function GoldChart(props: { height?: number; compact?: boolean; positions?: ChartPosition[] }) {
  return <Suspense fallback={<div role="status" style={{ height: props.height ?? 360 }} className="flex items-center justify-center rounded-2xl border border-violet-500/15 bg-[#15102a]/90 text-sm text-violet-100/60">Chargement du graphique…</div>}>
    <LazyGoldChart {...props} />
  </Suspense>;
}
import { EngineControl, MonthCalendar, PerformancePanel, PositionsList, StatCards, StrategyStats, SystemStatus, TradesList, useGoldMetrics } from "@/components/pro/widgets";
import { Empty, Panel, Row } from "@/components/pro/ui";
import { AsiaTrialPanel, OpenNow, TestComparison, EquityChart, ExportPanel, FtmoChallenge, NotificationHistory, StrategyOverview, NotificationsBanner, NotificationsPanel, SwingTrialPanel } from "@/components/pro/extras";
import { GOLD_SLOT_LABEL, GOLD_SLOT_RISK, isAsiaSlot, isEurusdSwingSlot, isGoldH1Slot, isSwingSlot } from "@/lib/paper/gold-m15-model";
import { COMBO_LABEL, COMBO_SLOTS, isComboSlot } from "@/lib/pro/combo";
import { AccountLine, MarketWatch, Toolbox } from "@/components/pro/mt5";
import { BotNow, DetailsLink, GhostChallengesPanel, IsItNormal, LastTradesSimple, MyAccount, NewsPrepPanel, OpenNowSimple, PassOddsPanel, ReadyForLive, RefPositions, RefStrategies, RefTrades, ResultSummary, StrategyChecksPanel, TestAccountsLink, useReference } from "@/components/pro/reference";
import { ManualTradesPanel } from "@/components/pro/ManualTrades";
import { useCloud } from "@/lib/pro/cloud-context";
import { slotTitle } from "@/lib/pro/nav";
import { GOLD_M15_RULES } from "@/lib/paper/gold-m15-model";
import { dateTime, money, pct } from "@/lib/pro/metrics";

// Pages de l'application Monitoring PRO (PC + iPhone). Données : compte PAPER Cloud GOLD M15.

// Accueil (11/12/2026) : un seul compte de référence, le Tout-en-un 80k à 0,25 % (configuration visée pour FTMO).
export function ProHome() {
  return <>
    <NotificationsBanner />
    <MyAccount />
    <OpenNowSimple />
    <IsItNormal />
    <BotNow />
    <LastTradesSimple />
    <ReadyForLive />
    <DetailsLink />
  </>;
}

// Détail du compte de référence (ancien accueil) : périodes, règles FTMO, par stratégie, calendrier.
export function ProDetails() {
  return <>
    <ResultSummary />
    <RefStrategies />
    <RefPositions />
    <RefTrades />
    <MonthCalendar defaultScope="all" />
    <TestAccountsLink />
  </>;
}

// Validation avant le réel (25/12/2026) : chances de réussite, challenges virtuels, stratégies, annonces.
export function ProValidation() {
  return <>
    <ReadyForLive />
    <PassOddsPanel />
    <GhostChallengesPanel />
    <StrategyChecksPanel />
    <NewsPrepPanel />
  </>;
}

// Graphique simple : 4 marchés, un bouton chacun, rien d'autre (sous-comptes du Tout-en-un 80k).
const CHART_MARKETS = [
  { slot: "mix-gold", label: "Or" },
  { slot: "mix-eurh4", label: "EUR/USD" },
  { slot: "mix-gbpusd", label: "GBP/USD" },
  { slot: "mix-usdjpy", label: "USD/JPY" },
] as const;
export function ProChart() {
  const { slot, setSlot } = useCloud();
  const active = CHART_MARKETS.find(m => m.slot === slot)?.slot;
  const { chartSymbol } = useCloud();
  const { ref } = useReference();
  // Toutes les positions du compte 80k sur ce marché (ex. l'or : Or M15 et Or H1), pas seulement le sous-compte choisi.
  const chartPositions = useMemo(() => (ref?.positions ?? []).filter(p => p.symbol === chartSymbol)
    .map(p => ({ side: p.side, entry: p.entry, sl: p.sl, tp: p.tp, entryTime: p.entryTime, label: p.label })), [ref, chartSymbol]);
  useEffect(() => { if (!active) setSlot("mix-gold"); }, [active, setSlot]);
  return <>
    <div className="grid grid-cols-4 gap-2">{CHART_MARKETS.map(m => <button key={m.slot} onClick={() => setSlot(m.slot)}
      className={`min-h-11 rounded-xl border px-1 text-sm ${active === m.slot ? "border-violet-400/60 bg-violet-600/40 text-white" : "border-violet-500/20 text-violet-100/80 hover:bg-white/5"}`}>{m.label}</button>)}</div>
    <GoldChart height={480} positions={chartPositions} />
    {chartPositions.length > 0 && <p className="text-xs text-violet-100/70">{chartPositions.length} position{chartPositions.length > 1 ? "s" : ""} ouverte{chartPositions.length > 1 ? "s" : ""} sur ce marché (toutes stratégies du compte 80k) : ligne pointillée = entrée, rouge = SL, verte = TP.</p>}
  </>;
}

// Comptes de test : stratégies seules (0,5 %), autres tailles et variantes, avec le détail du compte choisi.
export function ProAccounts() {
  const { snapshot, slot } = useCloud();
  return <>
    <OpenNow />
    <StrategyOverview />
    <h2 id="detail" className="scroll-mt-28 pt-2 text-sm font-semibold text-violet-200">Détail · {slotTitle(slot)}</h2>
    <StatCards />
    {snapshot && (!snapshot.configured || !snapshot.running) && <EngineControl />}
    <GoldChart height={340} />
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0"><PositionsList /><TradesList limit={5} /></div>
    <MonthCalendar />
  </>;
}

export function ProManual() {
  return <ManualTradesPanel />;
}

// Trading : disposition inspirée de MT5 (Observation du marché, graphique, Boîte à outils).
export function ProTrading() {
  const { slot, snapshot } = useCloud();
  return <>
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[250px_1fr] [&>*]:min-w-0">
      <MarketWatch />
      <GoldChart height={460} />
    </div>
    <Toolbox />
    {isAsiaSlot(slot) ? <AsiaTrialPanel compact /> : isEurusdSwingSlot(slot) ? <SwingTrialPanel /> : null}
    {snapshot && (!snapshot.configured || !snapshot.running) && <EngineControl />}
  </>;
}

// Positions : comme l'onglet Trade de l'appli MT5 (compte en haut, puis positions et historique).
export function ProPositions() {
  return <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_1fr] [&>*]:min-w-0"><AccountLine /><Toolbox withAccount={false} /></div>;
}

type JournalPayload = { direction?: string; side?: number; entry?: number; exit?: number; lots?: number; reason?: string; pnlEUR?: number; decision?: string; reasons?: string[] };
const eventLabels: Record<string, string> = { SIGNAL: "Signal", POSITION_OPENED: "Position ouverte", POSITION_CLOSED: "Position clôturée", ENTRY_CANCELLED: "Entrée annulée" };

export function ProJournal() {
  const { journal } = useCloud();
  return <Panel title="Journal du moteur" icon={BookOpen}>
    {!journal.length ? <Empty icon={BookOpen} title="Journal vide" text="Les signaux, ouvertures et clôtures de positions PAPER s’afficheront ici." /> :
      <ol className="divide-y divide-white/5">{journal.map(item => {
        const p = item.payload as JournalPayload;
        return <li key={item.event_id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="font-medium text-white">{eventLabels[item.event_type] ?? item.event_type}{p.direction ? ` · ${p.direction}` : p.side ? ` · ${p.side === 1 ? "BUY" : "SELL"}` : ""}{p.decision ? ` · ${p.decision}` : ""}</p>
            <p className="text-[11px] text-violet-200/60">{dateTime(item.occurred_at)}{p.entry != null ? ` · entrée ${p.entry}` : ""}{p.exit != null ? ` · sortie ${p.exit}` : ""}{p.lots != null ? ` · ${p.lots} lot` : ""}</p>
            {p.reasons?.length ? <p className="mt-0.5 text-[11px] text-violet-200/50">{p.reasons.join(" ")}</p> : null}
          </div>
          {p.pnlEUR != null && <span className={`shrink-0 font-semibold tabular-nums ${p.pnlEUR >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{money(p.pnlEUR, true)}</span>}
        </li>;
      })}</ol>}
  </Panel>;
}

export function ProStats() {
  const m = useGoldMetrics();
  return <>
    <TestComparison />
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 [&>*]:min-w-0">
      <PerformancePanel />
      <StrategyStats />
      <Panel title="Répartition des trades" icon={Target}>
        <div className="flex items-center gap-5">
          <div className="relative flex h-28 w-28 items-center justify-center rounded-full" style={{ background: m && m.closedTrades ? `conic-gradient(#22c55e 0 ${m.wins / m.closedTrades * 360}deg, #f43f5e 0 ${(m.wins + m.losses) / m.closedTrades * 360}deg, #6b6290 0)` : "#2a2347" }}>
            <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full bg-[#15102a]"><span className="text-xl font-semibold">{m?.closedTrades ?? 0}</span><span className="text-[10px] text-violet-200/60">trades</span></div>
          </div>
          <div className="flex-1 text-sm">
            <Row label="● Gagnants" value={m ? `${m.wins} (${pct(m.closedTrades ? m.wins / m.closedTrades * 100 : 0, 0)})` : "0"} tone="up" />
            <Row label="● Perdants" value={m ? `${m.losses} (${pct(m.closedTrades ? m.losses / m.closedTrades * 100 : 0, 0)})` : "0"} tone="down" />
            <Row label="● Neutres" value={m ? String(m.neutral) : "0"} />
          </div>
        </div>
      </Panel>
    </div>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0"><EquityChart height={260} /><FtmoChallenge /></div>
    <MonthCalendar />
    <TradesList limit={20} />
    <ExportPanel />
  </>;
}

export function ProStrategy() {
  const { gold, slot } = useCloud();
  const r = (gold?.rules ?? GOLD_M15_RULES).reference;
  const o = (gold?.rules ?? GOLD_M15_RULES).cloudOverlay;
  const swing = isSwingSlot(slot), asia = isAsiaSlot(slot);
  if (isComboSlot(slot)) return <Panel title={COMBO_LABEL[slot]} icon={Target}>
    <p className="mb-3 text-sm text-violet-100/70">Compte combiné : les comptes ci-dessous sont additionnés comme un seul capital. Chaque stratégie garde ses propres règles ; choisissez son onglet pour voir son détail.</p>
    {COMBO_SLOTS[slot].map(s => <Row key={s} label={GOLD_SLOT_LABEL[s]} value={`risque ${String(GOLD_SLOT_RISK[s]).replace(".", ",")} % par trade`} />)}
  </Panel>;
  return <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
    {asia ? <Panel title={`${gold?.rules.symbol ?? "Forex"} · cassure du range asiatique (essai)`} icon={Target}>
      <Row label="Range" value="plus haut / plus bas M15 de 00:00 à 07:00 UTC" />
      <Row label="Signal" value="première clôture M15 au-delà du range entre 07:00 et 09:00 UTC" />
      <Row label="Filtre" value="range ≤ 1 × ATR14 journalier de la veille · 1 tentative par jour" />
      <Row label="Stop-loss" value="bord opposé du range" />
      <Row label="Take-profit" value={`${r.takeProfitR} R`} />
      <Row label="Expiration" value="14 heures" />
      <Row label="Risque par trade" value={pct(r.riskPercent)} />
      <Row label="Coûts simulés" value={`spread ${r.spreadUSD} · slippage ${r.slippageUSDPerSide} · commission ${r.commissionUSDPerLotPerSide}/lot/sens (devise de cotation)`} />
      <p className="mt-3 text-[11px] text-violet-200/50">Compte d’essai décidé le 06/12/2026 après grille 2024–2026 sur les exports FTMO (positif chaque année sur USD/JPY, GBP/USD et EUR/USD, avantage modeste). Données Twelve Data M15.</p>
    </Panel> : isGoldH1Slot(slot) ? <Panel title="Or · cassure Donchian H1 (essai)" icon={Target}>
      <Row label="Signal" value="clôture H1 au-delà du plus haut / plus bas des 20 bougies H1 précédentes" />
      <Row label="Tendance" value="dans le sens de l’EMA 200 H1" />
      <Row label="Entrée" value="ouverture M15 qui suit la clôture H1" />
      <Row label="Stop-loss" value="1,5 × ATR14 H1" />
      <Row label="Take-profit" value={`${r.takeProfitR} R`} />
      <Row label="Expiration" value="30 heures" />
      <Row label="Risque par trade" value={pct(r.riskPercent)} />
      <Row label="Coûts simulés" value={`spread ${r.spreadUSD} · slippage ${r.slippageUSDPerSide} · ${r.commissionUSDPerLotPerSide} $/lot/sens`} />
      <p className="mt-3 text-[11px] text-violet-200/50">Compte d’essai décidé le 06/12/2026. Replay du moteur sur l’or FTMO, 20 000 € à 0,5 % : +5 914 € (2024), +9 641 € (2025), +8 981 € (2026, jusqu’au 25/11). Bougies H1 reconstruites depuis le M15 (aucun crédit Twelve Data en plus).</p>
    </Panel> : swing ? <Panel title="EUR/USD · repli dans la tendance H4" icon={Target}>
      <Row label="Tendance" value="EMA 50 / EMA 200 sur H4, 4 découpages (bougies à 0, 1, 2 et 3 h)" />
      <Row label="Signal" value="la bougie H4 touche l’EMA 20 et clôture du bon côté" />
      <Row label="Entrée" value="ouverture M15 qui suit la clôture H4" />
      <Row label="Stop-loss" value="2,5 × ATR14 H4" />
      <Row label="Take-profit" value={`${r.takeProfitR} R`} />
      <Row label="Expiration" value="20 bougies H4" />
      <Row label="Risque par trade" value={pct(r.riskPercent)} />
      <Row label="Coûts simulés" value="spread 0,2 pip · glissement 0,1 pip · 3 $/lot/sens" />
      <p className="mt-3 text-[11px] text-violet-200/50">Compte d’essai décidé le 06/12/2026 après replay 2024–2026 (signaux identiques au test : 2 498 sur 2 498). Données Twelve Data H1 regroupées en H4.</p>
    </Panel> : <Panel title="GOLD M15 · référence figée" icon={Target}>
      <Row label="Signal" value={`Cassure ${r.breakoutBars} bougies M15`} />
      <Row label="Filtres" value={`EMA ${r.emaFast}/${r.emaSlow} · momentum M30/H4/D1`} />
      <Row label="Stop-loss" value={`${r.atrStopMultiplier} × ATR${r.atrPeriod}`} />
      <Row label="Take-profit" value={`${r.takeProfitR} R`} />
      <Row label="Expiration" value={`${r.expiryBars} bougies M15`} />
      <Row label="Risque par trade" value={pct(r.riskPercent)} />
      <Row label="Coûts simulés" value={`spread ${r.spreadUSD} · slippage ${r.slippageUSDPerSide} · ${r.commissionUSDPerLotPerSide} $/lot/sens`} />
      <p className="mt-3 text-[11px] text-violet-200/50">Signaux identiques à src/ftmo/frozen.py (test de parité). Modification impossible depuis l’application.</p>
    </Panel>}
    <Panel title="Règles du compte PAPER" icon={ShieldCheck}>
      <Row label="Positions simultanées" value={`${o.maxPositions} maximum`} />
      <Row label="Risque ouvert total" value={`≤ ${pct(o.maxOpenRiskPercent)}`} />
      <Row label="Perte du jour" value={`${money(o.dailyLossBlockEUR)} → nouvelles entrées bloquées`} />
      <Row label="Sessions" value={swing ? "toute heure (hors week-end)" : asia ? "entrées 07:00–09:00 UTC" : "Londres / New York (07:00–22:00 UTC)"} />
      <Row label="Vendredi" value={`aucune entrée après ${o.fridayLastEntryHourUTC}:00 UTC, clôture 20:45 UTC`} />
      <Row label="Filtre actualités" value={o.newsFilter === "NFP_CPI_FOMC_30MIN" ? "NFP, CPI, Fed : pas d’entrée ±30 min" : "Non actif sur ce compte"} />
      <Row label="Jour d’annonce" value={(o as { newsDayBlock?: boolean }).newsDayBlock ? "NFP, CPI, Fed : aucune entrée de la journée (heure de New York)" : "Non (entrées possibles ces jours-là)"} />
      <Row label="LIVE" value="OFF · aucun ordre réel" />
    </Panel>
  </div>;
}

/** Mon compte (27/12/2026) : changer l'adresse e-mail ou le mot de passe de connexion. Les valeurs restent dans le navigateur et partent directement chez Supabase. */
function AccountPanel() {
  const [email, setEmail] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [cur, setCur] = useState(""); const [pw1, setPw1] = useState(""); const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string; part: "mail" | "pw" } | null>(null);
  const [busy, setBusy] = useState<"" | "mail" | "pw">("");
  useEffect(() => { readCloudAccountEmail().then(setEmail).catch(() => setEmail(null)); }, []);
  const submitMail = async () => {
    const v = newEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return setMsg({ kind: "err", text: "Adresse e-mail invalide.", part: "mail" });
    if (email && v.toLowerCase() === email.toLowerCase()) return setMsg({ kind: "err", text: "C’est déjà votre adresse actuelle.", part: "mail" });
    setBusy("mail"); setMsg(null);
    try { await changeCloudEmail(v); setNewEmail(""); setMsg({ kind: "ok", text: `Lien de confirmation envoyé à ${v}. Ouvrez-le pour valider : l’adresse ne change qu’après ce clic (un lien peut aussi arriver sur l’ancienne adresse).`, part: "mail" }); }
    catch (e) { setMsg({ kind: "err", text: e instanceof Error ? e.message : "Modification impossible.", part: "mail" }); }
    finally { setBusy(""); }
  };
  const submitPw = async () => {
    if (pw1.length < 8) return setMsg({ kind: "err", text: "Le nouveau mot de passe doit faire au moins 8 caractères.", part: "pw" });
    if (pw1 !== pw2) return setMsg({ kind: "err", text: "Les deux nouveaux mots de passe ne sont pas identiques.", part: "pw" });
    setBusy("pw"); setMsg(null);
    try { await changeCloudPassword(cur, pw1); setCur(""); setPw1(""); setPw2(""); setMsg({ kind: "ok", text: "Mot de passe modifié. Utilisez-le à la prochaine connexion, sur tous vos appareils.", part: "pw" }); }
    catch (e) { setMsg({ kind: "err", text: e instanceof Error ? e.message : "Modification impossible.", part: "pw" }); }
    finally { setBusy(""); }
  };
  const input = "mt-1 w-full min-h-11 rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white";
  const btn = "mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-violet-400/30 px-4 text-sm text-violet-100 hover:bg-white/5 disabled:opacity-50";
  const Note = ({ part }: { part: "mail" | "pw" }) => msg && msg.part === part ? <p role="status" className={`mt-2 text-xs ${msg.kind === "ok" ? "text-emerald-300" : "text-rose-300"}`}>{msg.text}</p> : null;
  return <Panel title="Mon compte" icon={UserRound}>
    <p className="text-sm text-violet-100/70">Adresse de connexion : <span className="text-white">{email ?? "—"}</span></p>
    <form className="mt-3" onSubmit={e => { e.preventDefault(); void submitMail(); }}>
      <label className="text-xs text-violet-100/70">Nouvelle adresse e-mail<input type="email" autoComplete="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} className={input} /></label>
      <button type="submit" disabled={busy !== "" || !newEmail} className={btn}>{busy === "mail" ? "Envoi…" : "Changer l’adresse e-mail"}</button>
      <Note part="mail" />
    </form>
    <form className="mt-5 border-t border-white/10 pt-4" onSubmit={e => { e.preventDefault(); void submitPw(); }}>
      <input type="email" autoComplete="username" value={email ?? ""} readOnly hidden />
      <label className="block text-xs text-violet-100/70">Mot de passe actuel<input type="password" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} className={input} /></label>
      <label className="mt-2 block text-xs text-violet-100/70">Nouveau mot de passe (8 caractères minimum)<input type="password" autoComplete="new-password" value={pw1} onChange={e => setPw1(e.target.value)} className={input} /></label>
      <label className="mt-2 block text-xs text-violet-100/70">Confirmer le nouveau mot de passe<input type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} className={input} /></label>
      <button type="submit" disabled={busy !== "" || !cur || !pw1 || !pw2} className={btn}>{busy === "pw" ? "Modification…" : "Changer le mot de passe"}</button>
      <Note part="pw" />
    </form>
  </Panel>;
}

export function ProSettings() {
  const { gold, snapshot, logout, session } = useCloud();
  const [exporting, setExporting] = useState<"" | "busy" | "done" | "error">("");
  const exportAll = async () => {
    if (!session) return;
    setExporting("busy");
    try {
      const data = await readCloudExport(session);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = `tradebot-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setExporting("done");
    } catch { setExporting("error"); }
  };
  return <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
    <EngineControl />
    <NotificationsPanel />
    <Panel title="Compte" icon={Settings}>
      <Row label="Capital initial" value={money(gold?.account.initialCapital ?? null)} />
      <Row label="Créé le" value={dateTime(gold?.account.createdAt)} />
      <Row label="Révision" value={snapshot?.revision ?? "N/A"} />
      <Row label="Mode" value="PAPER · LIVE OFF" />
      <button onClick={() => void logout()} className="mt-4 flex min-h-11 items-center gap-2 rounded-xl border border-violet-400/30 px-4 text-sm text-violet-100 hover:bg-white/5"><LogOut size={16} />Se déconnecter</button>
    </Panel>
    <SystemStatus />
    <AccountPanel />
    <Panel title="Sauvegarde" icon={Download}>
      <p className="text-sm text-violet-100/70">Une copie automatique est faite chaque dimanche (8 semaines gardées). Vous pouvez aussi télécharger tout le compte (trades, positions, trades manuels) en un fichier.</p>
      <button onClick={() => void exportAll()} disabled={!session || exporting === "busy"} className="mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-violet-400/30 px-4 text-sm text-violet-100 hover:bg-white/5 disabled:opacity-50"><Download size={16} />{exporting === "busy" ? "Préparation…" : "Télécharger ma sauvegarde"}</button>
      {exporting === "done" && <p className="mt-2 text-xs text-emerald-300">Fichier téléchargé.</p>}
      {exporting === "error" && <p className="mt-2 text-xs text-rose-300">Téléchargement impossible. Réessayez.</p>}
    </Panel>
    <Panel title="Installer l’application" icon={ScrollText}>
      <p className="text-sm text-violet-100/70"><b className="text-white">iPhone :</b> ouvrez ce site dans Safari, bouton Partager, puis « Sur l’écran d’accueil ». <b className="text-white">PC :</b> la même adresse dans le navigateur, ou l’application Windows.</p>
    </Panel>
  </div>;
}

export function ProOverview() {
  return <StrategyOverview />;
}

export function ProNotifications() {
  return <NotificationHistory />;
}

export function ProMore() {
  const items = [
    { to: "/details", label: "Détail de mon compte (stratégies, calendrier, FTMO)", icon: BarChart3 },
    { to: "/validation", label: "Validation avant le réel", icon: Target },
    { to: "/trading", label: "Trading détaillé (vue MT5)", icon: ScrollText },
    { to: "/mes-trades", label: "Mes trades manuels", icon: NotebookPen },
    { to: "/comptes", label: "Comptes de test", icon: Layers },
    { to: "/notifications", label: "Historique des notifications", icon: Bell },
    { to: "/strategie", label: "Stratégie", icon: Target },
    { to: "/parametres", label: "Paramètres", icon: Settings },
  ];
  return <><Panel title="Plus">
    {items.map(i => <Link key={i.to} to={i.to} className="flex min-h-12 items-center justify-between border-b border-white/5 text-sm last:border-0">
      <span className="flex items-center gap-3"><i.icon size={18} className="text-violet-300" />{i.label}</span><ChevronRight size={16} className="text-violet-300/60" /></Link>)}
  </Panel></>;
}
