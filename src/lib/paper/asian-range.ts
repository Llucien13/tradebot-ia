import type { GoldCandle, GoldSignalSeries } from "./gold-m15-signals";
import { createGoldM15State, type GoldCapital, type GoldM15State } from "./gold-m15-model";
import { isWeekendClosedBar, withoutWeekendBars } from "./market-hours";
import { NEWS_DAY_BLOCK_IDS } from "./gold-m15-news";

/**
 * Stratégie « cassure du range asiatique » (comptes PAPER d'essai décidés le 06/12/2026 après grille 2024–2026
 * sur les exports FTMO) : plus haut / plus bas des bougies M15 de 00:00 à 07:00 UTC ; entre 07:00 et 09:00 UTC,
 * première clôture M15 au-delà du range → entrée à l'ouverture de la bougie suivante, stop de l'autre côté du range,
 * objectif 4R, range ≤ 1 × ATR14 journalier de la veille, une seule tentative par jour, expiration 14 h.
 * Les positions sont gérées par le moteur GOLD M15 éprouvé (SL/TP intrabougie, week-end, blocage du jour, FTMO).
 * PAPER uniquement, LIVE OFF.
 */
export type AsiaId = "USDJPY_ASIA" | "GBPUSD_ASIA" | "EURUSD_ASIA";
export type AsiaSymbol = "USD/JPY" | "GBP/USD" | "EUR/USD";
export interface AsiaConfig {
  id: AsiaId;
  label: string;
  symbol: AsiaSymbol;
  /** Fin de la fenêtre d'entrée (heure UTC exclue). */
  endHourUTC: number;
  takeProfitR: number;
  /** Range maximal en multiple de l'ATR14 journalier de la veille (0 = pas de limite). */
  maxRangeAtr: number;
  expiryBars: number;
  contractSize: number;
  /** Frais exprimés dans la devise de cotation (JPY pour USD/JPY). */
  spreadUSD: number;
  slippageUSDPerSide: number;
  commissionUSDPerLotPerSide: number;
  /** Devise de cotation : JPY → conversion en euros par EUR/JPY = EUR/USD × USD/JPY. */
  quote: "USD" | "JPY";
}

const base = { endHourUTC: 9, takeProfitR: 4, maxRangeAtr: 1, expiryBars: 56, contractSize: 100_000, slippageUSDPerSide: 0.00001, commissionUSDPerLotPerSide: 3, quote: "USD" as const };
export const ASIA_CONFIGS: Record<AsiaId, AsiaConfig> = {
  USDJPY_ASIA: { ...base, id: "USDJPY_ASIA", label: "USD/JPY · cassure du range asiatique", symbol: "USD/JPY", spreadUSD: 0.004, slippageUSDPerSide: 0.002, commissionUSDPerLotPerSide: 450, quote: "JPY" },
  GBPUSD_ASIA: { ...base, id: "GBPUSD_ASIA", label: "GBP/USD · cassure du range asiatique", symbol: "GBP/USD", spreadUSD: 0.00004 },
  EURUSD_ASIA: { ...base, id: "EURUSD_ASIA", label: "EUR/USD · cassure du range asiatique", symbol: "EUR/USD", spreadUSD: 0.00002 },
};

const DAY = 86_400_000, M15 = 900_000;
const dayOf = (t: number) => Math.floor(t / DAY) * DAY;

/** ATR14 journalier (moyenne simple des true ranges, jours UTC) de la VEILLE de chaque jour. */
function previousDayAtr(bars: GoldCandle[]): Map<number, number> {
  const days: { t: number; h: number; l: number; c: number }[] = [];
  for (const b of bars) {
    const t = dayOf(b.time), last = days[days.length - 1];
    if (last && last.t === t) { last.h = Math.max(last.h, b.high); last.l = Math.min(last.l, b.low); last.c = b.close; }
    else days.push({ t, h: b.high, l: b.low, c: b.close });
  }
  const out = new Map<number, number>(); let s = 0; const tr: number[] = [];
  for (let i = 0; i < days.length; i++) {
    const d = days[i], pc = i ? days[i - 1].c : NaN;
    tr.push(i ? Math.max(d.h - d.l, Math.abs(d.h - pc), Math.abs(d.l - pc)) : d.h - d.l);
    s += tr[i]; if (i >= 14) s -= tr[i - 14];
    // Valeur connue au début du jour suivant (et des jours sans cotation qui suivent).
    if (i >= 13) out.set(i + 1 < days.length ? days[i + 1].t : d.t + DAY, s / 14);
  }
  return out;
}

