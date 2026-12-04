// GOLD M15 reference signals ported from src/ftmo/frozen.py. PAPER ONLY.
//
// frozen.py executes, unchanged, the archived expressions of
//   src/ftmo/reference/lab/recherche_m15.py  (break8, H4_D1_mom, ATR x2.5 stop)
//   src/ftmo/reference/lab/run_filters.py    (masked("EMA50_200", "M30_CONFIRM"))
// This file reproduces those expressions bar by bar. Any change here must keep
// scripts/gold-m15-parity-checks.mjs green against the frozen.py fixture.
//
// Inputs follow the archived MT5 convention: candle `time` is the *server-time label*
// in milliseconds (MT5 FTMO server = UTC+2 / UTC+3), not UTC.

export interface GoldCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface GoldFrames {
  m15: GoldCandle[];
  m30: GoldCandle[];
  h4: GoldCandle[];
  d1: GoldCandle[];
}

export interface GoldSignalSeries {
  /** 1 = BUY, -1 = SELL, 0 = none, for an entry at the OPEN of m15[i]. */
  go: Int8Array;
  /** Stop distance in USD (2.5 x ATR14 M15), float32 like the reference. */
  dist: Float32Array;
}

export const GOLD_M15_SIGNAL_RULES = {
  breakoutBars: 8,
  atrPeriod: 14,
  atrStopMultiplier: 2.5,
  minStopUSD: 0.6,
  maxStopUSD: 100,
  emaFast: 50,
  emaSlow: 200,
  momentumLag: 3,
} as const;

const M15_MS = 15 * 60_000;
const f32 = Math.fround;

/** Higher-timeframe bar k is only known once bar k+1 has started (htf_asof in recherche_m15.py). */
function momentumAsOf(htf: GoldCandle[], base: GoldCandle[], lag: number): Float64Array {
  const momentum = htf.map((candle, k) => (k >= lag ? f32(f32(candle.close) - f32(htf[k - lag].close)) : Number.NaN));
  const out = new Float64Array(base.length).fill(Number.NaN);
  let p = 0;
  for (let i = 0; i < base.length; i++) {
    const t = base[i].time;
    while (p + 1 < htf.length && htf[p + 1].time <= t) p++;
    if (p >= 1 && htf[p].time <= t) out[i] = momentum[p - 1];
  }
  return out;
}

/** pandas ewm(span, adjust=False, min_periods=span).mean().shift(1) on float64 closes. */
function emaShifted(close: Float64Array, span: number): Float64Array {
  const alpha = 2 / (span + 1);
  const out = new Float64Array(close.length).fill(Number.NaN);
  let ema = Number.NaN;
  for (let t = 0; t < close.length; t++) {
    ema = t === 0 ? close[0] : (1 - alpha) * ema + alpha * close[t];
    if (t + 1 < close.length && t >= span - 1) out[t + 1] = ema;
  }
  return out;
}

export function goldM15Signals(frames: GoldFrames): GoldSignalSeries {
  const rules = GOLD_M15_SIGNAL_RULES;
  const bars = frames.m15;
  const n = bars.length;
  const open = bars.map(c => f32(c.open));
  const high = bars.map(c => f32(c.high));
  const low = bars.map(c => f32(c.low));
  const close = bars.map(c => f32(c.close));

  // True range (float32 like the reference frame), then ATR14 known at the next bar open.
  const tr = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const range = f32(high[k] - low[k]);
    tr[k] = k === 0 ? range : Math.max(range, Math.abs(f32(high[k] - close[k - 1])), Math.abs(f32(low[k] - close[k - 1])));
  }
  const atr = new Float64Array(n).fill(Number.NaN);
  let window = 0;
  for (let i = 1; i < n; i++) {
    window += tr[i - 1];
    if (i - 1 - rules.atrPeriod >= 0) window -= tr[i - 1 - rules.atrPeriod];
    if (i >= rules.atrPeriod) atr[i] = f32(window / rules.atrPeriod);
  }

  const closes64 = Float64Array.from(close);
  const emaFast = emaShifted(closes64, rules.emaFast);
  const emaSlow = emaShifted(closes64, rules.emaSlow);
  const m30 = momentumAsOf(frames.m30, bars, rules.momentumLag);
  const h4 = momentumAsOf(frames.h4, bars, rules.momentumLag);
  const d1 = momentumAsOf(frames.d1, bars, rules.momentumLag);

  const go = new Int8Array(n);
  const dist = new Float32Array(n).fill(Number.NaN);
  const lookback = rules.breakoutBars;
  for (let i = 0; i < n; i++) {
    dist[i] = f32(atr[i] * rules.atrStopMultiplier);
    // Prior 8 completed bars, excluding the trigger bar i-1: highs/lows of i-9 .. i-2.
    if (i < lookback + 1) continue;
    let priorHigh = -Infinity;
    let priorLow = Infinity;
    for (let k = i - lookback - 1; k <= i - 2; k++) {
      priorHigh = Math.max(priorHigh, high[k]);
      priorLow = Math.min(priorLow, low[k]);
    }
    const triggerClose = close[i - 1];
    const triggerOpen = open[i - 1];
    const contiguous = bars[i].time - bars[i - 1].time === M15_MS;
    const longSetup = triggerClose > priorHigh && triggerClose > triggerOpen && h4[i] > 0 && d1[i] > 0 && contiguous;
    const shortSetup = triggerClose < priorLow && triggerClose < triggerOpen && h4[i] < 0 && d1[i] < 0 && contiguous;
    let side = longSetup ? 1 : shortSetup ? -1 : 0;
    const d = dist[i];
    if (!(Number.isFinite(d) && d >= rules.minStopUSD && d < rules.maxStopUSD)) side = 0;
    if (side === 1 && !(emaFast[i] > emaSlow[i] && m30[i] > 0)) side = 0;
    if (side === -1 && !(emaFast[i] < emaSlow[i] && m30[i] < 0)) side = 0;
    go[i] = side;
  }
  return { go, dist };
}

