import type { GoldM15State, GoldSlot } from "@/lib/paper/gold-m15-model";
import { parisDay } from "./metrics";

/**
 * Bilan simplifié par stratégie (demande du 08/12/2026 : suivi « brouillon et fouillis »).
 * Une ligne par stratégie, pour une taille de compte (20k, 40k ou 80k) : aujourd'hui, semaine, total, trades gagnés / perdus.
 * Utilisé par le résumé du soir (notification), la page Bilan de l'appli et l'API /api/cloud-paper/overview.
 */
export type Tier = 20000 | 40000 | 80000;
export const TIERS: Tier[] = [20000, 40000, 80000];

export interface StrategyRowDef { key: string; label: string; short: string; slots: Record<Tier, GoldSlot[]>; variant?: boolean }

const one = (a: GoldSlot, b: GoldSlot, c: GoldSlot): Record<Tier, GoldSlot[]> => ({ 20000: [a], 40000: [b], 80000: [c] });
const mixOf = (prefix: string): GoldSlot[] => ["gold", "h1", "eurh4", "usdjpy", "gbpusd", "eurusd"].map(k => `${prefix}-${k}` as GoldSlot);

/** Stratégies principales (additionnables : signaux différents) puis variantes (mêmes signaux ou combinaison). */
export const STRATEGY_ROWS: StrategyRowDef[] = [
  { key: "gold-m15", label: "Or M15 (0,5 %)", short: "Or M15", slots: one("main", "40k", "80k") },
  { key: "gold-h1", label: "Or cassure H1", short: "Or H1", slots: one("xau-h1", "xau-h1-40k", "xau-h1-80k") },
  { key: "eurusd-h4", label: "EUR/USD H4", short: "EUR/USD H4", slots: one("eurusd-h4", "eurusd-h4-40k", "eurusd-h4-80k") },
  { key: "range-eurusd", label: "Range EUR/USD", short: "Range EUR/USD", slots: one("asia-eurusd", "asia-eurusd-40k", "asia-eurusd-80k") },
  { key: "range-usdjpy", label: "Range USD/JPY", short: "Range USD/JPY", slots: one("asia-usdjpy", "asia-usdjpy-40k", "asia-usdjpy-80k") },
  { key: "range-gbpusd", label: "Range GBP/USD", short: "Range GBP/USD", slots: one("asia-gbpusd", "asia-gbpusd-40k", "asia-gbpusd-80k") },
  { key: "gold-m15-075", label: "Or M15 (0,75 %)", short: "Or M15 0,75 %", slots: one("20k-075", "40k-075", "80k-075"), variant: true },
  { key: "mix", label: "Tout-en-un (6 stratégies à 0,25 %)", short: "Tout-en-un", slots: { 20000: mixOf("mix20"), 40000: mixOf("mix40"), 80000: mixOf("mix") }, variant: true },
  // Compte d'essai séparé (26/12/2026) : 80k seulement, hors Tout-en-un, non additionné aux stratégies principales.
  { key: "usdcad-h4", label: "USD/CAD canal H4 (essai 80k, 0,25 %)", short: "USD/CAD H4 essai", slots: { 20000: [], 40000: [], 80000: ["usdcad-h4"] }, variant: true },
  { key: "usdchf-ema-h4", label: "USD/CHF croisement H4 (essai 80k, 0,25 %)", short: "USD/CHF EMA essai", slots: { 20000: [], 40000: [], 80000: ["usdchf-ema-h4"] }, variant: true },
  { key: "usdchf-bb-h4", label: "USD/CHF rebond Bollinger H4 (essai 80k, 0,25 %)", short: "USD/CHF BB essai", slots: { 20000: [], 40000: [], 80000: ["usdchf-bb-h4"] }, variant: true },
];

export interface OverviewRow { key: string; label: string; short: string; variant: boolean; configured: boolean; running: boolean; today: number; week: number; total: number; wins: number; losses: number; open: number; streak: number; maxStreak: number }
export type OverviewSums = Pick<OverviewRow, "today" | "week" | "total" | "wins" | "losses" | "open">;
/** Position ouverte d'une stratégie principale (pour la vue « Ouvert maintenant »). */
export interface OpenPosition { key: string; label: string; slot: GoldSlot; symbol: string; side: number; entry: number; sl: number; tp: number; lots: number; entryTime: number; floating: number | null }
/** Résultat d'un jour (heure de Paris) toutes stratégies principales confondues : pour le calendrier. */
export interface OverviewDay { pnl: number; n: number }
export interface Overview { tier: Tier; rows: OverviewRow[]; total: OverviewSums; positions: OpenPosition[]; days: Record<string, OverviewDay> }

