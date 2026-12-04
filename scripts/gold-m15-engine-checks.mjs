// GOLD M15 Cloud engine rules on synthetic candles (signals injected, prices controlled). PAPER ONLY.
import { readFile } from "node:fs/promises";
import path from "node:path";

const M15 = 15 * 60_000;
const T0 = Date.parse("2026-11-02T00:00:00Z"); // Monday, FTMO server GMT+2 period
const BARS = 1400;
const at = (day, hhmm) => { const [h, m] = hhmm.split(":").map(Number); return T0 + day * 86400_000 + (h * 60 + m) * 60_000; };

function feed(overrides = {}, { fx = 1.15, noFx = false } = {}) {
  const xau = Array.from({ length: BARS }, (_, k) => {
    const time = T0 + k * M15;
    return { time, open: 2000, high: 2000, low: 2000, close: 2000, ...overrides[time] };
  });
  const eurusd = noFx ? [] : xau.map(bar => ({ time: bar.time, open: fx, high: fx, low: fx, close: fx }));
  return { source: "TWELVE_DATA", fetchedAt: T0 + BARS * M15, xau, eurusd };
}

function signalsAt(map) {
  return closed => {
    const go = new Int8Array(closed.length);
    const dist = new Float32Array(closed.length);
    closed.forEach((bar, i) => { const s = map[bar.time]; if (s) { go[i] = s.side; dist[i] = s.dist; } });
    return { go, dist };
  };
}

