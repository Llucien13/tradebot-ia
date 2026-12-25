import { MIX_GROUPS, type GoldM15State, type GoldSlot } from "../paper/gold-m15-model";
import { parisDay } from "./metrics";
import { strategyOfSlot } from "./overview";
import { newsOnNewYorkDay } from "../paper/gold-m15-news";
import { isWeekendClosedBar } from "../paper/market-hours";
import { ghostChallenges, maxDrawdown, newsStats, newsTagOf, openRisk, passOdds, type Ghost, type NewsStats, type OpenRisk, type PassOdds, type ValTrade } from "./validation";

/**
 * Compte de référence (11/12/2026) : le Tout-en-un 80k à 0,25 %, configuration visée pour le challenge FTMO.
 * Tous les chiffres de l'accueil viennent de lui, pour qu'ils s'additionnent : résultat par période (encaissé et
 * en cours séparés), progression FTMO, détail par stratégie (somme = total) et derniers trades.
 */
export interface RefPeriod { gained: number; lost: number; net: number; wins: number; losses: number }
export type StatusTone = "green" | "amber" | "gray" | "violet";
export interface RefStatus { text: string; tone: StatusTone }
export interface RefStrategy { key: string; label: string; today: number; week: number; month: number; total: number; open: number; floating: number; wins: number; losses: number; streak: number; rSum: number; status: RefStatus }
export interface RefTrade {
  label: string; symbol: string; side: number; pnl: number; exitTime: number; reason: string;
  /** Détail d'un trade (23/12/2026) : clé de la stratégie, prix, lots, risque engagé et résultat en R. */
  key?: string; entryTime?: number; entry?: number; exit?: number; sl?: number; tp?: number; lots?: number; risk?: number; r?: number; news?: string | null;
}
export interface RefPosition { label: string; slot: GoldSlot; symbol: string; side: number; entry: number; sl: number; tp: number; lots: number; entryTime: number; floating: number | null; risk?: number }
export interface ReferenceSummary {
  name: string; configured: boolean; running: boolean;
  capital: number; balance: number; floating: number; equity: number;
  periods: { today: RefPeriod; week: RefPeriod; month: RefPeriod; total: RefPeriod };
  ftmo: { target: number; dayStart: number; dayResult: number; dayLimit: number; maxLossLimit: number };
  strategies: RefStrategy[];
  positions: RefPosition[];
  trades: RefTrade[];
  days: Record<string, { pnl: number; n: number }>;
  /** Suivi du passage au réel : depuis quand le compte tourne et combien de trades il a faits. */
  readiness: { since: number | null; days: number; trades: number };
  validation: { risk: OpenRisk; maxDD: number; ghosts: Ghost[]; odds: PassOdds; news: { all: { tagged: NewsStats[]; other: NewsStats }; goldM15: { tagged: NewsStats[]; other: NewsStats } } };
}

type States = Partial<Record<GoldSlot, { state: GoldM15State; running: boolean } | null>>;

