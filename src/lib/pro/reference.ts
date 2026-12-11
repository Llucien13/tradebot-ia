import { MIX_GROUPS, type GoldM15State, type GoldSlot } from "../paper/gold-m15-model";
import { parisDay } from "./metrics";
import { strategyOfSlot } from "./overview";

/**
 * Compte de référence (11/12/2026) : le Tout-en-un 80k à 0,25 %, configuration visée pour le challenge FTMO.
 * Tous les chiffres de l'accueil viennent de lui, pour qu'ils s'additionnent : résultat par période (encaissé et
 * en cours séparés), progression FTMO, détail par stratégie (somme = total) et derniers trades.
 */
export interface RefPeriod { gained: number; lost: number; net: number; wins: number; losses: number }
export interface RefStrategy { key: string; label: string; today: number; week: number; month: number; total: number; open: number; floating: number }
export interface RefTrade { label: string; symbol: string; side: number; pnl: number; exitTime: number; reason: string }
export interface RefPosition { label: string; slot: GoldSlot; symbol: string; side: number; entry: number; sl: number; tp: number; lots: number; entryTime: number; floating: number | null }
export interface ReferenceSummary {
  name: string; configured: boolean; running: boolean;
  capital: number; balance: number; floating: number; equity: number;
  periods: { today: RefPeriod; week: RefPeriod; month: RefPeriod; total: RefPeriod };
  ftmo: { target: number; dayStart: number; dayResult: number; dayLimit: number; maxLossLimit: number };
  strategies: RefStrategy[];
  positions: RefPosition[];
  trades: RefTrade[];
  days: Record<string, { pnl: number; n: number }>;
}

type States = Partial<Record<GoldSlot, { state: GoldM15State; running: boolean } | null>>;

const mondayKey = (now: number) => {
  const d = new Date(`${parisDay(now).key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

const floatingOf = (st: GoldM15State, p: GoldM15State["positions"][number]) => {
  const last = st.lastPrice?.price ?? null, fx = st.fx?.rate ?? null;
  return last == null || !fx ? null : (last - p.entry) * p.side * st.rules.reference.contractSize * p.lots / fx;
};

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
  const capital = accounts.reduce((s, { a }) => s + a.state.account.initialCapital, 0);
  const balance = accounts.reduce((s, { a }) => s + a.state.balance, 0);
  const positions: RefPosition[] = accounts.flatMap(({ slot, a }) => a.state.positions.map(p => ({
    label: strategyOfSlot(slot)?.def.short ?? slot, slot, symbol: a.state.rules.symbol, side: p.side, entry: p.entry, sl: p.sl, tp: p.tp,
    lots: p.lots, entryTime: p.entryTime, floating: floatingOf(a.state, p),
  }))).sort((x, y) => y.entryTime - x.entryTime);
  const floating = positions.reduce((s, p) => s + (p.floating ?? 0), 0);
  const equity = balance + floating;
  // Début de journée FTMO : solde de départ du jour de chaque sous-compte (sinon le solde actuel).
  const dayStart = accounts.reduce((s, { a }) => s + (a.state.day?.key === today ? a.state.day.startBalance : a.state.balance), 0);
  const strategies: RefStrategy[] = accounts.map(({ slot, a }) => {
    const sum = (keep: (day: string) => boolean) => a.state.trades.filter(t => keep(parisDay(t.exitTime).key)).reduce((s, t) => s + t.pnlEUR, 0);
    return {
      key: strategyOfSlot(slot)?.def.key ?? slot, label: strategyOfSlot(slot)?.def.short ?? slot,
      today: sum(d => d === today), week: sum(d => d >= monday), month: sum(d => d.startsWith(month)),
      total: a.state.balance - a.state.account.initialCapital,
      open: a.state.positions.length, floating: a.state.positions.reduce((s, p) => s + (floatingOf(a.state, p) ?? 0), 0),
    };
  });
  const trades: RefTrade[] = accounts.flatMap(({ slot, a }) => a.state.trades.map(t => ({
    label: strategyOfSlot(slot)?.def.short ?? slot, symbol: a.state.rules.symbol, side: t.side, pnl: t.pnlEUR, exitTime: t.exitTime, reason: t.reason,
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
  };
}
