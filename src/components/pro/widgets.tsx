import { useEffect, useMemo, useState } from "react";
import { Activity, BarChart3, CalendarDays, CheckCircle2, CircleAlert, History, Layers, Pause, Play, PieChart, Target, TrendingUp, Wallet, XCircle } from "lucide-react";
import { FTMO_SERVER_PERIODS } from "@/lib/paper/gold-m15-signals";
import { NEWS_COVERAGE, nextNews } from "@/lib/paper/gold-m15-news";
import { GOLD_SLOT_CAPITAL, GOLD_SLOT_LABEL, GOLD_SLOT_RISK, type GoldM15State, type GoldSlot } from "@/lib/paper/gold-m15-model";
import { ftmoChallenge } from "@/lib/pro/ftmo";
import { COMBO_LABEL, COMBO_SLOTS, comboSummary, isComboSlot, type ViewSlot } from "@/lib/pro/combo";
import { useCloud } from "@/lib/pro/cloud-context";
import { NAV, navOf, slotFor, slotTitle, tierOfSlot } from "@/lib/pro/nav";
import { useOverview } from "@/lib/pro/use-overview";
import { TIERS, type Tier } from "@/lib/pro/overview";
import { dateTime, exitLabels, goldMarketOpen, goldMetrics, money, parisDay, parisWeekStart, pct, price, type GoldMetrics } from "@/lib/pro/metrics";
import { Empty, Panel, Pill, Row, Stat, toneOf } from "./ui";

export function useGoldMetrics(): GoldMetrics | null {
  const { gold } = useCloud();
  return gold ? goldMetrics(gold) : null;
}

/** Cartes du haut : capital, P&L, positions, trades, réussite, drawdown. */
export function StatCards() {
  const m = useGoldMetrics();
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
    <Stat icon={Wallet} label="Capital PAPER" value={money(m?.equity)} sub={m ? `Solde réalisé ${money(m.balance)}` : "Compte non créé"} />
    <Stat icon={TrendingUp} label="P&L total" value={money(m?.pnlTotal, true)} sub={m ? pct(m.pnlTotalPct, 2, true) : undefined} tone={toneOf(m?.pnlTotal)} />
    <Stat icon={Layers} label="Positions ouvertes" value={m ? String(m.openPositions) : "N/A"} sub="2 au maximum" />
    <Stat icon={CheckCircle2} label="Trades clôturés" value={m ? String(m.closedTrades) : "N/A"} />
    <Stat icon={Target} label="Taux de réussite" value={m?.winRate == null ? "—" : pct(m.winRate, 1)} />
    <Stat icon={BarChart3} label="Drawdown max" value={m ? pct(m.maxDrawdownPct) : "N/A"} sub="sur l’historique conservé" tone={m && m.maxDrawdownPct > 0 ? "down" : undefined} />
  </div>;
}

type Level = "ok" | "warn" | "bad" | "off";
function StatusLine({ label, value, level }: { label: string; value: string; level: Level }) {
  const Icon = level === "ok" ? CheckCircle2 : level === "bad" ? XCircle : CircleAlert;
  const color = level === "ok" ? "text-emerald-400" : level === "bad" ? "text-rose-400" : level === "warn" ? "text-amber-300" : "text-violet-300/60";
  return <div className="flex items-center justify-between gap-3 border-b border-white/5 py-2 text-sm last:border-0">
    <span className="flex items-center gap-2 text-violet-50"><Icon size={15} className={color} />{label}</span>
    <span className="text-right text-xs text-violet-100/70">{value}</span>
  </div>;
}

const minutesAgo = (iso: string | null | undefined, now: number) => iso ? Math.round((now - Date.parse(iso)) / 60000) : null;

