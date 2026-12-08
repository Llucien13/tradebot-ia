import type { GoldM15State, GoldTrade } from "@/lib/paper/gold-m15-model";

// Statistiques affichées dans Monitoring PRO, calculées uniquement à partir de l'état réel du compte.

const parisParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" });

export function parisDay(time: number) {
  const parts = Object.fromEntries(parisParts.formatToParts(new Date(time)).map(p => [p.type, p.value]));
  return { key: `${parts.year}-${parts.month}-${parts.day}`, month: `${parts.year}-${parts.month}`, weekday: parts.weekday as string };
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Lundi (heure de Paris) de la semaine contenant `time`, au format AAAA-MM-JJ. */
export function parisWeekStart(time: number) {
  const { key, weekday } = parisDay(time);
  const back = WEEKDAYS.indexOf(weekday);
  const [y, m, d] = key.split("-").map(Number);
  const monday = new Date(Date.UTC(y, m - 1, d - Math.max(0, back)));
  return monday.toISOString().slice(0, 10);
}

export interface GoldMetrics {
  initialCapital: number;
  balance: number;
  equity: number;
  pnlTotal: number;
  pnlTotalPct: number;
  realized: number;
  floating: number;
  openPositions: number;
  closedTrades: number;
  winRate: number | null;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  payoff: number | null;
  maxDrawdownPct: number;
  wins: number;
  losses: number;
  neutral: number;
  pnlToday: number;
  pnlWeek: number;
  pnlMonth: number;
  byDay: Map<string, number>;
  /** Nombre de trades clôturés par jour (heure de Paris). */
  countByDay: Map<string, number>;
  /** Trades gagnants par jour (heure de Paris). */
  winsByDay: Map<string, number>;
}

export function goldMetrics(state: GoldM15State, now = Date.now()): GoldMetrics {
  const initialCapital = state.account.initialCapital;
  const trades = state.trades;
  const winsList = trades.filter(t => t.pnlEUR > 0.005);
  const lossesList = trades.filter(t => t.pnlEUR < -0.005);
  const grossWin = winsList.reduce((s, t) => s + t.pnlEUR, 0);
  const grossLoss = -lossesList.reduce((s, t) => s + t.pnlEUR, 0);
  const last = state.equity[state.equity.length - 1];
  const equity = last?.equity ?? state.balance;

  let peak = -Infinity, maxDD = 0;
  for (const point of state.equity) {
    peak = Math.max(peak, point.equity);
    if (peak > 0) maxDD = Math.max(maxDD, (peak - point.equity) / peak);
  }

  const today = parisDay(now).key, month = parisDay(now).month, week = parisWeekStart(now);
  const byDay = new Map<string, number>();
  const countByDay = new Map<string, number>();
  const winsByDay = new Map<string, number>();
  let pnlToday = 0, pnlWeek = 0, pnlMonth = 0;
  for (const trade of trades) {
    const day = parisDay(trade.exitTime);
    byDay.set(day.key, (byDay.get(day.key) ?? 0) + trade.pnlEUR);
    countByDay.set(day.key, (countByDay.get(day.key) ?? 0) + 1);
    if (trade.pnlEUR > 0) winsByDay.set(day.key, (winsByDay.get(day.key) ?? 0) + 1);
    if (day.key === today) pnlToday += trade.pnlEUR;
    if (day.month === month) pnlMonth += trade.pnlEUR;
    if (parisWeekStart(trade.exitTime) === week) pnlWeek += trade.pnlEUR;
  }

  const avgWin = winsList.length ? grossWin / winsList.length : null;
  const avgLoss = lossesList.length ? -grossLoss / lossesList.length : null;
  return {
    initialCapital,
    balance: state.balance,
    equity,
    pnlTotal: equity - initialCapital,
    pnlTotalPct: (equity - initialCapital) / initialCapital * 100,
    realized: state.balance - initialCapital,
    floating: equity - state.balance,
    openPositions: state.positions.length,
    closedTrades: trades.length,
    winRate: trades.length ? winsList.length / trades.length * 100 : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    avgWin,
    avgLoss,
    payoff: avgWin != null && avgLoss != null && avgLoss !== 0 ? avgWin / Math.abs(avgLoss) : null,
    maxDrawdownPct: maxDD * 100,
    wins: winsList.length,
    losses: lossesList.length,
    neutral: trades.length - winsList.length - lossesList.length,
    pnlToday, pnlWeek, pnlMonth, byDay, countByDay, winsByDay,
  };
}

export const exitLabels: Record<GoldTrade["reason"], string> = {
  SL: "Stop-loss", SL_GAP: "Stop-loss (gap)", TP: "Take-profit", TP_GAP: "Take-profit (gap)", TIME: "Durée maximale atteinte", WEEKEND_CLOSE: "Clôture week-end",
};

export const money = (value: number | null | undefined, signed = false) => value == null || !Number.isFinite(value)
  ? "N/A"
  : `${signed && value > 0 ? "+" : ""}${new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value)}`;

export const pct = (value: number | null | undefined, digits = 2, signed = false) => value == null || !Number.isFinite(value)
  ? "N/A"
  : `${signed && value > 0 ? "+" : ""}${value.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`;

export const price = (value: number | null | undefined) => value == null || !Number.isFinite(value)
  ? "N/A"
  // Forex (EUR/USD ≈ 1,08) à 5 décimales, USD/JPY (≈ 155) à 3, métaux à 2.
  : value.toLocaleString("fr-FR", Math.abs(value) < 20 ? { minimumFractionDigits: 5, maximumFractionDigits: 5 } : Math.abs(value) < 1000 ? { minimumFractionDigits: 3, maximumFractionDigits: 3 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const dateTime = (value: number | string | null | undefined) => {
  if (value == null) return "N/A";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "N/A" : date.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

/** Heures de cotation approximatives de l'or : du dimanche ~23 h au vendredi ~22 h UTC. */
export function goldMarketOpen(now = Date.now()) {
  const d = new Date(now);
  const day = d.getUTCDay(), hour = d.getUTCHours();
  if (day === 6) return false;
  if (day === 0) return hour >= 23;
  if (day === 5) return hour < 21;
  return true;
}
