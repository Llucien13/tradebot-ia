import { parisDay } from "./metrics";
import { BACKTEST_DAILY_EUR } from "./backtest-expect";
import { newYorkToUTC, NEWS_EVENTS, type NewsEvent } from "../paper/gold-m15-news";

/**
 * Outils de validation avant le réel (25/12/2026). Lecture seule : rien ici ne change une règle du bot.
 * - risque ouvert : ce qu'on perdrait si tous les stops ouverts étaient touchés, face aux limites FTMO ;
 * - challenges fantômes : un challenge FTMO (phase 1) virtuel démarré chaque lundi sur les vrais trades PAPER ;
 * - probabilité de réussite : tirages au hasard de semaines du backtest (Monte Carlo), avec une marge de sécurité ;
 * - annonces : trades entrés près d'une publication US, pour préparer le re-test de mars sans toucher au bot.
 */

export interface ValTrade { key: string; entryTime: number; exitTime: number; pnl: number; r?: number }

// ---------- Risque ouvert ----------
export interface OpenRisk { atRisk: number; worstDay: number; dayRoom: number; worstTotal: number; totalRoom: number }
/** `risks` : perte de chaque position ouverte si son stop est touché (€, positifs). */
export function openRisk(risks: number[], balance: number, dayStart: number, capital: number): OpenRisk {
  const atRisk = risks.reduce((s, v) => s + Math.max(0, v), 0);
  const worstDay = balance - atRisk - dayStart;
  const worstTotal = balance - atRisk - capital;
  return { atRisk, worstDay, dayRoom: worstDay + capital * 0.05, worstTotal, totalRoom: worstTotal + capital * 0.1 };
}

// ---------- Baisse maximale ----------
export function maxDrawdown(trades: ValTrade[]): number {
  let eq = 0, peak = 0, dd = 0;
  for (const t of [...trades].sort((a, b) => a.exitTime - b.exitTime)) { eq += t.pnl; peak = Math.max(peak, eq); dd = Math.min(dd, eq - peak); }
  return dd;
}

