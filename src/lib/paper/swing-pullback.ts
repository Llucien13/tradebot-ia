import type { GoldCandle, GoldSignalSeries } from "./gold-m15-signals";
import { withoutWeekendBars } from "./market-hours";
import { createGoldM15State, type GoldCapital, type GoldM15State } from "./gold-m15-model";
import { NEWS_DAY_BLOCK_IDS } from "./gold-m15-news";

/**
 * Stratégie « repli dans la tendance » (comptes PAPER d'essai, décidée le 06/12/2026 après replay 2024–2026) :
 * tendance EMA50 vs EMA200 sur l'unité de temps longue, la bougie touche l'EMA20 puis clôture du bon côté
 * → entrée à l'ouverture M15 qui suit la clôture de la bougie longue (si elle arrive dans les 6 h),
 * stop = multiple × ATR14 (moyenne simple des true ranges), objectif 3R, expiration 20 bougies longues.
 * Les positions sont ensuite gérées par le moteur GOLD M15 éprouvé (SL/TP intrabougie M15, week-end, FTMO).
 * PAPER uniquement, LIVE OFF.
 */
export type SwingId = "EURUSD_H4" | "XAUUSD_DONCH_H1" | "USDCAD_REG_H4" | "USDCHF_EMA_H4" | "USDCHF_BB_H4";
export interface SwingConfig {
  id: SwingId;
  /** pullback = repli dans la tendance (EMA20/50/200) ; donchian = cassure du canal de N bougies dans le sens de l'EMA200 ;
   *  regression = cassure du canal de régression linéaire (N bougies, ± k écarts-types des résidus), sans filtre de tendance ;
   *  emacross = croisement de deux EMA sur clôture ; bbrebound = sortie des bandes de Bollinger puis clôture de retour à l'intérieur. */
  kind: "pullback" | "donchian" | "regression" | "emacross" | "bbrebound";
  label: string;
  symbol: "EUR/USD" | "XAU/USD" | "USD/CAD" | "USD/CHF";
  /** Croisement : périodes des EMA rapide et lente. */
  fastEma?: number;
  slowEma?: number;
  /** Bandes de Bollinger : largeur en écarts-types. */
  bbK?: number;
  /** Canal de régression : largeur en écarts-types des résidus. */
  regressionK?: number;
  /** Cassure Donchian : nombre de bougies du canal (plus haut / plus bas des N bougies précédentes). */
  channelBars?: number;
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
    id: "EURUSD_H4", kind: "pullback", label: "EUR/USD · repli dans la tendance H4", symbol: "EUR/USD", periodMs: H4, offsetsMs: [0, 3600_000, 7200_000, 10800_000],
    atrMultiplier: 2.5, takeProfitR: 3, expiryBars: 20 * 16,
    contractSize: 100_000, spreadUSD: 0.00002, slippageUSDPerSide: 0.00001, commissionUSDPerLotPerSide: 3,
  },
  // Or · cassure Donchian H1 (comptes PAPER d'essai décidés le 06/12/2026 après grille 2024–2026 sur l'export FTMO) :
  // clôture H1 au-delà du plus haut / plus bas des 20 bougies H1 précédentes, dans le sens de l'EMA200 H1,
  // stop 1,5 × ATR14 H1, objectif 4R, expiration 30 h. Bougies H1 reconstruites depuis le XAU/USD M15 déjà téléchargé.
  XAUUSD_DONCH_H1: {
    id: "XAUUSD_DONCH_H1", kind: "donchian", label: "Or · cassure Donchian H1", symbol: "XAU/USD", periodMs: 3600_000, offsetsMs: [0],
    channelBars: 20, atrMultiplier: 1.5, takeProfitR: 4, expiryBars: 30 * 4,
    contractSize: 100, spreadUSD: 0.30, slippageUSDPerSide: 0.05, commissionUSDPerLotPerSide: 3,
  },
  // Compte d'essai du 26/12/2026 (doc 16) : canal de régression H4 de 75 bougies, ± 2 écarts-types, stop 1,5 ATR14, objectif 2R.
  // Frais en dollars canadiens (devise de cotation) : spread 0,3 pip, glissement 0,1 pip par côté, commission 3 $ US ≈ 4,1 CAD par lot et par côté.
  USDCAD_REG_H4: {
    id: "USDCAD_REG_H4", kind: "regression", label: "USD/CAD · canal de régression H4", symbol: "USD/CAD", periodMs: H4, offsetsMs: [0],
    channelBars: 75, regressionK: 2, atrMultiplier: 1.5, takeProfitR: 2, expiryBars: 30 * 16,
    contractSize: 100_000, spreadUSD: 0.00003, slippageUSDPerSide: 0.00001, commissionUSDPerLotPerSide: 4.1,
  },
  // Comptes d'essai du 26/12/2026 (doc 17) : USD/CHF. Frais en francs suisses : spread 0,3 pip, glissement 0,1 pip par côté,
  // commission 3 $ US ≈ 2,4 CHF par lot et par côté.
  USDCHF_EMA_H4: {
    id: "USDCHF_EMA_H4", kind: "emacross", label: "USD/CHF · croisement EMA 20/50 H4", symbol: "USD/CHF", periodMs: H4, offsetsMs: [0],
    fastEma: 20, slowEma: 50, atrMultiplier: 1.5, takeProfitR: 4, expiryBars: 40 * 16,
    contractSize: 100_000, spreadUSD: 0.00003, slippageUSDPerSide: 0.00001, commissionUSDPerLotPerSide: 2.4,
  },
  USDCHF_BB_H4: {
    id: "USDCHF_BB_H4", kind: "bbrebound", label: "USD/CHF · rebond Bollinger H4", symbol: "USD/CHF", periodMs: H4, offsetsMs: [0],
    channelBars: 50, bbK: 2.5, atrMultiplier: 1, takeProfitR: 2, expiryBars: 10 * 16,
    contractSize: 100_000, spreadUSD: 0.00003, slippageUSDPerSide: 0.00001, commissionUSDPerLotPerSide: 2.4,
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

/** Cassure Donchian sur les bougies longues CLÔTURÉES : clôture au-delà du canal des N bougies précédentes, filtre EMA200. */
export function donchianSignals(htf: GoldCandle[], cfg: SwingConfig, fetchedAt: number): SwingSignal[] {
  const closed = htf.filter(b => b.time + cfg.periodMs <= fetchedAt);
  const n = cfg.channelBars ?? 20;
  if (closed.length < 220) return [];
  const c = closed.map(b => b.close), e200 = ema(c, 200), a = atr14(closed);
  const out: SwingSignal[] = [];
  for (let j = Math.max(n, 200); j < closed.length; j++) {
    let hh = -Infinity, ll = Infinity;
    for (let k = j - n; k < j; k++) { hh = Math.max(hh, closed[k].high); ll = Math.min(ll, closed[k].low); }
    const b = closed[j];
    const side: 0 | 1 | -1 = b.close > hh && b.close > e200[j] ? 1 : b.close < ll && b.close < e200[j] ? -1 : 0;
    const dist = cfg.atrMultiplier * a[j];
    if (side && Number.isFinite(dist) && dist > 0) out.push({ time: b.time, side, dist });
  }
  return out;
}

/**
 * Cassure du canal de régression linéaire sur les bougies longues CLÔTURÉES (26/12/2026) : droite des moindres carrés sur les
 * N dernières clôtures, bandes à ± k écarts-types des résidus ; signal quand la clôture franchit la bande (elle était à l'intérieur
 * à la bougie précédente). Même calcul que le replay de recherche (bt/newstrat80k.mjs).
 */
export function regressionSignals(htf: GoldCandle[], cfg: SwingConfig, fetchedAt: number): SwingSignal[] {
  const closed = htf.filter(b => b.time + cfg.periodMs <= fetchedAt);
  const n = cfg.channelBars ?? 75, k = cfg.regressionK ?? 2;
  if (closed.length < n + 16) return [];
  const c = closed.map(b => b.close), a = atr14(closed);
  const xm = (n - 1) / 2; let sxx = 0; for (let i = 0; i < n; i++) sxx += (i - xm) ** 2;
  const band = (j: number) => {
    let ym = 0; for (let i = 0; i < n; i++) ym += c[j - n + 1 + i]; ym /= n;
    let sxy = 0; for (let i = 0; i < n; i++) sxy += (i - xm) * (c[j - n + 1 + i] - ym);
    const b = sxy / sxx, a0 = ym - b * xm;
    let s1 = 0, s2 = 0; for (let i = 0; i < n; i++) { const r = c[j - n + 1 + i] - (a0 + b * i); s1 += r; s2 += r * r; }
    const sd = Math.sqrt(Math.max(0, s2 / n - (s1 / n) ** 2)), f = a0 + b * (n - 1);
    return { up: f + k * sd, lo: f - k * sd };
  };
  const out: SwingSignal[] = [];
  for (let j = n; j < closed.length; j++) {
    const now = band(j), prev = band(j - 1);
    const side: 0 | 1 | -1 = c[j] > now.up && c[j - 1] <= prev.up ? 1 : c[j] < now.lo && c[j - 1] >= prev.lo ? -1 : 0;
    const dist = cfg.atrMultiplier * a[j];
    if (side && Number.isFinite(dist) && dist > 0) out.push({ time: closed[j].time, side, dist });
  }
  return out;
}

/** Croisement d'EMA sur les bougies longues CLÔTURÉES (26/12/2026) : signal quand l'EMA rapide passe au-dessus (achat) ou au-dessous (vente) de la lente. */
export function emaCrossSignals(htf: GoldCandle[], cfg: SwingConfig, fetchedAt: number): SwingSignal[] {
  const closed = htf.filter(b => b.time + cfg.periodMs <= fetchedAt);
  const f = cfg.fastEma ?? 20, s = cfg.slowEma ?? 50;
  if (closed.length < s * 3) return [];
  const c = closed.map(b => b.close), ef = ema(c, f), es = ema(c, s), a = atr14(closed);
  const out: SwingSignal[] = [];
  // L'EMA lente démarre sur la première clôture : on attend 3 × sa période avant de prendre un croisement.
  for (let j = s * 3; j < closed.length; j++) {
    const x = Math.sign(ef[j] - es[j]), px = Math.sign(ef[j - 1] - es[j - 1]);
    const side = x !== px && x !== 0 ? (x as 1 | -1) : 0;
    const dist = cfg.atrMultiplier * a[j];
    if (side && Number.isFinite(dist) && dist > 0) out.push({ time: closed[j].time, side, dist });
  }
  return out;
}

/** Rebond Bollinger sur les bougies longues CLÔTURÉES (26/12/2026) : clôture précédente hors des bandes (moyenne N ± k écarts-types), clôture actuelle revenue à l'intérieur → contre-sens. */
export function bollingerReboundSignals(htf: GoldCandle[], cfg: SwingConfig, fetchedAt: number): SwingSignal[] {
  const closed = htf.filter(b => b.time + cfg.periodMs <= fetchedAt);
  const n = cfg.channelBars ?? 50, k = cfg.bbK ?? 2.5;
  if (closed.length < n + 16) return [];
  const c = closed.map(b => b.close), a = atr14(closed);
  const band = (j: number) => {
    let m = 0; for (let i = j - n + 1; i <= j; i++) m += c[i]; m /= n;
    let v = 0; for (let i = j - n + 1; i <= j; i++) v += (c[i] - m) ** 2;
    const sd = Math.sqrt(v / n); return { up: m + k * sd, lo: m - k * sd };
  };
  const out: SwingSignal[] = [];
  for (let j = n; j < closed.length; j++) {
    const now = band(j), prev = band(j - 1);
    const side: 0 | 1 | -1 = c[j - 1] < prev.lo && c[j] > now.lo ? 1 : c[j - 1] > prev.up && c[j] < now.up ? -1 : 0;
    const dist = cfg.atrMultiplier * a[j];
    if (side && Number.isFinite(dist) && dist > 0) out.push({ time: closed[j].time, side, dist });
  }
  return out;
}

/** Signaux de chaque découpage, dans l'ordre des offsets (le premier découpage a priorité sur une même bougie M15). */
export function swingSignalsAllOffsets(lower: GoldCandle[], cfg: SwingConfig, fetchedAt: number): SwingSignal[][] {
  const fn = cfg.kind === "donchian" ? donchianSignals : cfg.kind === "regression" ? regressionSignals
    : cfg.kind === "emacross" ? emaCrossSignals : cfg.kind === "bbrebound" ? bollingerReboundSignals : swingPullbackSignals;
  // Bougies plates du week-end (Twelve Data) ignorées : ATR, EMA et canaux identiques aux tests sur exports FTMO.
  const open = withoutWeekendBars(lower);
  return cfg.offsetsMs.map(off => fn(aggregateToPeriod(open, cfg.periodMs, off), cfg, fetchedAt));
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
export function createSwingState(cfg: SwingConfig, capital: GoldCapital = 20000, createdAt = Date.now(), riskPercent = 0.5): GoldM15State {
  const state = createGoldM15State(capital, createdAt, null, riskPercent);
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
  if (NEWS_DAY_BLOCK_IDS.has(cfg.id)) r.cloudOverlay.newsDayBlock = true; // filtre « jour d'annonce » (10/12/2026)
  return state;
}

export { M15 as SWING_M15_MS };