const mondayKey = (now: number) => {
  const d = new Date(`${parisDay(now).key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

const parisHM = (utc: number) => new Date(utc).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "numeric", minute: "2-digit" }).replace(":", " h ").replace(" h 00", " h");

/** Ce que fait la stratégie en ce moment, en une phrase (« pourquoi rien ne s'ouvre ? »). */
export function statusOf(key: string, st: GoldM15State, running: boolean, now: number): RefStatus {
  if (!running) return { text: "En pause (arrêtée)", tone: "amber" };
  const side = st.positions[0]?.side;
  if (st.positions.length) return { text: `En position : ${side === -1 ? "vente" : "achat"}${st.positions.length > 1 ? ` (${st.positions.length})` : ""}`, tone: "green" };
  const d = new Date(now), dow = d.getUTCDay(), h = d.getUTCHours() + d.getUTCMinutes() / 60;
  const friClose = dow === 5 && h >= 20.75;
  if (isWeekendClosedBar(now) || friClose) return { text: "Marché fermé pour le week-end : reprise dimanche soir", tone: "gray" };
  const news = st.rules.cloudOverlay?.newsDayBlock ? newsOnNewYorkDay(now) : null;
  if (news) return { text: `Pause : jour d’annonce (${news.kind}), pas de nouvelle position aujourd’hui`, tone: "amber" };
  if (key.startsWith("range-")) {
    const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
    const open = day.getTime() + 7 * 3600_000, close = day.getTime() + 9 * 3600_000;
    const triedToday = st.trades.some(t => t.entryTime >= open && t.entryTime < close + 3600_000);
    if (now < open) return { text: `Attend l’ouverture de Londres (cassure entre ${parisHM(open)} et ${parisHM(close)})`, tone: "violet" };
    if (now < close) return { text: "Surveille la cassure du range d’Asie", tone: "violet" };
    return { text: triedToday ? "A déjà tenté sa chance aujourd’hui : reprise demain matin" : "Pas de cassure ce matin : reprise demain matin", tone: "gray" };
  }
  if (key === "gold-h1") return { text: "Attend une cassure du canal (bougies 1 h)", tone: "violet" };
  if (key === "eurusd-h4") return { text: "Attend un repli dans la tendance (bougies 4 h)", tone: "violet" };
  return { text: "Attend un signal", tone: "violet" };
}

const floatingOf = (st: GoldM15State, p: GoldM15State["positions"][number]) => {
  const last = st.lastPrice?.price ?? null, fx = st.fx?.rate ?? null;
  return last == null || !fx ? null : (last - p.entry) * p.side * st.rules.reference.contractSize * p.lots / fx;
};

let freshOdds: PassOdds | null = null;
/** Probabilité pour un challenge neuf : ne dépend que du backtest, calculée une seule fois. */
const FRESH_ODDS = () => freshOdds ?? (freshOdds = passOdds(0));

export function computeReference(states: States, now = Date.now()): ReferenceSummary {
  const slots = MIX_GROUPS.mix as readonly GoldSlot[];
  const accounts = slots.map(slot => ({ slot, a: states[slot] })).filter((x): x is { slot: GoldSlot; a: { state: GoldM15State; running: boolean } } => !!x.a);
  const today = parisDay(now).key, monday = mondayKey(now), month = today.slice(0, 7);
  const period = (keep: (day: string) => boolean): RefPeriod => {
    const p: RefPeriod = { gained: 0, lost: 0, net: 0, wins: 0, losses: 0 };
    for (const { a } of accounts) for (const t of a.state.trades) {
      if (!keep(parisDay(t.exitTime).key)) continue;
      if (t.pnlEUR > 0) { p.gained += t.pnlEUR; p.wins++; } else { p.lost += t.pnlEUR; p.losses++; }
      p.net += t.pnlEUR;
    }
    return p;
  };
  // Un seul compte FTMO de 80 000 € : chaque sous-compte simule la même mise de départ (80 000 €, 0,25 % par trade),
  // donc on additionne leurs gains et pertes, pas leurs capitaux (sinon 6 × 80 000 = 480 000 €, objectif faussé).
  const capital = accounts.length ? Math.max(...accounts.map(({ a }) => a.state.account.initialCapital)) : 0;
  const balance = capital + accounts.reduce((s, { a }) => s + a.state.balance - a.state.account.initialCapital, 0);
  const positions: RefPosition[] = accounts.flatMap(({ slot, a }) => a.state.positions.map(p => ({
    label: strategyOfSlot(slot)?.def.short ?? slot, slot, symbol: a.state.rules.symbol, side: p.side, entry: p.entry, sl: p.sl, tp: p.tp,
    lots: p.lots, entryTime: p.entryTime, floating: floatingOf(a.state, p), risk: p.riskEUR,
  }))).sort((x, y) => y.entryTime - x.entryTime);
  const floating = positions.reduce((s, p) => s + (p.floating ?? 0), 0);
  const equity = balance + floating;
  // Début de journée FTMO : solde de départ du jour de chaque sous-compte (sinon le solde actuel).
  const dayStart = capital + accounts.reduce((s, { a }) => s + (a.state.day?.key === today ? a.state.day.startBalance : a.state.balance) - a.state.account.initialCapital, 0);
  const strategies: RefStrategy[] = accounts.map(({ slot, a }) => {
    const sum = (keep: (day: string) => boolean) => a.state.trades.filter(t => keep(parisDay(t.exitTime).key)).reduce((s, t) => s + t.pnlEUR, 0);
    return {
      key: strategyOfSlot(slot)?.def.key ?? slot, label: strategyOfSlot(slot)?.def.short ?? slot,
      today: sum(d => d === today), week: sum(d => d >= monday), month: sum(d => d.startsWith(month)),
      total: a.state.balance - a.state.account.initialCapital,
      open: a.state.positions.length, floating: a.state.positions.reduce((s, p) => s + (floatingOf(a.state, p) ?? 0), 0),
      ...(() => {
        let wins = 0, losses = 0, streak = 0;
        for (const t of [...a.state.trades].sort((x, y) => x.exitTime - y.exitTime)) { if (t.pnlEUR > 0) { wins++; streak = 0; } else { losses++; streak++; } }
        return { wins, losses, streak, rSum: a.state.trades.reduce((s, t) => s + (Number.isFinite(t.r) ? t.r : 0), 0) };
      })(),
      status: statusOf(strategyOfSlot(slot)?.def.key ?? slot, a.state, a.running, now),
    };
  });
  const trades: RefTrade[] = accounts.flatMap(({ slot, a }) => a.state.trades.map(t => ({
    label: strategyOfSlot(slot)?.def.short ?? slot, symbol: a.state.rules.symbol, side: t.side, pnl: t.pnlEUR, exitTime: t.exitTime, reason: t.reason,
    key: strategyOfSlot(slot)?.def.key ?? slot, entryTime: t.entryTime, entry: t.entry, exit: t.exit, sl: t.sl, tp: t.tp, lots: t.lots, risk: t.riskEUR, r: t.r, news: newsTagOf(t.entryTime),
  }))).sort((x, y) => y.exitTime - x.exitTime).slice(0, 15);
  const days: Record<string, { pnl: number; n: number }> = {};
  for (const { a } of accounts) for (const t of a.state.trades) {
    const k = parisDay(t.exitTime).key, d = days[k] ?? (days[k] = { pnl: 0, n: 0 });
    d.pnl += t.pnlEUR; d.n++;
  }
  return {
    name: "Tout-en-un 80k", configured: accounts.length === slots.length, running: accounts.some(({ a }) => a.running),
    capital, balance, floating, equity,
    periods: { today: period(d => d === today), week: period(d => d >= monday), month: period(d => d.startsWith(month)), total: period(() => true) },
    ftmo: { target: capital * 0.1, dayStart, dayResult: equity - dayStart, dayLimit: -capital * 0.05, maxLossLimit: -capital * 0.1 },
    strategies, positions, trades, days,
    validation: (() => {
      const all: ValTrade[] = accounts.flatMap(({ slot, a }) => a.state.trades.map(t => ({ key: strategyOfSlot(slot)?.def.key ?? slot, entryTime: t.entryTime, exitTime: t.exitTime, pnl: t.pnlEUR, r: t.r })));
      return {
        risk: openRisk(positions.map(p => p.risk ?? 0), balance, dayStart, capital),
        maxDD: maxDrawdown(all),
        ghosts: ghostChallenges(all, capital, now),
        odds: FRESH_ODDS(),
        news: { all: newsStats(all), goldM15: newsStats(all.filter(t => t.key === "gold-m15")) },
      };
    })(),
    readiness: (() => {
      const first = accounts.flatMap(({ a }) => a.state.trades.map(t => t.entryTime));
      const since = first.length ? Math.min(...first) : null;
      return { since, days: since == null ? 0 : Math.floor((now - since) / 86_400_000), trades: accounts.reduce((s, { a }) => s + a.state.trades.length, 0) };
    })(),
  };
}