// ---------- Challenges fantômes ----------
export type GhostState = "passed" | "failed" | "running";
export interface Ghost { start: string; state: GhostState; result: number; days: number; endDay: string | null; reason: string }
const addDays = (key: string, n: number) => new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10) + n)).toISOString().slice(0, 10);
const weekday = (key: string) => (new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = lundi

/**
 * Phase 1 du Challenge FTMO 2-Step sur un compte de `capital` : +10 %, au moins 4 jours de trading,
 * perte du jour ≤ 5 %, perte totale ≤ 10 %. Approximation : trades clôturés seulement (FTMO compte aussi le flottant).
 */
export function ghostChallenges(trades: ValTrade[], capital: number, now: number, max = 12): Ghost[] {
  if (!trades.length || capital <= 0) return [];
  const today = parisDay(now).key;
  const first = parisDay(Math.min(...trades.map(t => t.entryTime))).key;
  let monday = addDays(first, -weekday(first));
  const starts: string[] = [];
  while (monday <= today) { starts.push(monday); monday = addDays(monday, 7); }
  const sorted = [...trades].sort((a, b) => a.exitTime - b.exitTime);
  return starts.slice(-max).map(start => {
    const mine = sorted.filter(t => parisDay(t.entryTime).key >= start);
    const day: Record<string, number> = {}, active = new Set<string>();
    let total = 0;
    for (const t of mine) {
      const d = parisDay(t.exitTime).key;
      active.add(parisDay(t.entryTime).key);
      total += t.pnl; day[d] = (day[d] ?? 0) + t.pnl;
      if (day[d] <= -capital * 0.05) return { start, state: "failed" as const, result: total, days: active.size, endDay: d, reason: "Perte du jour au-delà de 5 %" };
      if (total <= -capital * 0.1) return { start, state: "failed" as const, result: total, days: active.size, endDay: d, reason: "Perte totale au-delà de 10 %" };
      if (total >= capital * 0.1 && active.size >= 4) return { start, state: "passed" as const, result: total, days: active.size, endDay: d, reason: "Objectif +10 % atteint" };
    }
    return { start, state: "running" as const, result: total, days: active.size, endDay: null, reason: `${String(Math.round(total / (capital * 0.1) * 100)).replace("-", "−")} % de l'objectif` };
  }).reverse();
}

// ---------- Probabilité de réussite (Monte Carlo) ----------
export interface PassOdds { runs: number; pass: number; within60: number; fail: number; medianDays: number | null; note: string }
function rng(seed: number) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/**
 * Challenge complet (phase 1 +10 %, puis phase 2 +5 %, 4 jours minimum chacune) rejoué en tirant au hasard des blocs
 * de 5 jours ouvrés du backtest. Marge de sécurité : limites ramenées à −4 % par jour et −9 % au total.
 * `start` : résultat déjà acquis en phase 1 (0 pour un challenge neuf).
 */
export function passOdds(start = 0, runs = 2000, series: readonly number[] = BACKTEST_DAILY_EUR, capital = 80_000, seed = 7): PassOdds {
  const rand = rng(seed), block = 5, maxDays = 600, dayLim = -capital * 0.04, totLim = -capital * 0.09;
  let pass = 0, fail = 0, within60 = 0;
  const durations: number[] = [];
  const phase = (from: number, target: number, cursor: { i: number; left: number; days: number }) => {
    let total = from, active = 0;
    for (let d = 0; d < maxDays; d++) {
      if (cursor.left === 0) { cursor.i = Math.floor(rand() * (series.length - block)); cursor.left = block; }
      const v = series[cursor.i++]; cursor.left--; cursor.days++;
      if (v !== 0) active++;
      total += v;
      if (v <= dayLim || total <= totLim) return "fail";
      if (total >= target && active >= 4) return "pass";
    }
    return "timeout";
  };
  for (let k = 0; k < runs; k++) {
    const c = { i: 0, left: 0, days: 0 };
    const p1 = phase(start, capital * 0.1, c);
    if (p1 !== "pass") { if (p1 === "fail") fail++; continue; }
    const p2 = phase(0, capital * 0.05, c);
    if (p2 === "pass") { pass++; durations.push(c.days); if (c.days <= 60) within60++; }
    else if (p2 === "fail") fail++;
  }
  durations.sort((a, b) => a - b);
  return {
    runs, pass: pass / runs, within60: within60 / runs, fail: fail / runs,
    medianDays: durations.length ? durations[Math.floor(durations.length / 2)] : null,
    note: "Tirages au hasard de semaines du backtest 2024-2026, limites resserrées à −4 % par jour et −9 % au total par prudence.",
  };
}

// ---------- Annonces ----------
const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
/** Étiquette d'annonce d'un trade (entrée à ±30 min) : publication officielle, ou heure fixe 8 h 30 / 10 h de New York. */
export function newsTagOf(entryTime: number, events: NewsEvent[] = NEWS_EVENTS): string | null {
  const ev = events.find(e => Math.abs(e.timeUTC - entryTime) <= 30 * 60_000);
  if (ev) return ev.label;
  const date = NY.format(new Date(entryTime));
  for (const hhmm of ["08:30", "10:00"]) if (Math.abs(newYorkToUTC(date, hhmm) - entryTime) <= 30 * 60_000) return `${hhmm.replace(":", " h ")} New York`;
  return null;
}
export interface NewsStats { tag: string; n: number; pnl: number; wins: number }
export function newsStats(trades: ValTrade[]): { tagged: NewsStats[]; other: NewsStats } {
  const by = new Map<string, NewsStats>(), other: NewsStats = { tag: "Autres heures", n: 0, pnl: 0, wins: 0 };
  for (const t of trades) {
    const tag = newsTagOf(t.entryTime);
    const s = tag ? (by.get(tag) ?? by.set(tag, { tag, n: 0, pnl: 0, wins: 0 }).get(tag)!) : other;
    s.n++; s.pnl += t.pnl; if (t.pnl > 0) s.wins++;
  }
  return { tagged: [...by.values()].sort((a, b) => b.n - a.n), other };
}
