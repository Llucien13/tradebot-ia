// Notifications, challenge FTMO, export CSV et journal manuel (fonctions pures). PAPER ONLY.
import assert from "node:assert/strict";
import path from "node:path";
import { createServer } from "vite";

const root = process.cwd();
const vite = await createServer({
  configFile: false, root,
  resolve: { alias: { "@": path.join(root, "src") } },
  optimizeDeps: { noDiscovery: true, entries: [] },
  server: { middlewareMode: true }, appType: "custom", logLevel: "error",
});

let assertions = 0;
const check = (condition, message) => { assert.ok(condition, message); assertions++; };

try {
  process.env.CRON_SECRET = "test-secret-for-vapid-derivation";
  delete process.env.VAPID_PRIVATE_KEY;
  const swing = await vite.ssrLoadModule("/src/lib/paper/swing-pullback.ts");
  const [push, extras, model, manual] = await Promise.all([
    vite.ssrLoadModule("/server/utils/cloud-push.ts"),
    vite.ssrLoadModule("/src/components/pro/extras.tsx"),
    vite.ssrLoadModule("/src/lib/paper/gold-m15-model.ts"),
    vite.ssrLoadModule("/server/utils/cloud-manual.ts"),
  ]);

  // Clé VAPID dérivée, stable et acceptée par web-push.
  const k1 = push.vapidKeys(), k2 = push.vapidKeys();
  check(k1.publicKey.length === 87 && k1.privateKey.length === 43 && k1.publicKey === k2.publicKey, "VAPID key derived from the server secret (P-256, stable).");

  // Messages de cycle : ouverture puis clôture.
  const T = Date.parse("2026-12-08T10:00:00Z");
  const base = { ...model.createGoldM15State(20000, T - 86400_000), running: true };
  const position = { id: "p1", side: 1, entry: 3780, sl: 3770, tp: 3805, dist: 10, lots: 0.1, riskEUR: 90.96, marginEUR: 1600, entryTime: T, signalTime: T - 900_000, expiresAt: T + 32 * 900_000, fxAtEntry: 1.15 };
  const opened = { ...base, positions: [position] };
  const openMsgs = push.goldCycleMessages(base, opened);
  check(openMsgs.length === 1 && openMsgs[0].title.includes("BUY") && openMsgs[0].body.includes("PAPER"), "Opening a position produces one 'position ouverte' notification.");
  const trade = { ...position, exitTime: T + 3600_000, exit: 3805, reason: "TP", pnlUSD: 245.4, pnlEUR: 213.39, r: 2.35 };
  const closed = { ...opened, positions: [], trades: [trade], balance: 20213.39 };
  const closeMsgs = push.goldCycleMessages(opened, closed);
  check(closeMsgs.length === 1 && closeMsgs[0].title.includes("+213,39") && closeMsgs[0].body.includes("Take-profit"), "Closing produces one notification with P&L and exit reason.");
  check(push.goldCycleMessages(closed, closed).length === 0, "No duplicate notification when nothing changed.");
  const both = push.goldCycleMessages(base, closed);
  check(both.length === 2, "Open and close in the same cycle give two notifications.");

  // Résumé du soir et heures de marché.
  check(push.isDailySummaryCycle(Date.parse("2026-12-08T22:01:00Z")) && !push.isDailySummaryCycle(Date.parse("2026-12-08T22:16:00Z")) && !push.isDailySummaryCycle(Date.parse("2026-12-12T22:01:00Z")), "Daily summary only on the 22:01 UTC cycle, Monday to Friday.");
  const summary = push.dailySummaryMessage(closed, T + 4 * 3600_000);
  check(summary.title.includes("+213,39") && summary.body.includes("1 trade"), "Daily summary totals today's trades.");
  check(push.goldTradingHours(Date.parse("2026-12-08T10:00:00Z")) && !push.goldTradingHours(Date.parse("2026-12-08T21:30:00Z")) && !push.goldTradingHours(Date.parse("2026-12-12T10:00:00Z")) && push.goldTradingHours(Date.parse("2026-12-13T23:10:00Z")), "Watchdog market hours skip the daily break and the weekend.");

  // Challenge FTMO.
  const eq = (time, equity) => ({ time, equity, balance: equity });
  const yesterday = Date.parse("2026-12-07T15:00:00Z"), today = Date.parse("2026-12-08T09:00:00Z");
  const s1 = { ...closed, equity: [eq(yesterday, 20500), eq(today, 19800), eq(today + 3600_000, 20100)] };
  const c1 = extras.ftmoChallenge(s1, today + 7200_000);
  check(c1.dayStart === 20500 && Math.abs(c1.dailyLoss - 700) < 1e-9 && c1.totalLoss === 200 && !c1.breached && !c1.passed, "FTMO: daily loss from the day-start equity, total loss from the lowest equity.");
  const s2 = { ...closed, equity: [eq(today, 18900)] };
  check(extras.ftmoChallenge(s2, today + 1000).breached, "FTMO: a 1 100 € drop on 20 000 € breaches the 5 % daily limit.");
  const days = (n) => Array.from({ length: n }, (_, i) => ({ ...trade, id: `t${i}`, entryTime: today - i * 86400_000 }));
  const s3 = { ...closed, trades: days(4), equity: [eq(today, 22100)] };
  check(extras.ftmoChallenge(s3, today + 1000).passed, "FTMO: +10 % with 4 trading days passes phase 1.");

  // Export CSV.
  const csv = extras.tradesCsv(closed);
  check(csv.startsWith("﻿") && csv.split("\r\n").length === 2 && csv.includes(";BUY;") && csv.includes("213,39") && csv.includes("Take-profit"), "CSV export: BOM, semicolons, French decimals, one row per trade.");

  // Journal manuel : validation.
  const ok = manual.manualCreateSchema.safeParse({ symbol: "XAUUSD", side: "BUY", lots: 0.1, entry: 3780, exit: null, openedAt: "2026-12-08T10:00:00.000Z", closedAt: null, pnlEUR: null, note: null });
  const bad = manual.manualCreateSchema.safeParse({ symbol: "XAU<script>", side: "BUY", lots: -1, entry: 0, exit: null, openedAt: "hier", closedAt: null, pnlEUR: null, note: null, extra: 1 });
  check(ok.success && !bad.success, "Manual trade validation accepts a clean trade and rejects invalid input.");

  // Comptes parallèles 20k / 40k / 80k.
  const s40 = model.createGoldM15State(40000, T), s80 = model.createGoldM15State(80000, T), s20 = model.createGoldM15State(20000, T);
  check(s20.rules.cloudOverlay.dailyLossBlockEUR === 300 && s40.rules.cloudOverlay.dailyLossBlockEUR === 600 && s80.rules.cloudOverlay.dailyLossBlockEUR === 1200, "Daily loss block is 1.5 % of capital: 300 / 600 / 1 200 €.");
  check(model.goldStateSchema.safeParse(s40).success && model.goldStateSchema.safeParse(s80).success && model.GOLD_SLOT_CAPITAL["40k"] === 40000 && model.GOLD_SLOT_CAPITAL["80k"] === 80000, "40k and 80k states are valid and mapped to their slots.");
  const pos40 = { ...position, lots: 0.2, riskEUR: 181.9 }, pos80 = { ...position, lots: 0.4, riskEUR: 363.8 };
  const grouped = push.accountsCycleMessages([
    { slot: "80k", previous: { ...base, account: { ...base.account, initialCapital: 80000 } }, next: { ...base, positions: [pos80] } },
    { slot: "main", previous: base, next: opened },
    { slot: "40k", previous: base, next: { ...base, positions: [pos40] } },
  ], false, T);
  check(grouped.length === 1 && grouped[0].title === "📈 Or M15 · achat" && /^Entrée .* · stop .* · objectif /.test(grouped[0].body) && !/lot/.test(grouped[0].body), "Same signal on three accounts gives one short notification named after the strategy.");
  const t40 = { ...trade, pnlEUR: 426.78 };
  const closedGroup = push.accountsCycleMessages([
    { slot: "main", previous: opened, next: closed },
    { slot: "40k", previous: { ...base, positions: [pos40] }, next: { ...base, trades: [t40], balance: 20426.78 } },
  ], true, T + 4 * 3600_000);
  check(closedGroup.length === 2 && closedGroup[0].title === "✅ Or M15 · +213,39 €" && closedGroup[0].body.includes("compte 20k (×2 en 40k)") && closedGroup[1].title.startsWith("📊 Bilan du jour"), "Grouped close: one short line (20k amount, other sizes as multipliers), then the evening table summary.");
  check(push.accountsCycleMessages([{ slot: "main", previous: base, next: opened }], false, T)[0].body.includes("risque"), "Single 20k account keeps the detailed notification.");

  // Arrêt automatique FTMO et notifications associées.
  const breachMsg = push.accountsCycleMessages([{ slot: "40k", previous: base, next: { ...base, running: false }, ftmo: { kind: "breach-daily", loss: 2050, limit: 2000 } }], false, T);
  check(breachMsg.length === 1 && breachMsg[0].title.includes("échoué") && breachMsg[0].title.includes("40k") && breachMsg[0].body.includes("pause"), "FTMO breach produces a 'challenge échoué' notification for the account.");
  const passMsg = push.accountsCycleMessages([{ slot: "main", previous: base, next: base, ftmo: { kind: "passed", profit: 2040, days: 6, initial: 20000 } }], false, T);
  check(passMsg.length === 1 && passMsg[0].title.includes("Objectif FTMO atteint") && passMsg[0].body.includes("+10,2 %") && passMsg[0].body.includes("continue"), "FTMO target produces a success notification and trading continues.");
  const ftmoLib = await vite.ssrLoadModule("/src/lib/pro/ftmo.ts");
  check(ftmoLib.ftmoChallenge === extras.ftmoChallenge && ftmoLib.ftmoChallenge(s2, today + 1000).breached, "Shared FTMO module is used by both the app and the server.");

  // Comptes à 0,75 % de risque.
  const r75 = model.createGoldM15State(40000, T, null, 0.75);
  check(r75.rules.reference.riskPercent === 0.75 && r75.rules.cloudOverlay.maxOpenRiskPercent === 1.5 && r75.rules.cloudOverlay.dailyLossBlockEUR === 900 && model.goldStateSchema.safeParse(r75).success, "0.75 % account: 1.5 % open risk, daily block 3 losses (900 € on 40k), valid state.");
  check(model.GOLD_SLOT_RISK["20k-075"] === 0.75 && model.GOLD_SLOT_RISK.main === 0.5 && model.GOLD_SLOT_CAPITAL["80k-075"] === 80000 && s20.rules.cloudOverlay.maxOpenRiskPercent === 1, "Slots map capital and risk; 0.5 % accounts unchanged (1 % open risk, 300 € block).");

  // Compte d'essai EUR/USD « repli dans la tendance » H4.
  const H = 3600_000, cfgS = swing.SWING_CONFIGS.EURUSD_H4;
  const h1 = Array.from({ length: 12 }, (_, i) => ({ time: Date.parse("2026-12-07T00:00:00Z") + i * H, open: 1 + i, high: 2 + i, low: 0.5 + i, close: 1.5 + i }));
  const agg = swing.aggregateToPeriod(h1, cfgS.periodMs);
  check(agg.length === 3 && new Date(agg[1].time).toISOString() === "2026-12-07T04:00:00.000Z" && agg[0].open === 1 && agg[0].close === 4.5 && agg[0].high === 5 && agg[0].low === 0.5, "H1 → H4 aggregation aligned on 00/04/08 UTC (open, high, low, close).");
  // Tendance haussière puis repli sur l'EMA20 : un BUY attendu sur la dernière bougie.
  const up = Array.from({ length: 260 }, (_, i) => { const c = 1 + i * 0.001; return { time: Date.parse("2026-01-01T00:00:00Z") + i * 4 * H, open: c - 0.0005, high: c + 0.0005, low: c - 0.001, close: c }; });
  const lastI = up.length - 1; up[lastI] = { ...up[lastI], low: up[lastI].close - 0.02 };
  const sigs = swing.swingPullbackSignals(up, cfgS, up[lastI].time + 4 * H);
  check(sigs.length >= 1 && sigs.at(-1).time === up[lastI].time && sigs.at(-1).side === 1 && sigs.at(-1).dist > 0, "Pullback to EMA20 in an EMA50 > EMA200 uptrend gives a BUY with a positive stop distance.");
  check(swing.swingPullbackSignals(up, cfgS, up[lastI].time + 4 * H - 1).every(x => x.time !== up[lastI].time), "An H4 bar is used only once it is closed.");
  const m15 = [up[lastI].time + 4 * H, up[lastI].time + 4 * H + 900_000].map(t => ({ time: t, open: 1, high: 1, low: 1, close: 1 }));
  const series = swing.swingSeriesForM15(m15, [sigs.at(-1)], cfgS);
  check(series.go[0] === 1 && series.go[1] === 0 && Math.abs(series.dist[0] - sigs.at(-1).dist) < 1e-6, "Signal placed on the first M15 bar after the H4 close.");
  check(swing.swingSeriesForM15([{ time: up[lastI].time + 4 * H + 7 * H, open: 1, high: 1, low: 1, close: 1 }], [sigs.at(-1)], cfgS).go[0] === 0, "No entry if the next M15 bar comes more than 6 h after the H4 close.");
  const agg1 = swing.aggregateToPeriod(h1, cfgS.periodMs, 3600_000);
  check(new Date(agg1[0].time).toISOString() === "2026-12-06T21:00:00.000Z" && new Date(agg1[1].time).toISOString() === "2026-12-07T01:00:00.000Z" && cfgS.offsetsMs.length === 4, "Offset H4 aggregation (bars starting 01/05/09 UTC); four alignments configured.");
  const dup = swing.swingSeriesForM15(m15, [[{ ...sigs.at(-1), side: 1 }], [{ ...sigs.at(-1), side: -1 }]], cfgS);
  check(dup.go[0] === 1, "When two alignments hit the same M15 bar, the first alignment keeps priority.");
  const ss = swing.createSwingState(cfgS, 20000, T);
  check(model.goldStateSchema.safeParse(ss).success && ss.rules.symbol === "EUR/USD" && ss.rules.reference.contractSize === 100000 && ss.rules.reference.takeProfitR === 3 && ss.rules.cloudOverlay.sessionsUTC[0].to === 24 && model.isSwingSlot("eurusd-h4") && model.isSwingSlot("eurusd-h4-80k") && model.GOLD_SLOT_CAPITAL["eurusd-h4-40k"] === 40000 && !model.isSwingSlot("main"), "EUR/USD trial account: valid state, EUR/USD contract, 3R target, entries at any hour.");
  // Or · cassure Donchian H1 : canal de 20 bougies, filtre EMA200, entrée M15 suivante, compte XAU/USD 24 h.
  const cfgD = swing.SWING_CONFIGS.XAUUSD_DONCH_H1;
  const hb = []; for (let i = 0; i < 260; i++) { const p = 2000 + i * 0.5; hb.push({ time: T - (300 - i) * H, open: p, high: p + 1, low: p - 1, close: p }); }
  hb[259] = { ...hb[259], close: hb[258].high + 5, high: hb[258].high + 6 };
  const dsig = swing.donchianSignals(hb, cfgD, hb[259].time + H);
  check(dsig.length > 0 && dsig.at(-1).time === hb[259].time && dsig.at(-1).side === 1 && Math.abs(dsig.at(-1).dist - 1.5 * 2.5) < 1, "Gold H1 Donchian: close above the 20-bar channel in an EMA200 uptrend gives a BUY with a 1.5 ATR stop.");
  check(swing.donchianSignals(hb, cfgD, hb[259].time + H - 1).every(x => x.time !== hb[259].time), "Gold H1 Donchian ignores the H1 bar that is still open.");
  const ds = swing.createSwingState(cfgD, 40000, T);
  check(model.goldStateSchema.safeParse(ds).success && ds.rules.symbol === "XAU/USD" && ds.rules.reference.takeProfitR === 4 && ds.rules.reference.expiryBars === 120 && ds.rules.reference.contractSize === 100 && model.isGoldH1Slot("xau-h1-80k") && !model.isEurusdSwingSlot("xau-h1") && model.GOLD_SLOT_CAPITAL["xau-h1-40k"] === 40000, "Gold H1 trial account: valid XAU/USD state, 4R target, 30 h expiry, 20k/40k/80k slots.");
  // Range asiatique : range 00–07 UTC, entrée sur la bougie suivant la première clôture au-delà (07–09 UTC), stop au bord opposé.
  const asiaLib = await vite.ssrLoadModule("/src/lib/paper/asian-range.ts");
  const cfgA = asiaLib.ASIA_CONFIGS.GBPUSD_ASIA;
  const day0 = Date.UTC(2026, 11, 7), ab = [];
  for (let d = -20; d <= 0; d++) for (let k = 0; k < 96; k++) { const t = day0 + d * 86_400_000 + k * 900_000; ab.push({ time: t, open: 1.27, high: 1.2710, low: 1.2690, close: 1.27 }); }
  const i0 = ab.findIndex(b => b.time === day0 + 7 * 3600_000 + 900_000);
  ab[i0] = { ...ab[i0], close: 1.2720, high: 1.2722 };
  ab[i0 + 2] = { ...ab[i0 + 2], close: 1.2650, low: 1.2640 };
  const as = asiaLib.asianRangeSeries(ab, cfgA);
  check(as.go[i0 + 1] === 1 && Math.abs(as.dist[i0 + 1] - 0.0030) < 1e-6 && as.go[i0 + 3] === 0, "Asian range: first close above the 00–07 UTC range buys on the next bar, stop at the range low, one attempt per day.");
  const late = ab.map(b => ({ ...b, open: 1.27, high: 1.2710, low: 1.2690, close: 1.27 })); const i9 = late.findIndex(b => b.time === day0 + 9 * 3600_000); late[i9] = { ...late[i9], close: 1.2720 };
  check(asiaLib.asianRangeSeries(late, cfgA).go.every(x => x === 0), "Asian range: no entry from 09:00 UTC.");
  const jpy = asiaLib.quoteToEurBars([{ time: day0, open: 150, high: 150, low: 150, close: 150 }], [{ time: day0 - 900_000, open: 1.1, high: 1.1, low: 1.1, close: 1.1 }], asiaLib.ASIA_CONFIGS.USDJPY_ASIA);
  check(Math.abs(jpy[0].close - 165) < 1e-9, "USD/JPY P&L converted to euros with EUR/JPY = EUR/USD × USD/JPY.");
  const asSt = asiaLib.createAsiaState(asiaLib.ASIA_CONFIGS.USDJPY_ASIA, 20000, T);
  check(model.goldStateSchema.safeParse(asSt).success && asSt.rules.symbol === "USD/JPY" && asSt.rules.reference.takeProfitR === 4 && asSt.rules.reference.expiryBars === 56 && model.isAsiaSlot("asia-gbpusd") && !model.isSwingSlot("asia-gbpusd") && model.ASIA_SLOTS["asia-eurusd"] === "EURUSD_ASIA" && model.ASIA_SLOTS["asia-usdjpy-80k"] === "USDJPY_ASIA" && model.GOLD_SLOT_CAPITAL["asia-gbpusd-40k"] === 40000, "Asian range trial accounts: valid USD/JPY state, 4R target, 14 h expiry, 20k/40k/80k per pair.");
  const eurPos = { ...position, entry: 1.08321, sl: 1.08021, tp: 1.09221, lots: 0.3 };
  const mixed = push.accountsCycleMessages([
    { slot: "main", previous: base, next: opened },
    { slot: "eurusd-h4", previous: ss, next: { ...ss, positions: [eurPos] } },
  ], false, T);
  check(mixed.length === 2 && mixed.some(m => m.title === "📈 Or M15 · achat") && mixed.some(m => m.title === "📈 EUR/USD H4 · achat" && m.body.includes("1,08321")), "Gold and EUR/USD entries at the same instant stay separate notifications, EUR/USD priced with 5 decimals.");

  // Comptes combinés Or + EUR/USD (vue additionnée).
  const combo = await vite.ssrLoadModule("/src/lib/pro/combo.ts");
  const gA = { ...closed, equity: [{ time: T, equity: 20100, balance: 20000 }, { time: T + 3600_000, equity: 20213.39, balance: 20213.39 }] };
  const eA = { ...ss, balance: 19900, trades: [{ ...trade, id: "e1", pnlEUR: -100, exitTime: T + 1800_000 }], equity: [{ time: T + 1800_000, equity: 19900, balance: 19900 }] };
  const mg = combo.mergeGoldStates(gA, eA);
  check(Math.abs(mg.balance - 20113.39) < 1e-6 && mg.trades.length === 2 && mg.trades[0].id === "e1" && mg.account.initialCapital === 20000, "Combined account: one 20k capital, P&L of both accounts added, trades merged by exit time.");
  check(mg.equity.length === 3 && Math.abs(mg.equity[1].equity - 20000) < 1e-6 && Math.abs(mg.equity[2].equity - 20113.39) < 1e-6, "Combined equity curve adds the last known equity of each account.");
  check(combo.isComboSlot("combo-40k") && !combo.isComboSlot("40k") && combo.COMBO_SLOTS["combo-80k"][1] === "eurusd-h4-80k", "Combined slots map gold 0.5 % + EUR/USD of the same size.");

  // Tout-en-un 80k : 6 sous-comptes de 80 000 € à 0,25 %, addition sur un seul capital.
  const subs = [0, 1, 2].map(k => ({ ...closed, account: { ...closed.account, initialCapital: 80000 }, balance: 80000 + (k - 1) * 500, equity: [{ time: T + k * 60_000, equity: 80000 + (k - 1) * 500, balance: 80000 + (k - 1) * 500 }] }));
  const mx = combo.mergeStates(subs, "Tout-en-un");
  check(Math.abs(mx.balance - 80000) < 1e-6 && mx.account.initialCapital === 80000 && Math.abs(mx.equity.at(-1).equity - 80000) < 1e-6 && mx.rules.name === "Tout-en-un", "All-in-one view: sub-accounts added on one 80k capital.");
  check(combo.COMBO_SLOTS["combo-mix20"].length === 6 && model.MIX_GROUPS.mix40.every(s => model.GOLD_SLOT_CAPITAL[s] === 40000 && model.GOLD_SLOT_RISK[s] === 0.25) && model.mixGroupOf("mix20-h1") === "mix20" && model.mixGroupOf("mix-gold") === "mix" && model.mixGroupOf("main") === null && model.SWING_SLOTS["mix40-eurh4"] === "EURUSD_H4" && model.ASIA_SLOTS["mix20-gbpusd"] === "GBPUSD_ASIA", "All-in-one 20k and 40k groups: six sub-accounts each at 0.25 %, grouped by prefix.");
  check(combo.COMBO_SLOTS["combo-mix"].length === 6 && model.MIX_SLOTS.every(s => model.GOLD_SLOT_RISK[s] === 0.25 && model.GOLD_SLOT_CAPITAL[s] === 80000) && model.SWING_SLOTS["mix-h1"] === "XAUUSD_DONCH_H1" && model.ASIA_SLOTS["mix-usdjpy"] === "USDJPY_ASIA" && model.isMixSlot("mix-gold"), "All-in-one 80k: six sub-accounts at 0.25 % (gold M15, gold H1, EUR/USD H4, three ranges).");
  const mixState = swing.createSwingState(swing.SWING_CONFIGS.XAUUSD_DONCH_H1, 80000, T, 0.25);
  check(mixState.rules.reference.riskPercent === 0.25 && mixState.rules.cloudOverlay.maxOpenRiskPercent === 0.5 && model.goldStateSchema.safeParse(mixState).success, "Trial accounts accept a 0.25 % risk (open risk capped at 0.5 %).");

  // Bougies plates du week-end (Twelve Data) : ignorées par les stratégies d'essai.
  const mh = await vite.ssrLoadModule("/src/lib/paper/market-hours.ts");
  const U = (y, m, d, h, mi = 0) => Date.UTC(y, m - 1, d, h, mi);
  check(mh.isWeekendClosedBar(U(2026, 12, 4, 22, 0)) && !mh.isWeekendClosedBar(U(2026, 12, 4, 21, 45)) && mh.isWeekendClosedBar(U(2026, 12, 6, 21, 45)) && !mh.isWeekendClosedBar(U(2026, 12, 6, 22, 0))
    && mh.isWeekendClosedBar(U(2026, 7, 10, 21, 0)) && !mh.isWeekendClosedBar(U(2026, 7, 10, 20, 45)) && !mh.isWeekendClosedBar(U(2026, 7, 12, 21, 0)) && mh.isWeekendClosedBar(U(2026, 7, 11, 12, 0)),
    "Weekend closure: Friday 17:00 to Sunday 17:00 New York time (22:00 UTC in winter, 21:00 UTC in summer).");
  const realH1 = []; let tt = U(2026, 11, 20, 0);
  for (let i = 0; realH1.length < 300; i++, tt += 3_600_000) { if (mh.isWeekendClosedBar(tt)) continue; const p = 3000 + 40 * Math.sin(realH1.length / 9) + realH1.length * 0.8; realH1.push({ time: tt, open: p, high: p + 6, low: p - 6, close: p + (realH1.length % 3 - 1) }); }
  const withFlat = []; tt = realH1[0].time;
  for (const b of realH1) { while (tt < b.time) { const last = withFlat.at(-1)?.close ?? b.open; withFlat.push({ time: tt, open: last, high: last + 0.1, low: last - 0.1, close: last }); tt += 3_600_000; } withFlat.push(b); tt = b.time + 3_600_000; }
  const endT = realH1.at(-1).time + 3_600_000;
  const sA = swing.swingSignalsAllOffsets(realH1, cfgD, endT)[0], sB = swing.swingSignalsAllOffsets(withFlat, cfgD, endT)[0];
  check(withFlat.length > realH1.length && JSON.stringify(sA) === JSON.stringify(sB), "Gold H1 Donchian: flat weekend bars change neither signals nor stop distances.");

  // Bilan par stratégie : une ligne par stratégie, variantes non additionnées.
  const ov = await vite.ssrLoadModule("/src/lib/pro/overview.ts");
  const nowO = Date.UTC(2026, 11, 8, 20, 0);
  const mk = (pnls) => ({ ...closed, account: { ...closed.account, initialCapital: 20000 }, balance: 20000 + pnls.reduce((a, b) => a + b[1], 0), positions: [], trades: pnls.map(([t, p], i) => ({ ...(closed.trades[0] ?? {}), id: `t${i}`, exitTime: t, pnlEUR: p })) });
  const stO = { main: { state: mk([[nowO - 3_600_000, 100]]), running: true }, "xau-h1": { state: mk([[Date.UTC(2026, 11, 7, 1, 45), -97]]), running: true }, "20k-075": { state: mk([[nowO - 3_600_000, 150]]), running: true } };
  const o20 = ov.computeOverview(stO, 20000, nowO);
  const rM = o20.rows.find(r => r.key === "gold-m15"), rH = o20.rows.find(r => r.key === "gold-h1");
  check(rM.today === 100 && rM.wins === 1 && rH.today === 0 && rH.week === -97 && rH.losses === 1 && o20.total.today === 100 && o20.total.week === 3 && !o20.rows.find(r => r.key === "range-eurusd").configured, "Overview: today / week per strategy; 0.75 % variant not added to the total.");
  // Séries de pertes, positions ouvertes et comparaison avec les tests (08/12/2026).
  const stS = { main: { state: { ...mk([[nowO - 9e6, 50], [nowO - 8e6, -20], [nowO - 7e6, -20], [nowO - 6e6, 30], [nowO - 5e6, -20], [nowO - 4e6, 0]]), positions: [{ id: "p1", side: 1, entry: 100, sl: 90, tp: 140, lots: 0.5, entryTime: nowO - 1e6 }], lastPrice: { time: nowO, price: 104 }, fx: { time: nowO, rate: 2 }, rules: { ...closed.rules, symbol: "XAU/USD", reference: { ...closed.rules.reference, contractSize: 100 } } }, running: true } };
  const oS = ov.computeOverview(stS, 20000, nowO), rS = oS.rows.find(r => r.key === "gold-m15");
  check(rS.streak === 2 && rS.maxStreak === 2 && oS.positions.length === 1 && oS.positions[0].floating === 100 && oS.positions[0].key === "gold-m15", "Overview: current / longest losing streak (0 € = loss) and open positions with floating P&L.");
  check(Object.values(oS.days).reduce((a, d) => a + d.n, 0) === 6 && Math.abs(Object.values(oS.days).reduce((a, d) => a + d.pnl, 0) - 20) < 1e-9, "Overview: per-day totals (Paris day) for the calendar of all strategies.");
  // Filtre « jour d'annonce » (10/12/2026) : Or H1, EUR/USD H4, ranges USD/JPY et GBP/USD seulement ; jamais l'Or M15 figé.
  const nw = await vite.ssrLoadModule("/src/lib/paper/gold-m15-news.ts");
  const swm = await vite.ssrLoadModule("/src/lib/paper/swing-pullback.ts"), asm = await vite.ssrLoadModule("/src/lib/paper/asian-range.ts"), gm = await vite.ssrLoadModule("/src/lib/paper/gold-m15-model.ts");
  const fomcDay = Date.parse("2026-12-09T21:00:00Z"), nextDay = Date.parse("2026-12-11T14:00:00Z"), nfpDay = Date.parse("2026-12-04T15:00:00Z");
  check(nw.newsOnNewYorkDay(fomcDay)?.kind === "FOMC" && nw.newsOnNewYorkDay(nextDay) === null && nw.newsOnNewYorkDay(nfpDay)?.kind === "NFP" && nw.newsOnNewYorkDay(Date.parse("2026-12-04T03:00:00Z")) === null
    && swm.createSwingState(swm.SWING_CONFIGS.XAUUSD_DONCH_H1).rules.cloudOverlay.newsDayBlock === true && swm.createSwingState(swm.SWING_CONFIGS.EURUSD_H4).rules.cloudOverlay.newsDayBlock === true
    && asm.createAsiaState(asm.ASIA_CONFIGS.USDJPY_ASIA).rules.cloudOverlay.newsDayBlock === true && asm.createAsiaState(asm.ASIA_CONFIGS.GBPUSD_ASIA).rules.cloudOverlay.newsDayBlock === true
    && asm.createAsiaState(asm.ASIA_CONFIGS.EURUSD_ASIA).rules.cloudOverlay.newsDayBlock === undefined && gm.createGoldM15State(20000).rules.cloudOverlay.newsDayBlock === undefined,
    "News day filter: New York calendar day of NFP/CPI/FOMC; on for gold H1, EUR/USD H4, ranges USD/JPY and GBP/USD; off for gold M15 and range EUR/USD.");
  // Compte de référence (Tout-en-un 80k) : les montants s'additionnent (stratégies = total, encaissé + en cours = résultat).
  const rf = await vite.ssrLoadModule("/src/lib/pro/reference.ts");
  const refStates = Object.fromEntries(gm.MIX_GROUPS.mix.map((slot, i) => [slot, { running: true, state: { ...mk(i === 0 ? [[nowO - 3e6, 120], [nowO - 2e6, -40]] : i === 2 ? [[nowO - 1e6, -60]] : []), account: { ...closed.account, initialCapital: 80000 }, balance: 80000 + (i === 0 ? 80 : i === 2 ? -60 : 0), positions: i === 1 ? [{ id: "p", side: -1, entry: 100, sl: 110, tp: 60, lots: 1, entryTime: nowO - 5e5 }] : [], lastPrice: { time: nowO, price: 98 }, fx: { time: nowO, rate: 1 }, rules: { ...closed.rules, symbol: "XAU/USD", reference: { ...closed.rules.reference, contractSize: 100 } }, day: null } }]));
  const rs = rf.computeReference(refStates, nowO);
  check(rs.configured && Math.round(rs.capital) === 80000 && rs.periods.total.net === 20 && rs.periods.total.gained === 120 && rs.periods.total.lost === -100 && rs.periods.total.wins === 1 && rs.periods.total.losses === 2
    && rs.floating === 200 && Math.abs(rs.equity - (80000 + 20 + 200)) < 1e-6 && Math.abs(rs.strategies.reduce((a, s) => a + s.total, 0) - 20) < 1e-6 && rs.positions.length === 1 && rs.trades.length === 3 && rs.ftmo.target === 8000,
    "Reference account (Tout-en-un 80k): realised gained/lost/net, floating, equity, per-strategy totals add up, FTMO target.");
  // 19/12/2026 : chaque sous-compte simule 80 000 € → un seul compte de 80 000 € (et non 480 000 €) ; état de chaque stratégie ; suivi du passage au réel.
  check(rs.ftmo.dayLimit === -4000 && rs.ftmo.maxLossLimit === -8000 && Math.abs(rs.balance - 80020) < 1e-6 && rs.readiness.trades === 3 && rs.readiness.since !== null && rs.readiness.since <= nowO - 3e6
    && rs.strategies.find(x => x.key === "gold-m15").wins === 1 && rs.strategies.find(x => x.key === "gold-m15").losses === 1 && rs.strategies.find(x => x.key === "gold-h1").status.text.startsWith("En position : vente"),
    "Reference account: one 80k account (sub-account P&L summed, not capitals), readiness, per-strategy status.");
  const baseSt = { ...mk([]), positions: [], rules: { ...closed.rules, cloudOverlay: { newsDayBlock: true } } };
  const tue = Date.parse("2026-12-15T06:00:00Z"), tue8 = Date.parse("2026-12-15T08:00:00Z"), tue12 = Date.parse("2026-12-15T12:00:00Z"), sat = Date.parse("2026-12-19T12:00:00Z"), fri21 = Date.parse("2026-12-18T21:10:00Z"), nfp = Date.parse("2027-01-08T15:00:00Z");
  check(rf.statusOf("range-usdjpy", baseSt, true, tue).text.startsWith("Attend l’ouverture de Londres") && rf.statusOf("range-usdjpy", baseSt, true, tue8).text === "Surveille la cassure du range d’Asie"
    && rf.statusOf("range-usdjpy", baseSt, true, tue12).text.includes("reprise demain") && rf.statusOf("gold-h1", baseSt, true, sat).tone === "gray" && rf.statusOf("gold-h1", baseSt, true, fri21).tone === "gray"
    && rf.statusOf("gold-h1", baseSt, true, nfp).text.includes("NFP") && rf.statusOf("gold-m15", { ...baseSt, rules: closed.rules }, true, nfp).text === "Attend un signal" && rf.statusOf("gold-h1", baseSt, false, tue).tone === "amber",
    "Strategy status: range window, weekend / Friday close, news day only where the filter is on, paused account.");
  // 23/12/2026 : notifications du compte 80k (bilan du soir / de la semaine) et alerte perte du jour à −2 %.
  const sumTue = push.overviewSummaryMessage(refStates, nowO), sumFri = push.overviewSummaryMessage(refStates, Date.UTC(2026, 11, 11, 22, 5));
  const lossStates = Object.fromEntries(Object.entries(refStates).map(([slot, a], i) => [slot, i === 0 ? { ...a, state: { ...a.state, day: { key: "2026-12-08", startBalance: 80000, blocked: false, blockedAt: null }, balance: 80000 - 1800, trades: [...a.state.trades, { ...a.state.trades[0], id: "big", pnlEUR: -1780, exitTime: nowO - 1e5 }] } } : a]));
  const warn = push.dayLossWarning(lossStates, nowO);
  check(sumTue.title.startsWith("📊 Bilan du jour") && sumTue.title.includes("compte 80k") && sumTue.body.includes("objectif FTMO") && sumFri.title.startsWith("📅 Bilan de la semaine")
    && push.dayLossWarning(refStates, nowO) === null && warn !== null && warn.title.includes("compte 80k") && warn.tag.startsWith("daywarn-"),
    "Push: evening summary of the 80k account (weekly on Friday); day-loss warning only past −2 %.");
  const ex = await vite.ssrLoadModule("/src/lib/pro/expectations.ts");
  const V = (wins, losses, streak, key = "gold-m15") => ex.verdictOf({ key, wins, losses, streak }).level;
  check(V(0, 0, 0) === "wait" && V(3, 4, 1) === "wait" && V(13, 17, 1) === "ok" && V(5, 25, 1) === "warn" && V(10, 10, 12) === "warn" && V(10, 10, 18) === "bad" && V(2, 7, 7, "range-usdjpy") === "bad" && ex.verdictOf({ key: "mix", wins: 1, losses: 1, streak: 0 }) === null
    && ex.worstVerdict([ex.verdictOf({ key: "range-eurusd", wins: 15, losses: 15, streak: 1 }), ex.verdictOf({ key: "range-gbpusd", wins: 3, losses: 9, streak: 8 })]).level === "bad",
    "Test comparison: too early under 20 trades, long streak warning, beyond worst tested streak = watch, low win rate flagged.");
  check(ov.strategyOfSlot("mix20-eurusd").def.key === "range-eurusd" && ov.strategyOfSlot("mix20-eurusd").inMix && ov.strategyOfSlot("asia-gbpusd-80k").tier === 80000, "Overview: all-in-one sub-accounts map to their strategy.");

  // Compte d'essai USD/CAD canal de régression H4 (26/12/2026)
  const swr = await vite.ssrLoadModule("/src/lib/paper/swing-pullback.ts");
  const gm26 = await vite.ssrLoadModule("/src/lib/paper/gold-m15-model.ts");
  const ar = await vite.ssrLoadModule("/src/lib/paper/asian-range.ts");
  const ccfg = swr.SWING_CONFIGS.USDCAD_REG_H4;
  check(ccfg.kind === "regression" && ccfg.channelBars === 75 && ccfg.regressionK === 2 && ccfg.atrMultiplier === 1.5 && ccfg.takeProfitR === 2, "réglages USD/CAD 75 / 2σ / 1,5 ATR / 2R");
  check(gm26.SWING_SLOTS["usdcad-h4"] === "USDCAD_REG_H4" && gm26.GOLD_SLOT_CAPITAL["usdcad-h4"] === 80000 && gm26.GOLD_SLOT_RISK["usdcad-h4"] === 0.25, "compte usdcad-h4 : 80k à 0,25 %");
  check(!gm26.MIX_SLOTS.includes("usdcad-h4"), "USD/CAD hors du Tout-en-un 80k");
  const H4c = 4 * 3600_000, tc0 = Date.UTC(2026, 0, 5);
  const flatc = Array.from({ length: 120 }, (_, i) => { const c = 1.35 + 0.0004 * Math.sin(i); return { time: tc0 + i * H4c, open: c, high: c + 0.0006, low: c - 0.0006, close: c }; });
  const jumpc = [...flatc, { time: tc0 + 120 * H4c, open: 1.35, high: 1.362, low: 1.3499, close: 1.361 }];
  const regSig = swr.regressionSignals(jumpc, ccfg, tc0 + 122 * H4c);
  check(regSig.length >= 1 && regSig.at(-1).side === 1 && regSig.at(-1).time === tc0 + 120 * H4c, "cassure du canal de régression vers le haut détectée");
  const cadc = ar.quoteToEurBars([{ time: tc0, open: 1.4, high: 1.4, low: 1.4, close: 1.4 }], [{ time: tc0, open: 1.1, high: 1.1, low: 1.1, close: 1.1 }], { quote: "CAD" });
  check(Math.abs(cadc[0].close - 1.54) < 1e-9, "conversion CAD → EUR : EUR/CAD = EUR/USD × USD/CAD");

  // Comptes d'essai USD/CHF (26/12/2026)
  const fcfg = swr.SWING_CONFIGS.USDCHF_EMA_H4, bcfg = swr.SWING_CONFIGS.USDCHF_BB_H4;
  check(fcfg.kind === "emacross" && fcfg.fastEma === 20 && fcfg.slowEma === 50 && fcfg.takeProfitR === 4 && bcfg.kind === "bbrebound" && bcfg.channelBars === 50 && bcfg.bbK === 2.5 && bcfg.takeProfitR === 2, "réglages USD/CHF EMA 20/50 4R et Bollinger 50 / 2,5σ 2R");
  check(gm26.SWING_SLOTS["usdchf-ema-h4"] === "USDCHF_EMA_H4" && gm26.SWING_SLOTS["usdchf-bb-h4"] === "USDCHF_BB_H4" && !gm26.MIX_SLOTS.includes("usdchf-ema-h4") && !gm26.MIX_SLOTS.includes("usdchf-bb-h4"), "comptes USD/CHF séparés du Tout-en-un");
  const down = Array.from({ length: 200 }, (_, i) => { const c = 0.9 - i * 0.0005; return { time: tc0 + i * H4c, open: c, high: c + 0.0004, low: c - 0.0004, close: c }; });
  const turn = [...down, ...Array.from({ length: 60 }, (_, i) => { const c = 0.8 + i * 0.002; return { time: tc0 + (200 + i) * H4c, open: c, high: c + 0.0004, low: c - 0.0004, close: c }; })];
  const emaSig = swr.emaCrossSignals(turn, fcfg, tc0 + 262 * H4c);
  check(emaSig.length === 1 && emaSig[0].side === 1 && emaSig[0].time > tc0 + 200 * H4c, "croisement EMA 20/50 haussier détecté une seule fois");
  const calm = Array.from({ length: 80 }, (_, i) => { const c = 0.9 + 0.0003 * Math.sin(i); return { time: tc0 + i * H4c, open: c, high: c + 0.0002, low: c - 0.0002, close: c }; });
  const dip = [...calm, { time: tc0 + 80 * H4c, open: 0.9, high: 0.9, low: 0.893, close: 0.894 }, { time: tc0 + 81 * H4c, open: 0.894, high: 0.9003, low: 0.894, close: 0.8999 }];
  const bb = swr.bollingerReboundSignals(dip, bcfg, tc0 + 83 * H4c);
  check(bb.length >= 1 && bb.at(-1).side === 1 && bb.at(-1).time === tc0 + 81 * H4c, "rebond Bollinger après sortie sous la bande basse");

  // Validation avant le réel (25/12/2026)
  const val = await vite.ssrLoadModule("/src/lib/pro/validation.ts");
  const r1 = val.openRisk([200, 200, 150], 81000, 80500, 80000);
  check(r1.atRisk === 550 && r1.worstDay === -50 && r1.dayRoom === 3950, "risque ouvert : pire cas du jour et marge FTMO");
  check(r1.totalRoom === 8450, "risque ouvert : marge sur la perte maximale");
  check(val.maxDrawdown([{ key: "a", entryTime: 1, exitTime: 1, pnl: 500 }, { key: "a", entryTime: 2, exitTime: 2, pnl: -800 }, { key: "a", entryTime: 3, exitTime: 3, pnl: 200 }]) === -800, "baisse maximale");
  const mon = Date.UTC(2026, 11, 7, 9), dayMs = 86_400_000;
  const win = [0, 1, 2, 3].map(i => ({ key: "gold-m15", entryTime: mon + i * dayMs, exitTime: mon + i * dayMs + 3600_000, pnl: 2100 }));
  const g1 = val.ghostChallenges(win, 80000, mon + 10 * dayMs);
  check(g1.length === 2 && g1[g1.length - 1].state === "passed" && g1[g1.length - 1].days === 4, "challenge fantôme réussi après 4 jours à +8 400 €");
  const lose = [{ key: "gold-m15", entryTime: mon, exitTime: mon + 3600_000, pnl: -2500 }, { key: "gold-m15", entryTime: mon + 2 * 3600_000, exitTime: mon + 3 * 3600_000, pnl: -1600 }];
  const g2 = val.ghostChallenges(lose, 80000, mon + dayMs);
  check(g2[0].state === "failed" && /jour/.test(g2[0].reason), "challenge fantôme échoué sur la perte du jour (−4 100 €)");
  check(val.ghostChallenges([], 80000, mon).length === 0, "aucun challenge fantôme sans trade");
  const o1 = val.passOdds(0, 500), o2 = val.passOdds(0, 500);
  check(o1.pass === o2.pass && o1.pass > 0.5 && o1.pass <= 1 && o1.pass + o1.fail <= 1, "probabilité de réussite reproductible et cohérente");
  check(val.passOdds(0, 200, [-5000, 0, 0, 0, 0, 0, 0]).fail === 1, "série perdante : échec certain");
  check(val.newsTagOf(Date.parse("2027-01-08T13:35:00Z")) === "Emploi US (NFP)", "annonce NFP reconnue");
  check(val.newsTagOf(Date.parse("2026-12-22T15:10:00Z")) === "10 h 00 New York", "heure fixe 10 h New York reconnue");
  check(val.newsTagOf(Date.parse("2026-12-22T12:00:00Z")) === null, "pas d'annonce à 7 h New York");
  const ns = val.newsStats([{ key: "x", entryTime: Date.parse("2026-12-22T15:10:00Z"), exitTime: 0, pnl: 100 }, { key: "x", entryTime: Date.parse("2026-12-22T12:00:00Z"), exitTime: 0, pnl: -50 }]);
  check(ns.tagged.length === 1 && ns.tagged[0].n === 1 && ns.other.pnl === -50, "statistiques annonces");
  const an = await vite.ssrLoadModule("/src/lib/pro/anomalies.ts");
  const st = { balance: 80000, account: { initialCapital: 80000 }, rules: { reference: { riskPercent: 0.25 } }, trades: [{ id: "t1", exitTime: mon, r: -2.6 }],
    positions: [{ id: "p1", side: 1, entry: 2000, sl: 2010, tp: 2040, riskEUR: 200, entryTime: mon }, { id: "p2", side: -1, entry: 2000, sl: 2010, tp: 1960, riskEUR: 400, entryTime: mon - 6 * dayMs }] };
  const tags = an.detectAnomalies("mix-gold", "Or M15", st, mon + 3600_000).map(x => x.tag);
  check(tags.includes("anomaly-mix-gold-p1-levels") && tags.includes("anomaly-mix-gold-p2-risk") && tags.includes("anomaly-mix-gold-p2-age") && tags.includes("anomaly-mix-gold-t1-loss"), "anomalies détectées");
  check(!tags.includes("anomaly-mix-gold-p2-levels") && !tags.includes("anomaly-mix-gold-p1-risk"), "pas de fausse anomalie");
  check(an.detectAnomalies("mix-gold", "Or M15", st, mon + 3 * dayMs).every(x => !x.tag.endsWith("t1-loss")), "vieux trades ignorés");
  const verdicts25 = await vite.ssrLoadModule("/src/lib/pro/expectations.ts");
  check(verdicts25.verdictOf({ key: "gold-h1", wins: 12, losses: 18, streak: 1, rSum: -12 }).short === "Gain moyen faible", "gain moyen trop faible signalé");
  check(verdicts25.verdictOf({ key: "gold-h1", wins: 12, losses: 18, streak: 1, rSum: 6 }).level === "ok", "gain moyen conforme");

  // Garde-fou quota des anciennes routes publiques (25/12/2026)
  const quota = await vite.ssrLoadModule("/server/utils/public-quota.ts");
  const t0 = Date.UTC(2026, 11, 25, 12);
  quota.guardPublicRefresh("test-a", 1, t0);
  quota.guardPublicRefresh("test-a", 1, t0 + 1000);
  let blocked = false;
  try { quota.guardPublicRefresh("test-a", 1, t0 + 2000); } catch (e) { blocked = e?.statusCode === 429 || e?.status === 429; }
  check(blocked, "3e rafraîchissement dans l'heure bloqué (429)");
  quota.guardPublicRefresh("test-a", 1, t0 + 3_700_000);
  check(true, "rafraîchissement autorisé après une heure");
  let dailyBlocked = false;
  try { for (let i = 0; i < 40; i++) quota.guardPublicRefresh(`test-d${i}`, 2, t0 + 4_000_000 + i); } catch { dailyBlocked = true; }
  check(dailyBlocked, "plafond journalier de crédits respecté");
  console.log(`Cloud extras checks passed: ${assertions} assertions.`);
} finally {
  await vite.close();
}
