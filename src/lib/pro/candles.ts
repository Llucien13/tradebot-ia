import type { CloudMarketBar } from "@/lib/cloud-paper-api";
import { ftmoServerOffsetMs } from "@/lib/paper/gold-m15-signals";

// Agrégation M15 -> M30 / H4 / D1 en heure serveur FTMO (même découpage que le moteur), pour l'affichage.

export type ChartTimeframe = "M15" | "M30" | "H4" | "D1";
export const CHART_TIMEFRAMES: ChartTimeframe[] = ["M15", "M30", "H4", "D1"];
const BUCKET_MS: Record<ChartTimeframe, number> = { M15: 15 * 60_000, M30: 30 * 60_000, H4: 4 * 3600_000, D1: 24 * 3600_000 };

export interface ChartBar { time: number; open: number; high: number; low: number; close: number }

function serverOffset(utcMs: number) {
  try { return ftmoServerOffsetMs(utcMs); } catch { return 7200_000; } // affichage seulement
}

/** `time` des barres = ouverture UTC en secondes de la première M15 du groupe. */
export function aggregateBars(m15: CloudMarketBar[], timeframe: ChartTimeframe): ChartBar[] {
  const size = BUCKET_MS[timeframe];
  const out: ChartBar[] = [];
  let currentBucket = Number.NaN;
  for (const [t, open, high, low, close] of m15) {
    const utc = t * 1000;
    const bucket = Math.floor((utc + serverOffset(utc)) / size);
    const last = out[out.length - 1];
    if (last && bucket === currentBucket) {
      last.high = Math.max(last.high, high);
      last.low = Math.min(last.low, low);
      last.close = close;
    } else {
      out.push({ time: t, open, high, low, close });
      currentBucket = bucket;
    }
  }
  return out;
}

export function ema(bars: ChartBar[], period: number): { time: number; value: number }[] {
  const alpha = 2 / (period + 1);
  const out: { time: number; value: number }[] = [];
  let value = Number.NaN;
  bars.forEach((bar, i) => {
    value = i === 0 ? bar.close : alpha * bar.close + (1 - alpha) * value;
    if (i >= period - 1) out.push({ time: bar.time, value });
  });
  return out;
}

const parisFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Décale un horodatage UTC (s) pour que le graphique (qui affiche l'UTC) montre l'heure de Paris. */
export function toParisChartTime(utcSeconds: number) {
  const p = Object.fromEntries(parisFormatter.formatToParts(new Date(utcSeconds * 1000)).map(x => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute)) / 1000;
}
