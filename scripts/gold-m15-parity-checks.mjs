// GOLD M15 checks, PAPER ONLY.
// 1. Parity: the TypeScript port must give exactly the frozen.py signals on the archived MT5 candles
//    (fixture produced by scripts/gold_m15_frozen_reference.py from src/ftmo/frozen.py).
// 2. Same check with M30/H4/D1 rebuilt from M15, as done in the Cloud engine.
// 3. Engine rules: costs, sizing, 2 positions / 1 %, 300 € daily block, sessions, weekend, expiry.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { createServer } from "vite";

const root = process.cwd();
const ARCHIVE = path.join(root, "src/ftmo/reference/TradeBot_FTMO_20K_EUR_Backtest_PAPER_2025_2026.zip");
const FIXTURE = path.join(root, "scripts/fixtures/gold-m15-frozen-signals.json");

function readZipEntries(buffer) {
  const entries = new Map();
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Archive zip illisible.");
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  for (let n = 0; n < count; n++) {
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    entries.set(name, () => {
      const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
      const data = buffer.subarray(start, start + size);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data);
      throw new Error(`Compression zip ${method} non prise en charge.`);
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function parseMt5Csv(text) {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split("\t").map(name => name.replace(/[<>]/g, "").toLowerCase());
  const col = name => header.indexOf(name);
  const [date, time, open, high, low, close] = ["date", "time", "open", "high", "low", "close"].map(col);
  return lines.slice(1).map(line => {
    const cells = line.split("\t");
    const stamp = `${cells[date].replaceAll(".", "-")}T${time >= 0 ? cells[time] : "00:00:00"}Z`;
    return { time: Date.parse(stamp), open: Number(cells[open]), high: Number(cells[high]), low: Number(cells[low]), close: Number(cells[close]) };
  }).sort((a, b) => a.time - b.time);
}

function compare(go, dist, bars, fixture) {
  const expected = new Map(fixture.signals.map(item => [Date.parse(`${item.t.replace(" ", "T")}Z`), item]));
  let mismatches = 0, maxDistError = 0;
  const examples = [];
  for (let i = 0; i < bars.length; i++) {
    const want = expected.get(bars[i].time);
    const side = want ? want.go : 0;
    if (go[i] !== side) {
      mismatches++;
      if (examples.length < 5) examples.push(`${new Date(bars[i].time).toISOString()} TS=${go[i]} frozen=${side}`);
    } else if (side) {
      maxDistError = Math.max(maxDistError, Math.abs(dist[i] - want.dist));
    }
  }
  return { mismatches, maxDistError, examples };
}

const vite = await createServer({
  configFile: false,
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  optimizeDeps: { noDiscovery: true, entries: [] },
  server: { middlewareMode: true },
  appType: "custom",
});

let assertions = 0;
const check = (condition, message) => { assert.ok(condition, message); assertions++; };

try {
  const signals = await vite.ssrLoadModule("/src/lib/paper/gold-m15-signals.ts");
  const fixture = JSON.parse(await readFile(FIXTURE, "utf8"));
  const zip = readZipEntries(await readFile(ARCHIVE));
  const frame = name => parseMt5Csv(zip.get(`lab/donnees/${name}.csv`)().toString("utf8"));
  const native = { m15: frame("m15"), m30: frame("m30"), h4: frame("h4"), d1: frame("d1") };
  check(native.m15.length === fixture.bars, `Same M15 candles as the fixture (${native.m15.length} vs ${fixture.bars}).`);

  const ported = signals.goldM15Signals(native);
  const nativeResult = compare(ported.go, ported.dist, native.m15, fixture);
  console.log(`Parité frozen.py (M30/H4/D1 MT5 natifs) : ${native.m15.length} bougies, ${fixture.signals.length} signaux attendus, écarts=${nativeResult.mismatches}, écart max distance SL=${nativeResult.maxDistError.toExponential(2)} USD`);
  if (nativeResult.examples.length) console.log("  exemples :", nativeResult.examples.join(" | "));
  check(nativeResult.mismatches === 0, "TypeScript signals must equal frozen.py on every archived M15 bar.");
  check(nativeResult.maxDistError < 1e-3, "Stop distances must equal frozen.py within 0.001 USD.");

  const rebuilt = signals.framesFromM15(native.m15);
  const rebuiltSignals = signals.goldM15Signals(rebuilt);
  const rebuiltResult = compare(rebuiltSignals.go, rebuiltSignals.dist, native.m15, fixture);
  console.log(`Parité frozen.py (M30/H4/D1 reconstruits depuis M15, méthode Cloud) : écarts=${rebuiltResult.mismatches} / ${native.m15.length} bougies`);
  if (rebuiltResult.examples.length) console.log("  exemples :", rebuiltResult.examples.join(" | "));
  check(rebuiltResult.mismatches === 0, "Higher timeframes rebuilt from M15 must reproduce the frozen.py signals.");

  const winter = Date.parse("2026-12-01T10:00:00Z"), summer = Date.parse("2026-07-01T10:00:00Z");
  check(signals.ftmoServerOffsetMs(winter) === 7200_000 && signals.ftmoServerOffsetMs(summer) === 10800_000, "FTMO server offset follows the confirmed GMT+2 / GMT+3 periods.");
  let refused = false;
  check(signals.ftmoServerOffsetMs(Date.parse("2027-01-04T10:00:00Z")) === 7200_000 && signals.ftmoServerOffsetMs(Date.parse("2027-03-14T06:59:00Z")) === 7200_000
    && signals.ftmoServerOffsetMs(Date.parse("2027-03-14T07:00:00Z")) === 10800_000 && signals.ftmoServerOffsetMs(Date.parse("2027-11-07T05:59:00Z")) === 10800_000,
    "Provisional 2027 periods follow the US daylight-saving rule (14 Mar / 7 Nov 2027).");
  try { signals.ftmoServerOffsetMs(Date.parse("2027-11-07T06:00:00Z")); } catch { refused = true; }
  check(refused, "No server offset is guessed outside the confirmed periods.");

  const engineChecks = await import("./gold-m15-engine-checks.mjs");
  await engineChecks.run(vite, check);
  console.log(`GOLD M15 checks passed: ${assertions} assertions.`);
} finally {
  await vite.close();
}
