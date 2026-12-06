import type { GoldCandle, GoldSignalSeries } from "./gold-m15-signals";
import { createGoldM15State, type GoldCapital, type GoldM15State } from "./gold-m15-model";

/**
 * Stratégie « repli dans la tendance » (comptes PAPER d'essai, décidée le 06/12/2026 après replay 2024–2026) :
 * tendance EMA50 vs EMA200 sur l'unité de temps longue, la bougie touche l'EMA20 puis clôture du bon côté
 * → entrée à l'ouverture M15 qui suit la clôture de la bougie longue (si elle arrive dans les 6 h),
 * stop = multiple × ATR14 (moyenne simple des true ranges), objectif 3R, expiration 20 bougies longues.
 * Les positions sont ensuite gérées par le moteur GOLD M15 éprouvé (SL/TP intrabougie M15, week-end, FTMO).
 * PAPER uniquement, LIVE OFF.
 */
export type SwingId = "EURUSD_H4";
export interface SwingConfig {
  id: SwingId;
  label: string;
  symbol: "EUR/USD";
  /** Bougies longues reconstruites depuis le H1 Twelve Data (découpage UTC 00/04/08/12/16/20 h décalé de chaque offset). */
  periodMs: number;
  /** Découpages combinés (décision du 06/12/2026) : bougies H4 commençant à 0, 1, 2 et 3 h après la grille UTC. */
  offsetsMs: number[];
  atrMultiplier: number;
  takeProfitR: number;
  /** Expiration en bougies M15 (20 bougies longues). */
  expiryBars: number;
  contractSize: number;
  spreadUSD: number;
  slippageUSDPerSide: number;
  commissionUSDPerLotPerSide: number;
}

const H4 = 4 * 3600_000, M15 = 15 * 60_000;
// L'argent (D1) n'est pas proposé : XAG/USD n'est pas disponible dans l'offre gratuite Twelve Data (vérifié le 06/12/2026).
export const SWING_CONFIGS: Record<SwingId, SwingConfig> = {
  EURUSD_H4: {
    id: "EURUSD_H4", label: "EUR/USD · repli dans la tendance H4", symbol: "EUR/USD", periodMs: H4, offsetsMs: [0, 3600_000, 7200_000, 10800_000],
    atrMultiplier: 2.5, takeProfitR: 3, expiryBars: 20 * 16,
    contractSize: 100_000, spreadUSD: 0.00002, slippageUSDPerSide: 0.00001, commissionUSDPerLotPerSide: 3,
  },
};

/** H1 → H4 alignées sur 00/04/08/12/16/20 h UTC + décalage (bougies partielles conservées, comme pandas.resample). */
export function aggregateToPeriod(bars: GoldCandle[], periodMs: number, offsetMs = 0): GoldCandle[] {
  const out: GoldCandle[] = [];
  for (const b of bars) {
    const t = Math.floor((b.time - offsetMs) / periodMs) * periodMs + offsetMs; const last = out[out.length - 1];
    if (last && last.time === t) { last.high = Math.max(last.high, b.high); last.low = Math.min(last.low, b.low); last.close = b.close; }
    else out.push({ time: t, open: b.open, high: b.high, low: b.low, close: b.close });
  }
  return out;
}

const ema = (values: number[], span: number) => {
  const a = 2 / (span + 1); const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) out[i] = i ? a * values[i] + (1 - a) * out[i - 1] : values[i];
  return out;
};

/** ATR14 en moyenne simple des true ranges (comme le replay pandas). */
const atr14 = (bars: GoldCandle[]) => {
  const tr = bars.map((b, i) => i ? Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close)) : b.high - b.low);
  const out = new Array<number>(bars.length).fill(NaN); let s = 0;
  for (let i = 0; i < bars.length; i++) { s += tr[i]; if (i >= 14) s -= tr[i - 14]; if (i >= 13) out[i] = s / 14; }
  return out;
};

export interface SwingSignal { time: number; side: 1 | -1; dist: number }

/** Signaux sur les bougies longues CLÔTURÉES (time = ouverture de la bougie, UTC). */
export function swingPullbackSignals(htf: GoldCandle[], cfg: SwingConfig, fetchedAt: number): SwingSignal[] {
  const closed = htf.filter(b => b.time + cfg.periodMs <= fetchedAt);
  if (closed.length < 220) return [];
  const c = closed.map(b => b.close), e20 = ema(c, 20), e50 = ema(c, 50), e200 = ema(c, 200), a = atr14(closed);
  const out: SwingSignal[] = [];
  for (let j = 200; j < closed.length; j++) {
    const b = closed[j];
    let side: 0 | 1 | -1 = 0;
    if (e50[j] > e200[j] && b.low <= e20[j] && b.close > e20[j]) side = 1;
    else if (e50[j] < e200[j] && b.high >= e20[j] && b.close < e20[j]) side = -1;
    const dist = cfg.atrMultiplier * a[j];
    if (side && Number.isFinite(dist) && dist > 0) out.push({ time: b.time, side, dist });
  }
  return out;
}

/** Signaux de chaque découpage, dans l'ordre des offsets (le premier découpage a priorité sur une même bougie M15). */
export function swingSignalsAllOffsets(lower: GoldCandle[], cfg: SwingConfig, fetchedAt: number): SwingSignal[][] {
  return cfg.offsetsMs.map(off => swingPullbackSignals(aggregateToPeriod(lower, cfg.periodMs, off), cfg, fetchedAt));
}

/** Place chaque signal sur la première bougie M15 qui suit la clôture longue (≤ 6 h), au format du moteur. */
export function swingSeriesForM15(closedM15: GoldCandle[], signals: SwingSignal[] | SwingSignal[][], cfg: SwingConfig): GoldSignalSeries {
  const go = new Int8Array(closedM15.length), dist = new Float32Array(closedM15.length);
  const groups = (signals.length && Array.isArray(signals[0]) ? signals : [signals]) as SwingSignal[][];
  for (const group of groups) {
    let k = 0;
    for (const s of group) {
      const close = s.time + cfg.periodMs;
      while (k < closedM15.length && closedM15[k].time < close) k++;
      if (k >= closedM15.length) break;
      if (closedM15[k].time - close > 6 * 3600_000 || go[k] !== 0) continue;
      go[k] = s.side; dist[k] = s.dist;
    }
  }
  return { go, dist } as GoldSignalSeries;
}

/** Compte PAPER d'essai : même structure qu'un compte GOLD (affichage, FTMO, notifications), règles du marché. */
export function createSwingState(cfg: SwingConfig, capital: GoldCapital = 20000, createdAt = Date.now()): GoldM15State {
  const state = createGoldM15State(capital, createdAt, null, 0.5);
  const r = state.rules;
  r.name = cfg.label;
  r.symbol = cfg.symbol;
  Object.assign(r.reference, {
    takeProfitR: cfg.takeProfitR, expiryBars: cfg.expiryBars, contractSize: cfg.contractSize,
    spreadUSD: cfg.spreadUSD, slippageUSDPerSide: cfg.slippageUSDPerSide, commissionUSDPerLotPerSide: cfg.commissionUSDPerLotPerSide,
    minStopUSD: 0, maxStopUSD: 1e9,
  });
  // Unités longues : entrée à toute heure (hors week-end et vendredi soir, gérés par le moteur).
  r.cloudOverlay.sessionsUTC = [{ name: "24 h", from: 0, to: 24 }];
  return state;
}

export { M15 as SWING_M15_MS };
