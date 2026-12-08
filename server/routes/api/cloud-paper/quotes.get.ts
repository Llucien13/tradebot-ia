import { defineHandler } from "nitro";
import { setResponseHeader } from "nitro/h3";
import { requireCloudPaperUser } from "../../../utils/cloud-paper";
import { CHART_SYMBOLS, readGoldMarket } from "../../../utils/cloud-paper-market";

const parisMidnight = (sec: number) => {
  const key = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(sec * 1000);
  // Minuit Paris = 23:00 UTC la veille en hiver, 22:00 UTC en été.
  const utc = Date.parse(`${key}T00:00:00Z`) / 1000;
  const offset = new Date(utc * 1000).toLocaleString("en-US", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false });
  return utc - Number(offset) * 3600;
};

/** Observation du marché (façon MT5) : dernier prix, variation et plus haut / plus bas du jour (heure de Paris) des 4 marchés. Lecture seule. */
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { settings } = await requireCloudPaperUser(event);
  const quotes = await Promise.all(CHART_SYMBOLS.map(async symbol => {
    try {
      const m = await readGoldMarket(settings, symbol);
      const c = m.candles as unknown as number[][];
      if (!c.length) return { symbol, last: null, change: null, high: null, low: null, time: null };
      const lastBar = c[c.length - 1], start = parisMidnight(lastBar[0]);
      const today = c.filter(b => b[0] >= start), before = c.filter(b => b[0] < start);
      const ref = before.length ? before[before.length - 1][4] : today[0]?.[1] ?? lastBar[1];
      return {
        symbol, last: lastBar[4], change: lastBar[4] - ref, changePct: ref ? (lastBar[4] - ref) / ref * 100 : null,
        high: today.length ? Math.max(...today.map(b => b[2])) : null, low: today.length ? Math.min(...today.map(b => b[3])) : null,
        time: lastBar[0] * 1000,
      };
    } catch { return { symbol, last: null, change: null, high: null, low: null, time: null }; }
  }));
  return { at: Date.now(), quotes };
});