/**
 * Série de signaux au format du moteur : go[k] = entrée à l'ouverture de la bougie M15 k (clôturée),
 * dist[k] = distance du stop (clôture de la bougie signal → bord opposé du range).
 */
export function asianRangeSeries(closed: GoldCandle[], cfg: AsiaConfig): GoldSignalSeries {
  const go = new Int8Array(closed.length), dist = new Float32Array(closed.length);
  // Bougies plates du week-end (Twelve Data) ignorées pour l'ATR journalier et le range, comme dans les tests.
  const atr = previousDayAtr(withoutWeekendBars(closed));
  let day = -1, hi = -Infinity, lo = Infinity, traded = false, atrDay = NaN;
  for (let i = 0; i < closed.length; i++) {
    const b = closed[i], d = dayOf(b.time), hour = new Date(b.time).getUTCHours();
    if (isWeekendClosedBar(b.time)) continue;
    if (d !== day) { day = d; hi = -Infinity; lo = Infinity; traded = false; atrDay = atr.get(d) ?? NaN; }
    if (hour < 7) { hi = Math.max(hi, b.high); lo = Math.min(lo, b.low); continue; }
    if (traded || hour >= cfg.endHourUTC || !Number.isFinite(hi)) continue;
    if (cfg.maxRangeAtr && Number.isFinite(atrDay) && hi - lo > cfg.maxRangeAtr * atrDay) continue;
    const side = b.close > hi ? 1 : b.close < lo ? -1 : 0;
    if (!side) continue;
    const stop = side === 1 ? lo : hi, dd = (b.close - stop) * side;
    if (!(dd > 0)) continue;
    traded = true;
    // Entrée à l'ouverture de la bougie suivante, si elle est contiguë (15 min).
    if (i + 1 < closed.length && closed[i + 1].time - b.time === M15) { go[i + 1] = side; dist[i + 1] = dd; }
  }
  return { go, dist } as GoldSignalSeries;
}

/** Taux de conversion « devise de cotation → EUR » aligné sur les bougies du marché (EUR/JPY pour USD/JPY). */
export function quoteToEurBars(market: GoldCandle[], eurusd: GoldCandle[], cfg: { quote: string }): GoldCandle[] {
  if (cfg.quote === "USD") return eurusd;
  const out: GoldCandle[] = []; let j = -1;
  for (const b of market) {
    while (j + 1 < eurusd.length && eurusd[j + 1].time <= b.time) j++;
    if (j < 0 || b.time - eurusd[j].time > 6 * 3600_000) continue;
    const f = eurusd[j], o = f.open * b.open, c = f.close * b.close;
    out.push({ time: b.time, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c });
  }
  return out;
}

/** Compte PAPER d'essai : même structure qu'un compte GOLD (affichage, FTMO, notifications), règles du marché. */
export function createAsiaState(cfg: AsiaConfig, capital: GoldCapital = 20000, createdAt = Date.now(), riskPercent = 0.5): GoldM15State {
  const state = createGoldM15State(capital, createdAt, null, riskPercent);
  const r = state.rules;
  r.name = cfg.label;
  r.symbol = cfg.symbol;
  Object.assign(r.reference, {
    takeProfitR: cfg.takeProfitR, expiryBars: cfg.expiryBars, contractSize: cfg.contractSize,
    spreadUSD: cfg.spreadUSD, slippageUSDPerSide: cfg.slippageUSDPerSide, commissionUSDPerLotPerSide: cfg.commissionUSDPerLotPerSide,
    minStopUSD: 0, maxStopUSD: 1e9,
  });
  r.cloudOverlay.sessionsUTC = [{ name: "Londres", from: 7, to: 22 }];
  if (NEWS_DAY_BLOCK_IDS.has(cfg.id)) r.cloudOverlay.newsDayBlock = true; // filtre « jour d'annonce » (10/12/2026)
  return state;
}