const parisKey = (time: number) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
/** Lundi (Paris) de la semaine de `now`, au format AAAA-MM-JJ. */
function mondayKey(now: number) {
  const key = parisKey(now), d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function computeOverview(states: Partial<Record<GoldSlot, { state: GoldM15State; running: boolean } | null>>, tier: Tier, now = Date.now()): Overview {
  const today = parisKey(now), monday = mondayKey(now);
  const rows: OverviewRow[] = STRATEGY_ROWS.map(def => {
    const accounts = def.slots[tier].map(slot => states[slot]).filter((a): a is { state: GoldM15State; running: boolean } => !!a);
    const trades = accounts.flatMap(a => a.state.trades);
    // Séries de pertes (trade à 0 € ou moins = perdu, comme dans les tests) : en cours et la plus longue.
    let streak = 0, maxStreak = 0;
    for (const t of [...trades].sort((a, b) => a.exitTime - b.exitTime)) { if (t.pnlEUR <= 0) { streak++; maxStreak = Math.max(maxStreak, streak); } else streak = 0; }
    const day = (t: { exitTime: number }) => parisKey(t.exitTime);
    return {
      key: def.key, label: def.label, short: def.short, variant: !!def.variant,
      configured: accounts.length === def.slots[tier].length, running: accounts.some(a => a.running),
      today: trades.filter(t => day(t) === today).reduce((s, t) => s + t.pnlEUR, 0),
      week: trades.filter(t => day(t) >= monday).reduce((s, t) => s + t.pnlEUR, 0),
      total: accounts.reduce((s, a) => s + a.state.balance - a.state.account.initialCapital, 0),
      wins: trades.filter(t => t.pnlEUR > 0).length, losses: trades.filter(t => t.pnlEUR <= 0).length,
      open: accounts.reduce((s, a) => s + a.state.positions.length, 0),
      streak, maxStreak,
    };
  });
  const main = rows.filter(r => !r.variant && r.configured);
  const sum = (k: "today" | "week" | "total" | "wins" | "losses" | "open") => main.reduce((s, r) => s + r[k], 0);
  const positions: OpenPosition[] = STRATEGY_ROWS.filter(d => !d.variant).flatMap(def => def.slots[tier].flatMap(slot => {
    const a = states[slot];
    if (!a) return [];
    const st = a.state, last = st.lastPrice?.price ?? null, fx = st.fx?.rate ?? null;
    return st.positions.map(p => ({
      key: def.key, label: def.short, slot, symbol: st.rules.symbol, side: p.side, entry: p.entry, sl: p.sl, tp: p.tp, lots: p.lots, entryTime: p.entryTime,
      floating: last == null || !fx ? null : (last - p.entry) * p.side * st.rules.reference.contractSize * p.lots / fx,
    }));
  })).sort((a, b) => b.entryTime - a.entryTime);
  const days: Record<string, OverviewDay> = {};
  for (const def of STRATEGY_ROWS.filter(d => !d.variant)) for (const slot of def.slots[tier]) for (const t of states[slot]?.state.trades ?? []) {
    const k = parisDay(t.exitTime).key, d = days[k] ?? (days[k] = { pnl: 0, n: 0 });
    d.pnl += t.pnlEUR; d.n++;
  }
  return { tier, rows, positions, days, total: { today: sum("today"), week: sum("week"), total: sum("total"), wins: sum("wins"), losses: sum("losses"), open: sum("open") } };
}

/** Stratégie d'un compte (pour regrouper les notifications) ; taille du compte. */
export function strategyOfSlot(slot: GoldSlot): { def: StrategyRowDef; tier: Tier; inMix: boolean } | null {
  for (const def of STRATEGY_ROWS) for (const tier of TIERS) if (def.slots[tier].includes(slot)) {
    if (def.key !== "mix") return { def, tier, inMix: false };
    // Sous-compte Tout-en-un : rattaché à la stratégie qu'il fait tourner.
    const kind = slot.split("-")[1];
    const map: Record<string, string> = { gold: "gold-m15", h1: "gold-h1", eurh4: "eurusd-h4", usdjpy: "range-usdjpy", gbpusd: "range-gbpusd", eurusd: "range-eurusd" };
    return { def: STRATEGY_ROWS.find(d => d.key === map[kind])!, tier, inMix: true };
  }
  return null;
}
