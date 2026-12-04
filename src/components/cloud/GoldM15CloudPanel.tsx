import { AlertTriangle, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GOLD_M15_CREDITS, type GoldM15State } from "@/lib/paper/gold-m15-model";
import { FTMO_SERVER_PERIODS } from "@/lib/paper/gold-m15-signals";

const money = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value) ? "—" : new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value);
const date = (value: number | null | undefined) =>
  value == null ? "—" : new Date(value).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const price = (value: number) => value.toFixed(2);
const direction = (side: number) => (side === 1 ? "BUY" : "SELL");
const exitLabels: Record<string, string> = {
  SL: "Stop-loss", SL_GAP: "Stop-loss (gap)", TP: "Take-profit 2,5R", TP_GAP: "Take-profit (gap)", TIME: "Expiration 32 bougies", WEEKEND_CLOSE: "Clôture avant week-end",
};

interface Props {
  state: GoldM15State;
  revision: number | null;
  lastCycleAt: string | null;
  busy: boolean;
  onToggle: (running: boolean) => void;
}

export default function GoldM15CloudPanel({ state, revision, lastCycleAt, busy, onToggle }: Props) {
  const { rules } = state;
  const ref = rules.reference, overlay = rules.cloudOverlay;
  const realized = state.balance - state.account.initialCapital;
  const dayPnl = state.day ? state.balance - state.day.startBalance : null;
  const timeLimit = FTMO_SERVER_PERIODS[FTMO_SERVER_PERIODS.length - 1].untilUTC;
  const recentTrades = state.trades.slice(-10).reverse();
  const recentSignals = state.signals.slice(-10).reverse();

  return <div className="space-y-6">
    {state.rules.cloudOverlay.newsFilter !== "NFP_CPI_FOMC_30MIN" && <p role="alert" className="flex gap-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm text-amber-100">
      <AlertTriangle size={18} className="mt-0.5 shrink-0" />
      <span><strong>Filtre actualités NFP / CPI / Fed : non actif sur ce compte.</strong> Le moteur peut ouvrir une position PAPER pendant une annonce.</span>
    </p>}

    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {[
        ["Capital initial", money(state.account.initialCapital)],
        ["Solde PAPER", money(state.balance)],
        ["P&L réalisé", money(realized)],
        ["Trades clôturés", String(state.trades.length)],
        ["Positions ouvertes", `${state.positions.length} / ${overlay.maxPositions}`],
        ["Résultat du jour (Paris)", state.day ? `${money(dayPnl)}${state.day.blocked ? " · entrées bloquées" : ""}` : "—"],
      ].map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{value}</p></div>)}
    </section>

    {state.positions.map(position => <section key={position.id} className="rounded-2xl border border-cyan-400/20 bg-cyan-400/5 p-5">
      <h2 className="font-semibold">Position PAPER {direction(position.side)}</h2>
      <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        {[["Entrée (ouverture M15)", price(position.entry)], ["Stop-loss", price(position.sl)], ["Take-profit", price(position.tp)], ["Volume", `${position.lots} lot(s)`],
          ["Risque initial", money(position.riskEUR)], ["Ouverture", date(position.entryTime)], ["Bougies M15", `${position.barsHeld} / ${ref.expiryBars}`], ["EUR/USD à l’entrée", position.fxEntry.toFixed(5)]]
          .map(([label, value]) => <div key={label}><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-1 font-mono">{value}</dd></div>)}
      </dl>
    </section>)}

    <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{rules.name}</h2>
          <p className="mt-1 text-sm text-slate-400">XAU/USD · M15 · source : {rules.source} · révision {revision ?? "—"}</p>
          <p className="mt-1 text-xs text-slate-500">Dernier cycle serveur : {lastCycleAt ? date(Date.parse(lastCycleAt)) : "—"} · dernière bougie M15 clôturée : {date(state.lastCycle?.lastClosedBar)}{state.lastCycle?.marketAgeMinutes != null ? ` (il y a ${state.lastCycle.marketAgeMinutes} min)` : ""}</p>
        </div>
        <Button disabled={busy} onClick={() => onToggle(!state.running)} className={`min-h-11 rounded-xl ${state.running ? "border border-slate-600 bg-slate-800 text-white" : ""}`}>
          {state.running ? "Pause des nouvelles entrées" : "Démarrer PAPER Cloud GOLD M15"}
        </Button>
      </div>
      <div className="grid gap-4 text-sm lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Référence figée (frozen.py)</h3>
          <ul className="mt-2 space-y-1 text-slate-300">
            <li>Cassure des {ref.breakoutBars} bougies M15 précédentes, EMA{ref.emaFast}/{ref.emaSlow} M15</li>
            <li>Momentum M30, H4 et D1 sur bougies clôturées</li>
            <li>Entrée à l’ouverture M15 suivante · SL {ref.atrStopMultiplier} × ATR{ref.atrPeriod} · TP {ref.takeProfitR}R · expiration {ref.expiryBars} bougies</li>
            <li>Risque {ref.riskPercent} % · spread {ref.spreadUSD.toFixed(2)} · slippage {ref.slippageUSDPerSide.toFixed(2)}/sens · commission {ref.commissionUSDPerLotPerSide} $/lot/sens · conversion EUR/USD</li>
          </ul>
        </div>
        <div className="rounded-xl border border-slate-800 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Couche PAPER Cloud (absente de frozen.py)</h3>
          <ul className="mt-2 space-y-1 text-slate-300">
            <li>{overlay.maxPositions} positions max · risque ouvert ≤ {overlay.maxOpenRiskPercent} %</li>
            <li>Perte du jour ≥ {overlay.dailyLossBlockEUR} € : blocage des nouvelles entrées (les positions ouvertes ne sont pas fermées)</li>
            <li>Sessions Londres / New York (07:00–22:00 UTC) · pas d’entrée le vendredi après {overlay.fridayLastEntryHourUTC}:00 UTC · clôture le vendredi à 21:00 UTC</li>
            <li>Filtre actualités : {state.rules.cloudOverlay.newsFilter === "NFP_CPI_FOMC_30MIN" ? "NFP, CPI, Fed — pas d’entrée ±30 min" : "non actif sur ce compte"}</li>
          </ul>
        </div>
      </div>
      <p className="flex gap-2 text-xs leading-relaxed text-slate-400"><Info size={14} className="mt-0.5 shrink-0" />Les signaux sont identiques à frozen.py sur les bougies MT5 archivées (test de parité). Les règles de la couche Cloud et le flux Twelve Data (différent du flux FTMO MT5) rendent les résultats non comparables 1:1 au backtest de référence. Données : XAU/USD 15min (M30/H4/D1 reconstruits en heure serveur FTMO) et EUR/USD 15min, {GOLD_M15_CREDITS.perDay} crédits Twelve Data par jour sur {GOLD_M15_CREDITS.dailyLimit}. Heure serveur FTMO confirmée jusqu’au {date(timeLimit)}.</p>
      {state.lastEvaluation && <p className="text-xs text-slate-400">Dernière bougie évaluée ({date(state.lastEvaluation.time)}) : {state.lastEvaluation.side ? direction(state.lastEvaluation.side) : "aucun signal"} · {state.lastEvaluation.reasons.join(" ")}</p>}
    </section>

    {state.positions.length > 0 && !state.running && <p role="status" className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm text-amber-100">Le moteur est en pause : aucune nouvelle entrée, mais le cycle cloud continue à gérer les positions ouvertes.</p>}

    <section className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="font-semibold">Derniers trades PAPER</h2>
        {!recentTrades.length ? <p className="mt-3 text-sm text-slate-400">Aucun trade clôturé.</p> : <ol className="mt-3 divide-y divide-slate-800 text-sm">
          {recentTrades.map(trade => <li key={trade.id} className="flex items-center justify-between gap-3 py-2">
            <span>{direction(trade.side)} · {exitLabels[trade.reason]}<br /><span className="text-xs text-slate-400">{date(trade.exitTime)} · {trade.lots} lot(s) · {trade.r.toFixed(2)} R</span></span>
            <span className={`font-semibold tabular-nums ${trade.pnlEUR >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{money(trade.pnlEUR)}</span>
          </li>)}
        </ol>}
      </div>
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <h2 className="font-semibold">Derniers signaux figés</h2>
        {!recentSignals.length ? <p className="mt-3 text-sm text-slate-400">Aucun signal GOLD M15 depuis le démarrage.</p> : <ol className="mt-3 divide-y divide-slate-800 text-sm">
          {recentSignals.map(signal => <li key={signal.id} className="py-2">
            <span>{direction(signal.side)} · {signal.decision === "OPENED" ? "ouvert" : signal.decision === "NOT_RUNNING" ? "moteur arrêté" : "refusé"}</span>
            <span className="block text-xs text-slate-400">{date(signal.time)} · {signal.reasons.join(" ")}</span>
          </li>)}
        </ol>}
      </div>
    </section>
  </div>;
}
