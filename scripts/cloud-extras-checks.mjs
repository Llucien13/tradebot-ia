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

  console.log(`Cloud extras checks passed: ${assertions} assertions.`);
} finally {
  await vite.close();
}