export async function run(vite, check) {
  const [model, engine, cloudState, cloudApi] = await Promise.all([
    vite.ssrLoadModule("/src/lib/paper/gold-m15-model.ts"),
    vite.ssrLoadModule("/src/lib/paper/gold-m15-engine.ts"),
    vite.ssrLoadModule("/server/utils/cloud-paper-state.ts"),
    vite.ssrLoadModule("/server/utils/cloud-paper.ts"),
  ]);
  const fresh = (cursor, running = true) => {
    const state = model.createGoldM15State(20000, T0);
    return { ...state, running, startedAt: running ? T0 : null, resumedAt: running ? T0 : null, cursor };
  };
  const advance = (state, overrides, map, opts) => engine.advanceGoldM15(state, feed(overrides, opts), { now: T0 + BARS * M15, signals: signalsAt(map) });
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  const R = model.GOLD_M15_RULES;

  check(engine.goldFeePerLotUSD(model.goldRulesSnapshot()) === 46, "Costs per lot: (spread 0.30 + 2 x slippage 0.05) x 100 oz + 2 x 3 USD commission = 46 USD.");
  check(R.reference.takeProfitR === 2.5 && R.reference.expiryBars === 32 && R.reference.riskPercent === 0.5 && R.reference.atrStopMultiplier === 2.5, "Reference: TP 2.5R, expiry 32 M15 bars, risk 0.5 %, SL 2.5 x ATR14.");
  check(R.cloudOverlay.maxPositions === 2 && R.cloudOverlay.maxOpenRiskPercent === 1 && R.cloudOverlay.dailyLossBlockEUR === 300, "Cloud overlay: 2 positions, 1 % open risk, 300 € daily block.");
  check(R.cloudOverlay.newsFilter === "NFP_CPI_FOMC_30MIN", "The news filter (NFP, CPI, FOMC ±30 min) is active in the account rules.");
  const news = await vite.ssrLoadModule("/src/lib/paper/gold-m15-news.ts");
  const nfp = Date.parse("2026-12-04T13:30:00Z");
  check(news.NEWS_EVENTS.some(e => e.kind === "NFP" && e.timeUTC === nfp), "NFP of 4 Dec 2026 at 08:30 New York = 13:30 UTC.");
  check(news.newYorkToUTC("2027-03-17", "14:00") === Date.parse("2027-03-17T18:00:00Z") && news.newYorkToUTC("2027-01-27", "14:00") === Date.parse("2027-01-27T19:00:00Z"), "New York -> UTC follows US daylight saving (FOMC 14:00 ET = 19:00 UTC in winter, 18:00 UTC from 14 Mar 2027).");
  check(news.newsBlocking(nfp - 30 * 60_000)?.kind === "NFP" && news.newsBlocking(nfp + 30 * 60_000)?.kind === "NFP" && news.newsBlocking(nfp - 31 * 60_000) === null && news.newsBlocking(nfp + 31 * 60_000) === null, "News window: entries blocked exactly from 30 min before to 30 min after.");
  const sigNews = model.createGoldM15State(20000, nfp - 1400 * M15);
  check(engine && sigNews.rules.cloudOverlay.newsFilter === "NFP_CPI_FOMC_30MIN", "New GOLD M15 accounts store the active news filter in their rules.");
  check(model.GOLD_M15_CREDITS.perDay <= model.GOLD_M15_CREDITS.dailyLimit && model.GOLD_M15_CREDITS.perDay === 194, `Twelve Data: ${model.GOLD_M15_CREDITS.perDay} credits/day (2 x (96 + 1 Vercel cycle)) <= 800.`);

  // A. Entry at the next M15 open, sizing on 20 000 €, TP 2.5R, P&L with costs and EUR/USD.
  const tue10 = at(1, "10:00");
  const a0 = fresh(tue10 - M15);
  const a = advance(a0, { [tue10 + M15]: { high: 2025.5, close: 2010 } }, { [tue10]: { side: 1, dist: 10 } });
  const tradeA = a.trades[0];
  check(a.trades.length === 1 && tradeA.entry === 2000 && tradeA.sl === 1990 && tradeA.tp === 2025, "Entry at the M15 open, SL = entry - dist, TP = entry + 2.5 x dist.");
  check(tradeA.lots === 0.1 && tradeA.riskEUR <= 100 && close(tradeA.riskEUR, 0.1 * 1046 / 1.15), "0.5 % of 20 000 € including costs gives 0.10 lot (risk 90.96 €).");
  check(tradeA.reason === "TP" && tradeA.exit === 2025 && close(tradeA.pnlUSD, 245.4) && close(tradeA.pnlEUR, 245.4 / 1.15), "TP exit: 25 USD x 10 oz - 4.60 USD costs, converted at EUR/USD.");
  check(close(a.balance, 20000 + 245.4 / 1.15), "Balance equals initial capital plus closed P&L.");
  const eventsA = cloudState.cloudGoldEventsForCycle(a0, a);
  check(eventsA.map(e => e.event_type).join() === "SIGNAL,POSITION_OPENED,POSITION_CLOSED", "One cycle journals the signal, the opening and the closing.");
  const replay = engine.advanceGoldM15(a, feed({ [tue10 + M15]: { high: 2025.5, close: 2010 } }), { now: T0 + BARS * M15, signals: signalsAt({ [tue10]: { side: 1, dist: 10 } }) });
  check(replay.lastCycle.barsProcessed === 0 && cloudState.cloudGoldEventsForCycle(a, replay).length === 0, "A replayed cycle processes no bar twice and journals nothing twice.");

  // B. Two positions maximum, then 32-bar expiry.
  const b = advance(fresh(tue10 - M15), {}, { [tue10]: { side: 1, dist: 10 }, [tue10 + M15]: { side: -1, dist: 10 }, [tue10 + 2 * M15]: { side: 1, dist: 10 } });
  check(b.trades.length === 2 && b.signals[2].decision === "REFUSED" && b.signals[2].reasons.some(r => r.includes("2 positions")), "A third simultaneous signal is refused (2 positions max, 1 % open risk).");
  check(b.trades[0].reason === "TIME" && b.trades[0].exitTime === tue10 + 32 * M15 && b.trades[0].barsHeld === 32, "Expiry after 32 M15 bars, exit at the close of the 32nd bar.");
  check(close(b.trades[0].pnlEUR, -4.6 / 1.15), "A flat expiry costs exactly the round-trip costs.");

  // C. Sessions, Friday and weekend.
  const c = advance(fresh(at(1, "04:45")), {}, { [at(1, "05:00")]: { side: 1, dist: 10 } });
  check(c.positions.length === 0 && c.trades.length === 0 && c.signals[0].reasons.some(r => r.includes("Hors sessions")), "No entry outside London / New York sessions.");
  const friLate = at(4, "19:30"), fri18 = at(4, "18:00");
  const d = advance(fresh(fri18 - M15), {}, { [fri18]: { side: 1, dist: 10 }, [friLate]: { side: -1, dist: 10 } });
  check(d.signals[1].decision === "REFUSED" && d.signals[1].reasons.some(r => r.includes("Vendredi")), "No entry close to the Friday close.");
  check(d.trades[0].reason === "WEEKEND_CLOSE" && d.trades[0].exitTime === at(4, "21:00"), "No position kept over the weekend: closed at the 20:45 UTC bar close.");
  check(d.signals.length === 2 && !d.trades.some(t => new Date(t.entryTime).getUTCDay() % 6 === 0), "No position opened on Saturday or Sunday.");

  // D. Gap and same-bar rules from the reference.
  const e = advance(fresh(tue10 - M15), { [tue10 + M15]: { open: 1985, high: 1986, low: 1980, close: 1984 } }, { [tue10]: { side: 1, dist: 10 } });
  check(e.trades[0].reason === "SL_GAP" && e.trades[0].exit === 1985, "A gap through the stop exits at the real open, not at the stop.");
  const f = advance(fresh(tue10 - M15), { [tue10]: { low: 1989, high: 2026 } }, { [tue10]: { side: 1, dist: 10 } });
  check(f.trades[0].reason === "SL" && f.trades[0].exit === 1990, "When SL and TP are both touched on one bar, SL is counted first.");

  // E. 300 € daily loss: blocks new entries until the next Paris day (positions are not force-closed).
  const g = advance(fresh(tue10 - M15), { [tue10 + M15]: { open: 1960, high: 1961, low: 1955, close: 1958 } }, { [tue10]: { side: 1, dist: 10 }, [at(1, "11:00")]: { side: 1, dist: 10 }, [at(2, "10:00")]: { side: 1, dist: 10 } });
  check(g.trades[0].pnlEUR <= -300 && g.signals[1].reasons.some(r => r.includes("Perte du jour")), "After a 300 € loss in the day, new entries are blocked.");
  check(g.signals[2].decision === "OPENED", "The daily block is lifted on the next day (Europe/Paris).");

  // F. Not started, first cycle, missing FX.
  const h = advance(fresh(tue10 - M15, false), {}, { [tue10]: { side: 1, dist: 10 } });
  check(h.positions.length === 0 && h.trades.length === 0 && h.signals[0].decision === "NOT_RUNNING", "A stopped engine journals signals but never opens a position.");
  const first = advance({ ...fresh(null) }, {}, { [tue10]: { side: 1, dist: 10 } });
  check(first.lastCycle.barsProcessed === 0 && first.cursor === T0 + (BARS - 1) * M15, "First cycle after start: no retroactive trade, cursor on the last closed bar.");
  let fxRefused = false;
  try { advance(fresh(tue10 - M15), {}, { [tue10]: { side: 1, dist: 10 } }, { noFx: true }); } catch (error) { fxRefused = /EUR\/USD/.test(error.message); }
  check(fxRefused, "Without a real EUR/USD rate the cycle is refused (no invented rate).");

  // G. Storage validation accepts GOLD M15 rows and keeps legacy rows working.
  const row = { user_id: "00000000-0000-4000-8000-000000000002", revision: 3, state: a, strategy: model.goldRulesSnapshot(), running: true, updated_at: new Date(T0).toISOString() };
  const validated = cloudApi.validateCloudPaperRow(row);
  check(validated.kind === "GOLD_M15" && validated.state.trades.length === 1, "Cloud storage validates GOLD M15 accounts.");
  let corrupted = false;
  try { cloudApi.validateCloudPaperRow({ ...row, state: { ...a, balance: a.balance + 1 } }); } catch (error) { corrupted = error.statusCode === 503; }
  check(corrupted, "A GOLD M15 balance that does not match its trades is rejected.");

  const sources = ["src/lib/paper/gold-m15-signals.ts", "src/lib/paper/gold-m15-engine.ts", "src/lib/paper/gold-m15-model.ts", "server/routes/api/cloud-paper/cycle.get.ts", "server/utils/paper-market-feed.ts"];
  const text = (await Promise.all(sources.map(file => readFile(path.join(process.cwd(), file), "utf8")))).join("\n");
  check(!/\b(?:order_send|order_send_async|mt5\.order_send|trade\.buy|trade\.sell)\b/i.test(text), "GOLD M15 modules contain no order-submission API.");
  console.log(`Moteur GOLD M15 : ${engine.goldFeePerLotUSD(model.goldRulesSnapshot())} USD de frais/lot, ${model.GOLD_M15_CREDITS.perDay} crédits Twelve Data/jour.`);
}