export function SystemStatus() {
  const { gold, market } = useCloud();
  const now = Date.now();
  const open = goldMarketOpen(now);
  const passAge = minutesAgo(market?.updatedAt, now);
  const barAge = market?.lastBar ? Math.round((now - Date.parse(market.lastBar)) / 60000) - 15 : null;
  const periodEnd = FTMO_SERVER_PERIODS[FTMO_SERVER_PERIODS.length - 1].untilUTC;
  const daysLeft = Math.floor((periodEnd - now) / 86_400_000);
  const newsActive = (gold?.rules.cloudOverlay.newsFilter ?? "NFP_CPI_FOMC_30MIN") === "NFP_CPI_FOMC_30MIN";
  const upcoming = nextNews(now);
  const newsDaysLeft = Math.floor((NEWS_COVERAGE.untilUTC - now) / 86_400_000);
  const newsValue = !newsActive ? "Non actif sur ce compte" : newsDaysLeft < 0 ? "Calendrier à prolonger" : upcoming ? `Actif · prochaine : ${upcoming.kind} ${dateTime(upcoming.timeUTC)}` : "Actif";
  return <Panel title="État du système" icon={Activity}>
    <StatusLine label="Moteur PAPER" level={!gold ? "off" : gold.running ? "ok" : "warn"} value={!gold ? "Compte non créé" : gold.running ? "En marche" : "Arrêté (démarrage manuel)"} />
    <StatusLine label="Planificateur (15 min)" level={passAge == null ? "off" : passAge <= 35 ? "ok" : "bad"} value={passAge == null ? "Aucun passage enregistré" : `Dernier passage il y a ${passAge} min`} />
    <StatusLine label="Flux Twelve Data" level={barAge == null ? "off" : !open ? "ok" : barAge <= 30 ? "ok" : "warn"} value={barAge == null ? "N/A" : !open ? "Marché fermé" : `Dernière bougie il y a ${Math.max(0, barAge)} min`} />
    <StatusLine label="Filtre actualités ±30 min" level={!newsActive || newsDaysLeft < 0 ? "bad" : newsDaysLeft < 21 ? "warn" : "ok"} value={newsValue} />
    <StatusLine label="Heure serveur FTMO" level={daysLeft < 0 ? "bad" : daysLeft < 21 ? "warn" : "ok"} value={daysLeft < 0 ? "Période dépassée : moteur arrêté" : `Calendrier valable encore ${daysLeft} j`} />
    <StatusLine label="LIVE" level="ok" value="Désactivé · aucun ordre réel" />
  </Panel>;
}

export function PerformancePanel() {
  const m = useGoldMetrics();
  return <Panel title="Performance PAPER" icon={BarChart3}>
    <Row label="Aujourd’hui" value={money(m?.pnlToday ?? null, true)} tone={toneOf(m?.pnlToday)} />
    <Row label="Cette semaine" value={money(m?.pnlWeek ?? null, true)} tone={toneOf(m?.pnlWeek)} />
    <Row label="Ce mois" value={money(m?.pnlMonth ?? null, true)} tone={toneOf(m?.pnlMonth)} />
    <div className="mt-2 flex items-center justify-between rounded-xl bg-emerald-500/10 px-3 py-2 text-sm">
      <span className="font-semibold text-white">Total</span>
      <span className={`font-semibold tabular-nums ${m && m.pnlTotal < 0 ? "text-rose-400" : "text-emerald-400"}`}>{money(m?.pnlTotal ?? null, true)} <span className="text-xs">({pct(m?.pnlTotalPct ?? null, 2, true)})</span></span>
    </div>
  </Panel>;
}

export function StrategyStats() {
  const m = useGoldMetrics();
  return <Panel title="Stats de la stratégie" icon={PieChart}>
    <Row label="Profit factor" value={m?.profitFactor == null ? "—" : m.profitFactor.toFixed(2)} />
    <Row label="Gain moyen" value={m?.avgWin == null ? "—" : money(m.avgWin, true)} tone="up" />
    <Row label="Perte moyenne" value={m?.avgLoss == null ? "—" : money(m.avgLoss)} tone="down" />
    <Row label="Ratio gain/perte" value={m?.payoff == null ? "—" : m.payoff.toFixed(2)} />
    <Row label="Gagnants / perdants / neutres" value={m ? `${m.wins} / ${m.losses} / ${m.neutral}` : "—"} />
  </Panel>;
}

