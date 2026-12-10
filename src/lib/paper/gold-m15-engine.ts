// GOLD M15 Cloud PAPER engine. PAPER ONLY, LIVE OFF: it only updates a JSON state, it never sends an order.
//
// Each closed M15 bar after the cursor is processed once, in order:
//   1. open positions are managed on that bar (gap at open, then SL before TP, then 32-bar expiry),
//      as in src/ftmo/reference/FTMO_20K_EUR_RUN.py (M15 fallback path, no M5 sub-bars);
//   2. the frozen.py signal for an entry at this bar's OPEN is evaluated against the Cloud overlay rules;
//      a new position is also checked against this same bar (entry bar may hit SL/TP, SL first);
//   3. weekend close, daily-loss block (worst price of the bar), equity point.
import { framesFromM15, goldM15Signals, toServerLabels, type GoldCandle, type GoldSignalSeries } from "./gold-m15-signals";
import { newsBlocking, newsOnNewYorkDay } from "./gold-m15-news";
import { goldStateSchema, validateGoldM15Integrity, type GoldM15State, type GoldPosition, type GoldSignal, type GoldTrade } from "./gold-m15-model";

export interface GoldM15Feed {
  source: "TWELVE_DATA";
  fetchedAt: number;
  /** XAU/USD 15min candles, UTC open times, may end with the forming bar. */
  xau: GoldCandle[];
  /** EUR/USD 15min candles, UTC open times (USD per EUR). */
  eurusd: GoldCandle[];
}

const M15_MS = 15 * 60_000;
const MIN_CLOSED_BARS = 1000;
const FX_MAX_AGE_MS = 6 * 3600_000;
const MAX_SIGNALS = 300;
const MAX_EQUITY_POINTS = 3000;

const parisDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
export const parisDayKey = (time: number) => parisDay.format(new Date(time));

export function goldFeePerLotUSD(rules: GoldM15State["rules"]): number {
  const r = rules.reference;
  return (r.spreadUSD + 2 * r.slippageUSDPerSide) * r.contractSize + 2 * r.commissionUSDPerLotPerSide;
}

