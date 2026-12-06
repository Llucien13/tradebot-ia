import type { GoldM15State } from "@/lib/paper/gold-m15-model";
import { parisDay } from "@/lib/pro/metrics";

// Règles FTMO Challenge 2-Step (phase 1), appliquées au compte PAPER en euros.
// Utilisé par l'appli (panneau) et par le serveur (arrêt automatique en cas de dépassement).
export const FTMO_RULES = { profitTargetPct: 10, maxDailyLossPct: 5, maxLossPct: 10, minTradingDays: 4 } as const;

export function ftmoChallenge(state: GoldM15State, now = Date.now()) {
  const initial = state.account.initialCapital;
  const points = state.equity;
  const equity = points[points.length - 1]?.equity ?? state.balance;
  const today = parisDay(now).key;
  let dayStart: number = initial, minToday = equity, minAll = Math.min(initial, equity);
  for (const p of points) {
    minAll = Math.min(minAll, p.equity);
    if (parisDay(p.time).key < today) dayStart = p.equity;
    else minToday = Math.min(minToday, p.equity);
  }
  const target = initial * FTMO_RULES.profitTargetPct / 100;
  const dailyLimit = initial * FTMO_RULES.maxDailyLossPct / 100;
  const totalLimit = initial * FTMO_RULES.maxLossPct / 100;
  const profit = equity - initial;
  const dailyLoss = Math.max(0, dayStart - minToday);
  const totalLoss = Math.max(0, initial - minAll);
  const days = new Set([...state.trades.map(t => parisDay(t.entryTime).key), ...state.positions.map(p => parisDay(p.entryTime).key)]).size;
  const breached = dailyLoss >= dailyLimit || totalLoss >= totalLimit;
  const passed = !breached && profit >= target && days >= FTMO_RULES.minTradingDays;
  return { initial, equity, profit, target, dailyLoss, dailyLimit, totalLoss, totalLimit, days, breached, passed, dayStart };
}
