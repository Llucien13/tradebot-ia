import type { CloudAccountSummary, CloudPaperSnapshot } from "@/lib/cloud-paper-api";

type JournalEvent = { occurred_at: string };
import { isGoldM15State, type GoldM15State, type GoldSlot } from "@/lib/paper/gold-m15-model";

/**
 * Comptes combinés « Or + EUR/USD » (06/12/2026) : vue qui additionne en temps réel un compte or 0,5 %
 * et le compte EUR/USD H4 de même taille, comme un seul capital. Aucun état serveur : les deux comptes
 * réels continuent de tourner séparément (chacun garde ses règles et son arrêt FTMO propre).
 */
export const COMBO_SLOTS = {
  "combo-20k": ["main", "eurusd-h4"],
  "combo-40k": ["40k", "eurusd-h4-40k"],
  "combo-80k": ["80k", "eurusd-h4-80k"],
} as const satisfies Record<string, readonly [GoldSlot, GoldSlot]>;
export type ComboSlot = keyof typeof COMBO_SLOTS;
export type ViewSlot = GoldSlot | ComboSlot;
export const isComboSlot = (slot: ViewSlot): slot is ComboSlot => slot in COMBO_SLOTS;
export const COMBO_LABEL: Record<ComboSlot, string> = { "combo-20k": "Or + EUR/USD · 20k", "combo-40k": "Or + EUR/USD · 40k", "combo-80k": "Or + EUR/USD · 80k" };

/** Additionne deux comptes de même capital : solde = gains des deux sur un seul capital, courbe additionnée. */
export function mergeGoldStates(gold: GoldM15State, eur: GoldM15State): GoldM15State {
  const capital = gold.account.initialCapital, capEur = eur.account.initialCapital;
  const points = [...gold.equity.map(p => ({ ...p, src: 0 })), ...eur.equity.map(p => ({ ...p, src: 1 }))].sort((a, b) => a.time - b.time);
  let lastG: { equity: number; balance: number } = { equity: capital, balance: capital }, lastE: { equity: number; balance: number } = { equity: capEur, balance: capEur };
  const equity: GoldM15State["equity"] = [];
  for (const p of points) {
    if (p.src === 0) lastG = p; else lastE = p;
    const point = { time: p.time, equity: lastG.equity + lastE.equity - capEur, balance: lastG.balance + lastE.balance - capEur };
    if (equity.length && equity[equity.length - 1].time === p.time) equity[equity.length - 1] = point; else equity.push(point);
  }
  return {
    ...gold,
    rules: { ...gold.rules, name: "Or + EUR/USD (compte combiné)" },
    running: gold.running || eur.running,
    balance: gold.balance + eur.balance - capEur,
    positions: [...gold.positions, ...eur.positions].sort((a, b) => a.entryTime - b.entryTime),
    trades: [...gold.trades, ...eur.trades].sort((a, b) => a.exitTime - b.exitTime),
    signals: [...gold.signals, ...eur.signals].sort((a, b) => a.time - b.time),
    equity: equity.slice(-6000),
  };
}

export function mergeSnapshots(gold: CloudPaperSnapshot, eur: CloudPaperSnapshot): CloudPaperSnapshot {
  const g = gold.state && isGoldM15State(gold.state) ? gold.state : null;
  const e = eur.state && isGoldM15State(eur.state) ? eur.state : null;
  return {
    configured: gold.configured && eur.configured,
    revision: gold.revision,
    running: gold.running && eur.running,
    lastCycleAt: gold.lastCycleAt,
    state: g && e ? mergeGoldStates(g, e) : g ?? e,
    strategy: gold.strategy,
  };
}

export const mergeJournals = <T extends JournalEvent>(a: T[], b: T[]) =>
  [...a, ...b].sort((x, y) => Date.parse(y.occurred_at) - Date.parse(x.occurred_at));

/** Résumé pour le sélecteur : résultat cumulé des deux comptes. */
export function comboSummary(slot: ComboSlot, accounts: CloudAccountSummary[]): CloudAccountSummary | undefined {
  const [gs, es] = COMBO_SLOTS[slot];
  const g = accounts.find(a => a.slot === gs), e = accounts.find(a => a.slot === es);
  if (!g || !e) return undefined;
  const configured = g.configured && e.configured;
  return {
    slot: gs, configured, running: g.running && e.running, capital: g.capital,
    balance: configured ? (g.balance ?? g.capital) + (e.balance ?? e.capital) - e.capital : null,
    equity: configured ? (g.equity ?? g.capital) + (e.equity ?? e.capital) - e.capital : null,
    trades: g.trades + e.trades, positions: g.positions + e.positions,
  };
}
