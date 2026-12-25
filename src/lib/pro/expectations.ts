import type { OverviewRow } from "@/lib/pro/overview";
import { BACKTEST_STRATEGIES } from "@/lib/pro/backtest-expect";

/**
 * Ce qu'annoncent les tests pour chaque stratégie (replay du moteur de production, 01/02/2024 → 26/11/2026,
 * exports FTMO, compte 20k, coûts inclus ; calcul du 08/12/2026 avec le filtre week-end).
 * Un trade à 0 € ou moins compte comme perdu. Les chiffres ne dépendent pas de la taille du compte.
 */
export interface Expectation { winRate: number; maxStreak: number; perWeek: number; trades: number }

const WEEKS = 147;
const e = (trades: number, winRate: number, maxStreak: number): Expectation => ({ trades, winRate, maxStreak, perWeek: Math.round(trades / WEEKS * 10) / 10 });

export const EXPECTED: Record<string, Expectation> = {
  "gold-m15": e(1005, 43.2, 17),
  "gold-m15-075": e(1005, 43.2, 17),
  "gold-h1": e(885, 37.9, 22),
  "eurusd-h4": e(397, 48.9, 15),
  "range-usdjpy": e(335, 48.4, 6),
  "range-gbpusd": e(507, 45.4, 7),
  "range-eurusd": e(474, 45.6, 9),
};

export type VerdictLevel = "ok" | "warn" | "bad" | "wait";
export interface Verdict { level: VerdictLevel; short: string; text: string }

/** Nombre de trades à partir duquel le taux de réussite commence à vouloir dire quelque chose. */
export const MIN_TRADES = 20;
const pct = (v: number) => `${Math.round(v)} %`;

/** Verdict « est-ce normal ? » d'une stratégie, à partir de ses trades PAPER. */
export function verdictOf(row: Pick<OverviewRow, "key" | "wins" | "losses" | "streak"> & { rSum?: number }): Verdict | null {
  const x = EXPECTED[row.key];
  if (!x) return null;
  const n = row.wins + row.losses;
  if (row.streak > x.maxStreak) return { level: "bad", short: "À surveiller", text: `${row.streak} pertes d’affilée : plus que la pire série des tests (${x.maxStreak}).` };
  if (n === 0) return { level: "wait", short: "En attente", text: `Pas encore de trade. Les tests en donnent environ ${String(x.perWeek).replace(".", ",")} par semaine.` };
  const wr = row.wins / n * 100;
  const longRun = row.streak >= Math.max(3, Math.ceil(x.maxStreak * 0.7));
  if (longRun) return { level: "warn", short: "Série longue", text: `${row.streak} pertes d’affilée : longue, mais déjà vue dans les tests (pire série ${x.maxStreak}).` };
  if (n < MIN_TRADES) return { level: "wait", short: "Trop tôt", text: `${n} trade${n > 1 ? "s" : ""}, ${pct(wr)} gagnés (tests ${pct(x.winRate)}) : trop tôt pour juger, il en faut une vingtaine.` };
  // Écart « anormal » : plus de 2 écarts-types sous le taux des tests.
  const p = x.winRate / 100, low = (p - 2 * Math.sqrt(p * (1 - p) / n)) * 100;
  if (wr < low) return { level: "warn", short: "Sous les tests", text: `${pct(wr)} de trades gagnés contre ${pct(x.winRate)} dans les tests (${n} trades) : en dessous de l’attendu.` };
  // 25/12/2026 : gain moyen par trade (en R) comparé au backtest, plus de 2 écarts-types en dessous = à regarder.
  const b = BACKTEST_STRATEGIES[row.key === "gold-m15-075" ? "gold-m15" : row.key];
  if (b && row.rSum != null) {
    const avg = row.rSum / n, lowR = b.avgR - 2 * b.sdR / Math.sqrt(n), r2 = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
    if (avg < lowR) return { level: "warn", short: "Gain moyen faible", text: `Gain moyen ${r2(avg)} R par trade contre ${r2(b.avgR)} R dans les tests (${n} trades) : en dessous de l’attendu.` };
  }
  return { level: "ok", short: "Normal", text: `${pct(wr)} de trades gagnés contre ${pct(x.winRate)} dans les tests (${n} trades) : conforme.` };
}

const ORDER: VerdictLevel[] = ["bad", "warn", "ok", "wait"];
/** Le plus préoccupant de plusieurs verdicts (pour la ligne « Range asiatique »). */
export function worstVerdict(list: (Verdict | null)[]): Verdict | null {
  const v = list.filter((x): x is Verdict => !!x);
  return v.sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level))[0] ?? null;
}

export const VERDICT_DOT: Record<VerdictLevel, string> = { ok: "bg-emerald-400", warn: "bg-amber-400", bad: "bg-rose-500", wait: "bg-violet-300/40" };
