import type { CloudAccountSummary, CloudPaperSnapshot } from "@/lib/cloud-paper-api";

type JournalEvent = { occurred_at: string };
import { isGoldM15State, MIX_GROUPS, type GoldM15State, type GoldSlot } from "@/lib/paper/gold-m15-model";

/**
 * Comptes combinés : vues qui additionnent en temps réel plusieurs comptes réels de même capital, comme un seul capital.
 * « Or + EUR/USD » (06/12/2026) : or 0,5 % + EUR/USD H4 ; chaque compte garde son arrêt FTMO propre.
 * « Tout-en-un 80k » (06/12/2026) : 6 sous-comptes de 80 000 € à 0,25 % (or M15, or H1, EUR/USD H4, 3 ranges) ;
 * le serveur applique les règles FTMO au total et met en pause tous les sous-comptes en cas de dépassement.
 */
export const COMBO_SLOTS = {
  "combo-20k": ["main", "eurusd-h4"],
  "combo-40k": ["40k", "eurusd-h4-40k"],
  "combo-80k": ["80k", "eurusd-h4-80k"],
  "combo-mix20": MIX_GROUPS.mix20,
  "combo-mix40": MIX_GROUPS.mix40,
  "combo-mix": MIX_GROUPS.mix,
} as const satisfies Record<string, readonly GoldSlot[]>;
export type ComboSlot = keyof typeof COMBO_SLOTS;
export type ViewSlot = GoldSlot | ComboSlot;
export const isComboSlot = (slot: ViewSlot): slot is ComboSlot => slot in COMBO_SLOTS;
export const COMBO_LABEL: Record<ComboSlot, string> = { "combo-20k": "Or + EUR/USD · 20k", "combo-40k": "Or + EUR/USD · 40k", "combo-80k": "Or + EUR/USD · 80k", "combo-mix20": "Tout-en-un · 20k", "combo-mix40": "Tout-en-un · 40k", "combo-mix": "Tout-en-un · 80k" };

/** Additionne des comptes de même capital : solde = capital + gains de tous, courbe additionnée (dernière valeur connue). */
export function mergeStates(states: GoldM15State[], name = "Compte combiné"): GoldM15State {
  const [first] = states;
  if (states.length === 1) return first;
  const capital = first.account.initialCapital;
  const extra = states.slice(1).reduce((s, st) => s + st.account.initialCapital, 0);
  const points = states.flatMap((st, src) => st.equity.map(p => ({ ...p, src }))).sort((a, b) => a.time - b.time);
  const last: { equity: number; balance: number }[] = states.map(st => ({ equity: st.account.initialCapital, balance: st.account.initialCapital }));
  const equity: GoldM15State["equity"] = [];
  for (const p of points) {
    last[p.src] = p;
    const point = { time: p.time, equity: last.reduce((s, x) => s + x.equity, 0) - extra, balance: last.reduce((s, x) => s + x.balance, 0) - extra };
    if (equity.length && equity[equity.length - 1].time === p.time) equity[equity.length - 1] = point; else equity.push(point);
  }
  return {
    ...first,
    account: { ...first.account, initialCapital: capital },
    rules: { ...first.rules, name },
    running: states.some(st => st.running),
    balance: states.reduce((s, st) => s + st.balance, 0) - extra,
    // Vue combinée : chaque position garde son marché (nom, dernier prix, contrat, conversion) pour un affichage juste.
    positions: states.flatMap(st => st.positions.map(p => ({ ...p, view: { symbol: st.rules.symbol, last: st.lastPrice?.price ?? null, contract: st.rules.reference.contractSize, fx: st.fx?.rate ?? null, expiry: st.rules.reference.expiryBars } }))).sort((a, b) => a.entryTime - b.entryTime),
    trades: states.flatMap(st => st.trades.map(t => ({ ...t, view: { symbol: st.rules.symbol } }))).sort((a, b) => a.exitTime - b.exitTime),
    signals: states.flatMap(st => st.signals).sort((a, b) => a.time - b.time),
    equity: equity.slice(-6000),
  };
}

/** Compatibilité : or + EUR/USD. */
export const mergeGoldStates = (gold: GoldM15State, eur: GoldM15State) => mergeStates([gold, eur], "Or + EUR/USD (compte combiné)");

export function mergeSnapshots(snaps: CloudPaperSnapshot[], name = "Compte combiné"): CloudPaperSnapshot {
  const states = snaps.map(s => s.state && isGoldM15State(s.state) ? s.state : null).filter((s): s is GoldM15State => s !== null);
  return {
    configured: snaps.every(s => s.configured),
    revision: snaps[0].revision,
    running: snaps.every(s => s.running),
    lastCycleAt: snaps[0].lastCycleAt,
    state: states.length ? mergeStates(states, name) : null,
    strategy: snaps[0].strategy,
  };
}

export const mergeJournals = <T extends JournalEvent>(...lists: T[][]) =>
  lists.flat().sort((x, y) => Date.parse(y.occurred_at) - Date.parse(x.occurred_at));

/** Résumé pour le sélecteur : résultat cumulé des comptes. */
export function comboSummary(slot: ComboSlot, accounts: CloudAccountSummary[]): CloudAccountSummary | undefined {
  const subs = COMBO_SLOTS[slot].map(s => accounts.find(a => a.slot === s));
  if (subs.some(a => !a)) return undefined;
  const list = subs as CloudAccountSummary[];
  const configured = list.every(a => a.configured), extra = list.slice(1).reduce((s, a) => s + a.capital, 0);
  return {
    slot: list[0].slot, configured, running: list.every(a => a.running), capital: list[0].capital,
    balance: configured ? list.reduce((s, a) => s + (a.balance ?? a.capital), 0) - extra : null,
    equity: configured ? list.reduce((s, a) => s + (a.equity ?? a.capital), 0) - extra : null,
    trades: list.reduce((s, a) => s + a.trades, 0), positions: list.reduce((s, a) => s + a.positions, 0),
  };
}