export function goldFxAt(eurusd: GoldCandle[], time: number): number {
  let lo = 0, hi = eurusd.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (eurusd[mid].time <= time) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (found < 0 || time - eurusd[found].time > FX_MAX_AGE_MS) {
    throw new Error(`Taux EUR/USD Twelve Data absent ou périmé pour ${new Date(time).toISOString()} : aucun taux inventé, cycle refusé.`);
  }
  const bar = eurusd[found];
  return (bar.open + bar.close) / 2;
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

interface Context {
  state: GoldM15State;
  feed: GoldM15Feed;
  fee: number;
}

function closePosition(ctx: Context, position: GoldPosition, exit: number, exitTime: number, reason: GoldTrade["reason"]) {
  const { state, feed, fee } = ctx;
  const r = state.rules.reference;
  const fxExit = goldFxAt(feed.eurusd, exitTime);
  const pnlUSD = (exit - position.entry) * position.side * r.contractSize * position.lots - position.lots * fee;
  const pnlEUR = pnlUSD / fxExit;
  state.balance += pnlEUR;
  state.positions = state.positions.filter(item => item.id !== position.id);
  state.trades.push({ ...position, exitTime, exit, reason, feeUSD: position.lots * fee, pnlUSD, pnlEUR, fxExit, r: pnlEUR / position.riskEUR });
}

/** Frozen exit order on one M15 bar. `afterEntryBar` enables the gap-at-open rules (j > i in the reference). */
function manageOnBar(ctx: Context, position: GoldPosition, bar: GoldCandle, afterEntryBar: boolean) {
  position.barsHeld += 1;
  const { open: o, high: h, low: l, close: c, time } = bar;
  let exit: number | null = null;
  let reason: GoldTrade["reason"] | null = null;
  if (position.side === 1) {
    if (afterEntryBar && o <= position.sl) { exit = o; reason = "SL_GAP"; }
    else if (afterEntryBar && o >= position.tp) { exit = position.tp; reason = "TP_GAP"; }
    else if (l <= position.sl) { exit = position.sl; reason = "SL"; }
    else if (h >= position.tp) { exit = position.tp; reason = "TP"; }
  } else {
    if (afterEntryBar && o >= position.sl) { exit = o; reason = "SL_GAP"; }
    else if (afterEntryBar && o <= position.tp) { exit = position.tp; reason = "TP_GAP"; }
    else if (h >= position.sl) { exit = position.sl; reason = "SL"; }
    else if (l <= position.tp) { exit = position.tp; reason = "TP"; }
  }
  if (exit !== null && reason) closePosition(ctx, position, exit, time, reason);
  else if (position.barsHeld >= ctx.state.rules.reference.expiryBars) closePosition(ctx, position, c, time + M15_MS, "TIME");
}

function floatingEUR(ctx: Context, price: (position: GoldPosition) => number, time: number) {
  if (!ctx.state.positions.length) return 0;
  const r = ctx.state.rules.reference;
  const fx = goldFxAt(ctx.feed.eurusd, time);
  return ctx.state.positions.reduce((sum, p) => sum + ((price(p) - p.entry) * p.side * r.contractSize * p.lots - p.lots * ctx.fee) / fx, 0);
}

function overlayRefusals(state: GoldM15State, time: number): string[] {
  const o = state.rules.cloudOverlay;
  const date = new Date(time);
  const weekday = date.getUTCDay(), hour = date.getUTCHours();
  const reasons: string[] = [];
  if (weekday === 0 || weekday === 6) reasons.push("Week-end : aucune nouvelle position.");
  if (weekday === 5 && hour >= o.fridayLastEntryHourUTC) reasons.push(`Vendredi après ${o.fridayLastEntryHourUTC}:00 UTC : trop proche de la fermeture hebdomadaire.`);
  if (!o.sessionsUTC.some(session => hour >= session.from && hour < session.to)) reasons.push("Hors sessions Londres / New York (07:00–22:00 UTC).");
  if (o.newsFilter === "NFP_CPI_FOMC_30MIN") {
    const news = newsBlocking(time);
    if (news) reasons.push(`Annonce ${news.label} à ${new Date(news.timeUTC).toISOString().slice(11, 16)} UTC : aucune nouvelle position 30 min avant / après.`);
  }
  if ((o as { newsDayBlock?: boolean }).newsDayBlock) {
    const day = newsOnNewYorkDay(time);
    if (day) reasons.push(`Jour d’annonce ${day.label} (${new Date(day.timeUTC).toISOString().slice(11, 16)} UTC) : aucune nouvelle position aujourd’hui.`);
  }
  if (state.day?.blocked) reasons.push(`Perte du jour ≥ ${o.dailyLossBlockEUR} € : nouvelles entrées bloquées jusqu’au prochain jour (heure de Paris).`);
  if (state.positions.length >= o.maxPositions) reasons.push(`${o.maxPositions} positions PAPER déjà ouvertes.`);
  return reasons;
}

function trySize(ctx: Context, entry: number, dist: number, time: number) {
  const { state, fee } = ctx;
  const r = state.rules.reference, o = state.rules.cloudOverlay;
  const fx = goldFxAt(ctx.feed.eurusd, time);
  const balance = state.balance;
  const risk = r.riskPercent / 100;
  const usedMargin = state.positions.reduce((sum, p) => sum + p.marginEUR, 0);
  const openRisk = state.positions.reduce((sum, p) => sum + p.riskEUR, 0);
  if ((dist * r.contractSize + fee) * r.minLot / fx > risk * balance + 1e-8) return { error: `Taille minimale (${r.minLot} lot) au-delà du risque ${r.riskPercent} % : signal refusé.` } as const;
  if (entry * r.contractSize * r.minLot / r.leverage / fx > balance - usedMargin) return { error: "Marge PAPER insuffisante pour la taille minimale." } as const;
  // Same sizing as FTMO_20K_EUR_RUN.py: risk budget includes all costs, rounded down to 0.01 lot.
  const raw = balance * risk * fx / (r.contractSize * dist + fee);
  const lots = round2(Math.floor((Math.min(raw, balance * r.leverage * fx / (entry * r.contractSize)) + 1e-9) / r.lotStep) * r.lotStep);
  if (lots < r.minLot) return { error: "Aucun volume valide au pas de 0,01 lot." } as const;
  const riskEUR = lots * (r.contractSize * dist + fee) / fx;
  const marginEUR = lots * entry * r.contractSize / r.leverage / fx;
  if (openRisk + riskEUR > o.maxOpenRiskPercent / 100 * balance + 1e-8) return { error: `Risque ouvert total supérieur à ${o.maxOpenRiskPercent} % du solde.` } as const;
  if (usedMargin + marginEUR > balance) return { error: "Marge totale PAPER insuffisante." } as const;
  return { lots, riskEUR, marginEUR, fx, error: null } as const;
}

function isWeekendCloseBar(state: GoldM15State, time: number) {
  const close = state.rules.cloudOverlay.weekendCloseUTC;
  const date = new Date(time);
  return date.getUTCDay() === close.weekday && date.getUTCHours() * 60 + date.getUTCMinutes() >= close.hour * 60 + close.minute;
}

function processBar(ctx: Context, bars: GoldCandle[], signals: GoldSignalSeries, i: number) {
  const { state } = ctx;
  const bar = bars[i];
  const time = bar.time;
  const key = parisDayKey(time);
  if (!state.day || state.day.key !== key) state.day = { key, startBalance: state.balance, blocked: false, blockedAt: null };

  for (const position of [...state.positions]) manageOnBar(ctx, position, bar, true);

  const side = signals.go[i] as -1 | 0 | 1;
  let reasons: string[] = ["Aucun signal GOLD M15 figé sur cette bougie."];
  if (side !== 0) {
    const dist = signals.dist[i];
    const entry = bar.open;
    const signal: GoldSignal = { id: `gold-signal:${time}`, time, side, dist, entry, decision: "REFUSED", reasons: [], positionId: null };
    if (!state.running || state.resumedAt === null || time < state.resumedAt) {
      signal.decision = "NOT_RUNNING";
      signal.reasons.push("PAPER Cloud non démarré : signal journalisé, aucune entrée.");
    } else {
      signal.reasons.push(...overlayRefusals(state, time));
      if (!signal.reasons.length) {
        const size = trySize(ctx, entry, dist, time);
        if (size.error) signal.reasons.push(size.error);
        else {
          const position: GoldPosition = {
            id: `gold-${time}-${side === 1 ? "buy" : "sell"}`, signalTime: time, entryTime: time, side, entry,
            sl: entry - side * dist, tp: entry + side * dist * state.rules.reference.takeProfitR, dist,
            lots: size.lots, riskEUR: size.riskEUR, marginEUR: size.marginEUR, fxEntry: size.fx, barsHeld: 0,
          };
          state.positions.push(position);
          signal.decision = "OPENED";
          signal.positionId = position.id;
          signal.reasons.push("Position PAPER ouverte à l’ouverture M15 (aucun ordre réel).");
          manageOnBar(ctx, position, bar, false);
        }
      }
    }
    state.signals.push(signal);
    reasons = signal.reasons;
  }
  state.lastEvaluation = { time, side, reasons };

  if (isWeekendCloseBar(state, time)) {
    for (const position of [...state.positions]) closePosition(ctx, position, bar.close, time + M15_MS, "WEEKEND_CLOSE");
  }

  const worst = floatingEUR(ctx, p => (p.side === 1 ? bar.low : bar.high), time);
  const limit = state.rules.cloudOverlay.dailyLossBlockEUR;
  if (state.day && !state.day.blocked && state.balance + worst - state.day.startBalance <= -limit) {
    state.day.blocked = true;
    state.day.blockedAt = time;
  }
  const floating = floatingEUR(ctx, () => bar.close, time);
  state.equity.push({ time: time + M15_MS, equity: state.balance + floating, balance: state.balance });
  state.cursor = time;
}

export interface AdvanceGoldOptions {
  now?: number;
  /** Tests only: replaces the frozen.py port with controlled signals (indexes follow the closed UTC bars). */
  signals?: (closedUTC: GoldCandle[]) => GoldSignalSeries;
}

export function advanceGoldM15(previous: GoldM15State, feed: GoldM15Feed, options: AdvanceGoldOptions = {}): GoldM15State {
  const now = options.now ?? Date.now();
  if (feed.source !== "TWELVE_DATA") throw new Error("Le moteur GOLD M15 refuse toute source autre que Twelve Data.");
  const state = structuredClone(previous);
  const closed = feed.xau.filter(candle => candle.time + M15_MS <= feed.fetchedAt);
  if (closed.length < MIN_CLOSED_BARS) throw new Error(`Historique M15 insuffisant (${closed.length} bougies clôturées, ${MIN_CLOSED_BARS} requises pour EMA200 et D1). Moteur bloqué.`);
  const signals = options.signals ? options.signals(closed) : goldM15Signals(framesFromM15(toServerLabels(closed)));
  // Closed EUR/USD bars only, so a replayed cycle converts with exactly the same rates.
  const closedFx = { ...feed, eurusd: feed.eurusd.filter(candle => candle.time + M15_MS <= feed.fetchedAt) };
  const ctx: Context = { state, feed: closedFx, fee: goldFeePerLotUSD(state.rules) };
  const lastClosed = closed[closed.length - 1].time;
  let processed = 0;

  if (state.cursor === null) {
    if (state.positions.length) throw new Error("Positions GOLD M15 sans curseur : état incohérent, moteur arrêté.");
    // First cycle after a (re)start: begin after the latest closed bar, never trade retroactively.
    state.cursor = lastClosed;
  } else {
    if (state.cursor < closed[0].time) throw new Error("La période non traitée n’est plus couverte par l’historique Twelve Data. Aucun trade de rattrapage inventé.");
    for (let i = 0; i < closed.length; i++) {
      if (closed[i].time <= state.cursor) continue;
      processBar(ctx, closed, signals, i);
      processed++;
    }
  }

  const latest = feed.xau[feed.xau.length - 1];
  state.lastPrice = { price: latest.close, time: feed.fetchedAt };
  const fxBar = closedFx.eurusd[closedFx.eurusd.length - 1];
  state.fx = fxBar ? { rate: (fxBar.open + fxBar.close) / 2, time: fxBar.time } : null;
  state.fetchedAt = feed.fetchedAt;
  state.lastCycle = { at: now, barsProcessed: processed, lastClosedBar: lastClosed, marketAgeMinutes: Math.round((feed.fetchedAt - lastClosed - M15_MS) / 60000) };
  state.signals = state.signals.slice(-MAX_SIGNALS);
  state.equity = state.equity.slice(-MAX_EQUITY_POINTS);
  return validateGoldM15Integrity(goldStateSchema.parse(state) as GoldM15State);
}

export function goldDirection(side: 1 | -1) {
  return side === 1 ? "BUY" : "SELL";
}