export type PositionView = { symbol: string; last: number | null; contract: number; fx: number | null; expiry: number };
export const viewOf = (state: GoldM15State, p: GoldM15State["positions"][number]): PositionView =>
  (p as { view?: PositionView }).view ?? { symbol: state.rules.symbol, last: state.lastPrice?.price ?? null, contract: state.rules.reference.contractSize, fx: state.fx?.rate ?? null, expiry: state.rules.reference.expiryBars };

export function floating(state: GoldM15State, p: GoldM15State["positions"][number]) {
  const v = viewOf(state, p);
  if (v.last == null || !v.fx) return null;
  return (v.last - p.entry) * p.side * v.contract * p.lots / v.fx;
}

export function PositionsList() {
  const { gold } = useCloud();
  const positions = gold?.positions ?? [];
  return <Panel title={`Positions ouvertes (${positions.length})`} icon={Layers}>
    {!positions.length ? <Empty icon={Layers} title="Aucune position ouverte" text="Le bot est en surveillance et attend une opportunité conforme à la stratégie." /> :
      <div className="space-y-2">{positions.map(p => {
        const live = gold ? floating(gold, p) : null;
        return <div key={p.id} className="rounded-xl border border-white/5 bg-black/20 p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-white">{gold ? viewOf(gold, p).symbol : ""} <Pill tone={p.side === 1 ? "green" : "red"}>{p.side === 1 ? "BUY" : "SELL"}</Pill></span>
            <span className={`font-semibold tabular-nums ${live == null ? "text-violet-100/60" : live >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{live == null ? "N/A" : money(live, true)}</span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-violet-100/70 sm:grid-cols-6">
            <span>Entrée<br /><b className="text-white tabular-nums">{price(p.entry)}</b></span>
            <span>SL<br /><b className="text-rose-300 tabular-nums">{price(p.sl)}</b></span>
            <span>TP<br /><b className="text-emerald-300 tabular-nums">{price(p.tp)}</b></span>
            <span>Volume<br /><b className="text-white">{p.lots} lot</b></span>
            <span>Risque<br /><b className="text-white">{money(p.riskEUR)}</b></span>
            <span>Durée<br /><b className="text-white">{p.barsHeld}/{gold ? viewOf(gold, p).expiry : "—"} M15</b></span>
          </div>
          <p className="mt-2 text-[11px] text-violet-200/50">Ouverte le {dateTime(p.entryTime)} · P&L latent estimé hors frais</p>
        </div>;
      })}</div>}
  </Panel>;
}

export function TradesList({ limit }: { limit?: number }) {
  const { gold } = useCloud();
  const trades = [...(gold?.trades ?? [])].reverse().slice(0, limit ?? undefined);
  return <Panel title={`Historique des trades (${gold?.trades.length ?? 0})`} icon={History}>
    {!trades.length ? <Empty icon={History} title="Aucun trade pour le moment" text="Les trades clôturés apparaîtront ici." /> :
      <div className="divide-y divide-white/5">{trades.map(t => <div key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
        <div className="min-w-0">
          <p className="font-medium text-white">{t.side === 1 ? "BUY" : "SELL"} · {price(t.entry)} → {price(t.exit)}</p>
          <p className="truncate text-[11px] text-violet-200/60">{dateTime(t.exitTime)} · {exitLabels[t.reason]} · {t.lots} lot · {t.r >= 0 ? "+" : ""}{t.r.toFixed(2)} R</p>
        </div>
        <span className={`shrink-0 font-semibold tabular-nums ${t.pnlEUR >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{money(t.pnlEUR, true)}</span>
      </div>)}</div>}
  </Panel>;
}

/** Calendrier de suivi : gain / perte et nombre de trades par jour, total par semaine et par mois (heure de Paris). */
export function MonthCalendar({ defaultScope = "account" }: { defaultScope?: "all" | "account" }) {
  const account = useGoldMetrics();
  const { slot } = useCloud();
  const { data: overview } = useOverview();
  // « Toutes les stratégies » (Or M15, Or H1, EUR/USD H4, 3 ranges, même total que le Bilan) ou le seul compte affiché.
  const [scope, setScope] = useState<"all" | "account">(defaultScope);
  const tier = tierOfSlot(slot);
  const m = useMemo(() => {
    if (scope === "account") return account;
    // « Mon compte » : le compte de référence (Tout-en-un 80k), comme le reste de l'accueil.
    const days = overview?.reference?.days;
    if (!days) return null;
    const now = Date.now(), today = parisDay(now).key, weekStart = parisWeekStart(now);
    const byDay = new Map<string, number>(), countByDay = new Map<string, number>();
    let pnlToday = 0, pnlWeek = 0;
    for (const [k, d] of Object.entries(days)) {
      byDay.set(k, d.pnl); countByDay.set(k, d.n);
      if (k === today) pnlToday += d.pnl;
      if (k >= weekStart && k <= today) pnlWeek += d.pnl;
    }
    return { byDay, countByDay, pnlToday, pnlWeek, winsByDay: null as Map<string, number> | null };
  }, [scope, account, overview, tier]);
  const todayParis = parisDay(Date.now());
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [ty, tm] = todayParis.key.split("-").map(Number);
  const ref = new Date(Date.UTC(ty, tm - 1 + offset, 1));
  const year = ref.getUTCFullYear(), month = ref.getUTCMonth();
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (ref.getUTCDay() + 6) % 7;
  const label = ref.toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  const keyOf = (d: number) => `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const pnlOf = (k: string) => m?.byDay.get(k);
  const countOf = (k: string) => m?.countByDay.get(k) ?? 0;

  const cells: (number | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));

  let monthPnl = 0, monthTrades = 0, greenDays = 0, redDays = 0;
  for (let d = 1; d <= days; d++) {
    const k = keyOf(d), p = pnlOf(k);
    if (p == null) continue;
    monthPnl += p; monthTrades += countOf(k);
    if (p > 0) greenDays++; else if (p < 0) redDays++;
  }
  const isCurrent = offset === 0;
  const tone = (p: number | null | undefined) => p == null || p === 0 ? "text-violet-100" : p > 0 ? "text-emerald-400" : "text-rose-400";
  const sel = selected && selected.startsWith(keyOf(1).slice(0, 7)) ? selected : null;
  const selDate = sel ? new Date(`${sel}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "";

  return <Panel title={scope === "all" ? "Calendrier · Tout-en-un 80k" : `Calendrier · ${slotTitle(slot)}`} icon={CalendarDays} action={<div className="flex items-center gap-1 text-xs">
    <button onClick={() => { setOffset(o => o - 1); setSelected(null); }} className="min-h-9 min-w-9 rounded-lg text-violet-200 hover:bg-white/5" aria-label="Mois précédent">‹</button>
    <span className="min-w-24 text-center capitalize text-violet-100">{label}</span>
    <button disabled={isCurrent} onClick={() => { setOffset(o => Math.min(0, o + 1)); setSelected(null); }} className="min-h-9 min-w-9 rounded-lg text-violet-200 hover:bg-white/5 disabled:opacity-30" aria-label="Mois suivant">›</button>
  </div>}>
    <div role="tablist" aria-label="Comptes du calendrier" className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-violet-500/15 bg-black/20 p-0.5 text-xs">
      {([["all", "Mon compte (Tout-en-un 80k)"], ["account", "Compte affiché"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={scope === k} onClick={() => setScope(k)}
        className={`min-h-9 rounded-lg font-medium transition ${scope === k ? "bg-violet-600/60 text-white" : "text-violet-200/70 hover:text-white"}`}>{l}</button>)}
    </div>
    <div className="grid grid-cols-3 gap-2 text-center">
      {(isCurrent ? [
        ["Aujourd’hui", m?.pnlToday ?? 0, countOf(todayParis.key)],
        ["Cette semaine", m?.pnlWeek ?? 0, null],
        ["Ce mois", monthPnl, monthTrades],
      ] as const : [
        ["Mois", monthPnl, monthTrades],
        ["Jours gagnants", null, greenDays],
        ["Jours perdants", null, redDays],
      ] as const).map(([title, value, count]) => <div key={title} className="rounded-xl border border-white/5 bg-black/20 px-2 py-2.5">
        <p className="text-[10px] uppercase tracking-wide text-violet-200/60">{title}</p>
        {value != null && <p className={`mt-1 text-sm font-semibold tabular-nums ${tone(value)}`}>{money(value, true)}</p>}
        {count != null && <p className={value != null ? "text-[10px] text-violet-200/60" : "mt-1 text-sm font-semibold text-violet-100"}>{value != null ? `${count} trade${count > 1 ? "s" : ""}` : count}</p>}
      </div>)}
    </div>

    <div className="mt-4 grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.25fr)] gap-1 text-center text-[10px] text-violet-200/50">
      {["L", "M", "M", "J", "V", "S", "D", "Sem."].map((d, i) => <span key={i}>{d}</span>)}
    </div>
    <div className="mt-1 space-y-1">
      {weeks.map((week, w) => {
        const weekKeys = week.filter((d): d is number => d != null).map(keyOf);
        const wPnl = weekKeys.reduce((a, k) => a + (pnlOf(k) ?? 0), 0);
        const wCount = weekKeys.reduce((a, k) => a + countOf(k), 0);
        return <div key={w} className="grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.25fr)] gap-1">
          {week.map((d, i) => {
            if (d == null) return <span key={i} />;
            const k = keyOf(d), p = pnlOf(k), n = countOf(k);
            const bg = p == null ? "bg-white/[0.03]" : p > 0 ? "bg-emerald-500/20" : p < 0 ? "bg-rose-500/20" : "bg-white/10";
            return <button key={i} onClick={() => setSelected(k)} aria-label={`${d} : ${p == null ? "aucun trade" : `${money(p, true)}, ${n} trade${n > 1 ? "s" : ""}`}`}
              className={`flex min-h-14 flex-col items-center justify-center rounded-lg px-0.5 ${bg} ${k === todayParis.key ? "ring-1 ring-violet-400" : ""} ${k === sel ? "outline outline-1 outline-white/60" : ""}`}>
              <span className={`text-[11px] ${p == null ? "text-violet-100/40" : "text-violet-50"}`}>{d}</span>
              {p != null && <span className={`text-[9px] font-semibold leading-tight tabular-nums ${tone(p)}`}>{p > 0 ? "+" : ""}{Math.round(p)}€</span>}
              {n > 0 && <span className="text-[8px] leading-tight text-violet-200/70">{n} tr.</span>}
            </button>;
          })}
          <div className="flex min-h-14 flex-col items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/10 px-0.5">
            <span className={`text-[10px] font-semibold tabular-nums ${wCount ? tone(wPnl) : "text-violet-100/40"}`}>{wCount ? `${wPnl > 0 ? "+" : ""}${Math.round(wPnl)}€` : "—"}</span>
            {wCount > 0 && <span className="text-[8px] text-violet-200/70">{wCount} tr.</span>}
          </div>
        </div>;
      })}
    </div>

    <div className="mt-3 rounded-xl bg-black/20 px-3 py-2.5 text-xs">
      {sel ? <div className="flex items-center justify-between gap-3">
        <span className="capitalize text-violet-100">{selDate}</span>
        <span className="text-right">{pnlOf(sel) == null ? <span className="text-violet-200/60">Aucun trade</span> : <>
          <span className={`font-semibold tabular-nums ${tone(pnlOf(sel))}`}>{money(pnlOf(sel) ?? 0, true)}</span>
          <span className="ml-2 text-violet-200/60">{countOf(sel)} trade{countOf(sel) > 1 ? "s" : ""}{m?.winsByDay ? ` · ${m.winsByDay.get(sel) ?? 0} gagnant${(m.winsByDay.get(sel) ?? 0) > 1 ? "s" : ""}` : ""}</span>
        </>}</span>
      </div> : <span className="text-violet-200/60">Touchez un jour pour voir le détail. Trades clôturés, heure de Paris{scope === "all" ? " · se met à jour chaque minute" : ""}.</span>}
    </div>
  </Panel>;
}

/** Taille de compte : fixée à 80k depuis le 18/12/2026 (taille du challenge visé). Les comptes 20k / 40k
 *  continuent de tourner en PAPER mais ne sont plus affichés ; un ancien choix 20k / 40k est ramené à 80k. */
export function SizePicker({ tier, onPick }: { tier: Tier; onPick: (t: Tier) => void }) {
  useEffect(() => { if (tier !== 80000) onPick(80000); }, [tier, onPick]);
  return null;
}

/** Choix du compte affiché : une stratégie (même taille partout), puis la paire pour le range asiatique. */
export function AccountSwitcher() {
  const { slot, setSlot, accounts } = useCloud();
  const nav = navOf(slot), tier = tierOfSlot(slot);
  const summary = (s: ViewSlot) => isComboSlot(s) ? comboSummary(s, accounts) : accounts.find(item => item.slot === s);
  const pnlOf = (slots: ViewSlot[]) => slots.reduce<number | null>((sum, s) => { const a = summary(s); return a?.configured && a.equity != null ? (sum ?? 0) + a.equity - a.capital : sum; }, null);
  const tone = (v: number | null) => v == null ? "text-violet-200/50" : v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-violet-200/70";
  return <div className="space-y-2">
    <div className="flex items-center gap-2">
      <div role="tablist" aria-label="Stratégie" className="-mx-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {NAV.map(d => {
          const on = nav?.def.key === d.key, slots = d.slots[tier];
          const running = slots.some(s => summary(s)?.running), pnl = pnlOf(slots);
          return <button key={d.key} role="tab" aria-selected={on} onClick={() => setSlot(slotFor(d.key, tier, on ? nav!.index : 0))}
            className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${on ? "border-violet-400 bg-violet-600/40 text-white" : "border-violet-500/20 bg-[#15102a]/90 text-violet-100/70 hover:border-violet-400/40"}`}>
            {running && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-label="en marche" />}{d.label}
            {pnl != null && pnl !== 0 && <span className={`tabular-nums ${tone(pnl)}`}>{money(pnl, true)}</span>}
          </button>;
        })}
      </div>
      <SizePicker tier={tier} onPick={t => setSlot(nav ? slotFor(nav.def.key, t, nav.index) : slotFor("gold-m15", t))} />
    </div>
    {nav?.def.pairs && <div role="tablist" aria-label="Paire du range asiatique" className="grid grid-cols-3 gap-1.5">
      {nav.def.pairs.map((pair, i) => {
        const s = nav.def.slots[tier][i], a = summary(s), pnl = pnlOf([s]), on = i === nav.index;
        return <button key={pair} role="tab" aria-selected={on} onClick={() => setSlot(s)}
          className={`min-h-10 rounded-xl border px-1 py-1 text-center transition ${on ? "border-violet-400 bg-violet-600/30" : "border-violet-500/15 bg-[#15102a]/90 hover:border-violet-400/40"}`}>
          <span className="flex items-center justify-center gap-1 text-xs font-semibold text-white">{a?.running && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}{pair}</span>
          <span className={`block text-[10px] tabular-nums ${tone(pnl)}`}>{!a ? "…" : !a.configured ? "À créer" : money(pnl ?? 0, true)}</span>
        </button>;
      })}
    </div>}
  </div>;
}

/** Création du compte, démarrage et pause du moteur (PAPER uniquement). */
export function EngineControl() {
  const { snapshot, gold, busy, createAccount, setRunning, slot: viewSlot, accounts } = useCloud();
  const [capital, setCapital] = useState<number>(20000);
  if (isComboSlot(viewSlot)) {
    const subs = COMBO_SLOTS[viewSlot].map(s => ({ s, a: accounts.find(x => x.slot === s) }));
    const missing = subs.filter(x => !x.a?.configured).length, running = subs.filter(x => x.a?.running).length;
    const mix = viewSlot.startsWith("combo-mix"), mixCap = GOLD_SLOT_CAPITAL[COMBO_SLOTS[viewSlot][0]];
    return <Panel title={COMBO_LABEL[viewSlot]} icon={Wallet}>
      <p className="text-sm text-violet-100/70">{mix
        ? `Un seul capital de ${money(mixCap)} qui fait tourner toutes les stratégies à 0,25 % chacune : or M15, or cassure H1, EUR/USD H4 et cassure du range asiatique sur USD/JPY, GBP/USD et EUR/USD. Les règles FTMO s’appliquent au total : si une limite est dépassée, tous les sous-comptes passent en pause.`
        : `Compte combiné : il additionne en temps réel le compte or ${GOLD_SLOT_LABEL[COMBO_SLOTS[viewSlot][0]]} (0,5 %) et le compte EUR/USD H4 de même taille, comme un seul capital. L’arrêt automatique FTMO reste celui de chaque compte.`}</p>
      <ul className="mt-3 grid grid-cols-1 gap-1 text-xs text-violet-100/70 sm:grid-cols-2">
        {subs.map(({ s, a }) => <li key={s} className="flex items-center gap-1.5">{a?.running ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> : <span className="h-1.5 w-1.5 rounded-full bg-violet-400/30" />}{GOLD_SLOT_LABEL[s]}{!a?.configured && <span className="text-violet-200/50">· à créer</span>}</li>)}
      </ul>
      <div className="mt-4 flex flex-wrap gap-3">
        {missing > 0 && <button disabled={busy} onClick={() => void createAccount(GOLD_SLOT_CAPITAL[COMBO_SLOTS[viewSlot][0]])} className="min-h-11 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">Créer les {missing} sous-comptes (moteurs arrêtés)</button>}
        {missing === 0 && running < subs.length && <button disabled={busy} onClick={() => void setRunning(true)} className="flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"><Play size={16} />Tout démarrer</button>}
        {running > 0 && <button disabled={busy} onClick={() => void setRunning(false)} className="flex min-h-11 items-center gap-2 rounded-xl border border-violet-400/40 px-5 text-sm font-semibold text-violet-100 hover:bg-white/5 disabled:opacity-50"><Pause size={16} />Tout mettre en pause</button>}
      </div>
      <p className="mt-2 text-[11px] text-violet-200/50">PAPER uniquement · LIVE OFF · aucun ordre réel.</p>
    </Panel>;
  }
  const slot = viewSlot;
  if (!snapshot) return <Panel title="Moteur PAPER" icon={Play}><p className="text-sm text-violet-100/70">Chargement du compte…</p></Panel>;
  if (!snapshot.configured) return <Panel title={`Créer le compte PAPER ${GOLD_SLOT_LABEL[slot]}`} icon={Wallet}>
    <p className="text-sm text-violet-100/70">{slot === "usdchf-ema-h4" ? "Compte d’essai séparé (hors Tout-en-un) : USD/CHF, croisement des EMA 20 et 50 en H4, stop 1,5 × ATR14 H4, objectif 4R, risque 0,25 % de 80 000 €. Il ne change rien au compte 80k suivi pour FTMO." : slot === "usdchf-bb-h4" ? "Compte d’essai séparé (hors Tout-en-un) : USD/CHF, rebond sur les bandes de Bollinger H4 (50 bougies, ± 2,5 écarts-types), stop 1 × ATR14 H4, objectif 2R, risque 0,25 % de 80 000 €. Il ne change rien au compte 80k suivi pour FTMO." : slot === "usdcad-h4" ? "Compte d’essai séparé (hors Tout-en-un) : USD/CAD, cassure du canal de régression H4 (75 bougies, ± 2 écarts-types), stop 1,5 × ATR14 H4, objectif 2R, risque 0,25 % de 80 000 €, 2 positions maximum. Il ne change rien au compte 80k suivi pour FTMO." : slot.startsWith("asia-") ? "Compte d’essai forex : cassure du range asiatique (00:00–07:00 UTC), entrées 07:00–09:00 UTC, stop de l’autre côté du range, objectif 4R, risque 0,5 % par trade." : slot.startsWith("xau-h1") ? "Compte d’essai or : cassure Donchian H1 (20 bougies) dans le sens de l’EMA 200, stop 1,5 × ATR14 H1, objectif 4R, risque 0,5 % par trade, 2 positions maximum." : slot.startsWith("eurusd-h4") ? "Compte d’essai EUR/USD : repli dans la tendance H4, stop 2,5 × ATR14 H4, objectif 3R, risque 0,5 % par trade, 2 positions maximum." : `Stratégie de référence GOLD M15 figée : TP 2,5R, SL 2,5 × ATR14, risque ${String(GOLD_SLOT_RISK[slot]).replace(".", ",")} % par trade, expiration 32 bougies, 2 positions maximum.`} Le moteur reste arrêté après la création.</p>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      {slot === "main" ? <select value={capital} onChange={e => setCapital(Number(e.target.value))} className="min-h-11 rounded-xl border border-violet-500/30 bg-black/30 px-3 text-white">
        {[20000, 45000].map(v => <option key={v} value={v}>{money(v)}</option>)}
      </select> : <span className="rounded-xl border border-violet-500/30 bg-black/30 px-3 py-2.5 text-sm text-white">Capital {money(GOLD_SLOT_CAPITAL[slot])} · risque {String(GOLD_SLOT_RISK[slot]).replace(".", ",")} %</span>}
      <button disabled={busy} onClick={() => void createAccount(capital)} className="min-h-11 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">Créer le compte (moteur arrêté)</button>
    </div>
  </Panel>;
  if (!gold) return <Panel title="Ancien compte Cloud" icon={CircleAlert}><p className="text-sm text-amber-100">Ce compte utilise l’ancien moteur. Ouvrez la page de migration : <a className="underline" href="/cloud-paper">/cloud-paper</a>.</p></Panel>;
  const failed = !gold.running && ftmoChallenge(gold).breached;
  if (failed) return <Panel title="Moteur PAPER" icon={CircleAlert}>
    <p className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-100">Challenge FTMO échoué : une limite de perte (5 % par jour ou 10 % au total) a été dépassée. Le moteur a été mis en pause automatiquement ; les positions ouvertes restent gérées jusqu’à leur sortie.</p>
    <p className="mt-2 text-[11px] text-violet-200/50">PAPER uniquement · LIVE OFF · aucun ordre réel n’est jamais envoyé.</p>
  </Panel>;
  return <Panel title="Moteur PAPER" icon={gold.running ? Play : Pause}>
    <p className="text-sm text-violet-100/70">{gold.running ? `En marche depuis le ${dateTime(gold.startedAt)}. Une pause bloque les nouvelles entrées ; les positions ouvertes restent gérées jusqu’à leur sortie.` : "Arrêté. Au démarrage, le moteur commence après la dernière bougie clôturée : aucun trade rétroactif."}</p>
    <button disabled={busy} onClick={() => void setRunning(!gold.running)}
      className={`mt-4 flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-50 ${gold.running ? "border border-violet-400/40 bg-transparent text-violet-100 hover:bg-white/5" : "bg-violet-600 text-white hover:bg-violet-500"}`}>
      {gold.running ? <><Pause size={16} />Mettre en pause les nouvelles entrées</> : <><Play size={16} />Démarrer le moteur PAPER</>}
    </button>
    <p className="mt-2 text-[11px] text-violet-200/50">PAPER uniquement · LIVE OFF · aucun ordre réel n’est jamais envoyé.</p>
  </Panel>;
}