// ---------------------------------------------------------------------------
// FTMO server time and higher-timeframe reconstruction from M15.
// Periods copied from src/mt5_bridge/paper_time_config.json ("Periodes historiques
// bornees, aucun decalage deduit automatiquement"): outside them the engine refuses
// to run instead of guessing a daylight-saving rule.
export const FTMO_SERVER_PERIODS = [
  { fromUTC: Date.parse("2024-11-03T06:00:00Z"), untilUTC: Date.parse("2025-03-09T07:00:00Z"), offsetMs: 7200_000 },
  { fromUTC: Date.parse("2025-03-09T07:00:00Z"), untilUTC: Date.parse("2025-11-02T06:00:00Z"), offsetMs: 10800_000 },
  { fromUTC: Date.parse("2025-11-02T06:00:00Z"), untilUTC: Date.parse("2026-03-08T07:00:00Z"), offsetMs: 7200_000 },
  { fromUTC: Date.parse("2026-03-08T07:00:00Z"), untilUTC: Date.parse("2026-11-01T06:00:00Z"), offsetMs: 10800_000 },
  // 2026-11-01 → 2027-03-14 et été 2027 : PROVISOIRE, déduit de la règle suivie par FTMO depuis 2023
  // (heure serveur alignée sur l'heure d'été américaine : 2e dimanche de mars, 1er dimanche de novembre).
  // À confirmer par les Trading Updates FTMO de mars et novembre 2027 (ajouté le 04/12/2026).
  { fromUTC: Date.parse("2026-11-01T06:00:00Z"), untilUTC: Date.parse("2027-03-14T07:00:00Z"), offsetMs: 7200_000 },
  { fromUTC: Date.parse("2027-03-14T07:00:00Z"), untilUTC: Date.parse("2027-11-07T06:00:00Z"), offsetMs: 10800_000 },
] as const;

export function ftmoServerOffsetMs(utc: number): number {
  const period = FTMO_SERVER_PERIODS.find(item => utc >= item.fromUTC && utc < item.untilUTC);
  if (!period) {
    throw new Error(`Heure serveur FTMO non confirmée pour ${new Date(utc).toISOString()} : ajoutez la période officielle (paper_time_config.json et gold-m15-signals.ts). Moteur arrêté, aucun décalage deviné.`);
  }
  return period.offsetMs;
}

/** Converts UTC candles to MT5 server-time labels (same convention as the archived CSV). */
export function toServerLabels(utcCandles: GoldCandle[]): GoldCandle[] {
  return utcCandles.map(candle => ({ ...candle, time: candle.time + ftmoServerOffsetMs(candle.time) }));
}

/** Aggregates labelled M15 bars into MT5-style M30/H4/D1 bars (bucket start = bar label). */
export function aggregateCandles(m15: GoldCandle[], bucketMs: number): GoldCandle[] {
  const out: GoldCandle[] = [];
  for (const candle of m15) {
    const start = Math.floor(candle.time / bucketMs) * bucketMs;
    const last = out[out.length - 1];
    if (last && last.time === start) {
      last.high = Math.max(last.high, candle.high);
      last.low = Math.min(last.low, candle.low);
      last.close = candle.close;
    } else {
      out.push({ time: start, open: candle.open, high: candle.high, low: candle.low, close: candle.close });
    }
  }
  return out;
}

export function framesFromM15(labelledM15: GoldCandle[]): GoldFrames {
  return {
    m15: labelledM15,
    m30: aggregateCandles(labelledM15, 30 * 60_000),
    h4: aggregateCandles(labelledM15, 4 * 3600_000),
    d1: aggregateCandles(labelledM15, 24 * 3600_000),
  };
}
