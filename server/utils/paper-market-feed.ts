import { createError } from "nitro/h3";
import { z } from "zod";
import type { PaperCandle, PaperFeed, PaperTimeframe } from "../../src/lib/paper/model";
import type { GoldM15Feed } from "../../src/lib/paper/gold-m15-engine";

// Une seule liste pour le type et le contrôle des réponses (le 29/12, USD/CAD et USD/CHF manquaient au contrôle).
const TWELVE_SYMBOLS = ["XAU/USD", "EUR/USD", "XAG/USD", "USD/JPY", "GBP/USD", "USD/CAD", "USD/CHF"] as const;
type TwelveSymbol = (typeof TWELVE_SYMBOLS)[number];
const responseSchema = z.object({
  meta: z.object({ symbol: z.enum(TWELVE_SYMBOLS), interval: z.enum(["15min", "1h", "4h", "1day"]) }),
  values: z.array(z.object({
    datetime: z.string().regex(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/),
    open: z.coerce.number().finite().positive(),
    high: z.coerce.number().finite().positive(),
    low: z.coerce.number().finite().positive(),
    close: z.coerce.number().finite().positive(),
  })).min(2).max(5000),
});

let cache: { data: PaperFeed; expires: number } | null = null;
let pending: Promise<PaperFeed> | null = null;
let retryAfter = 0;

async function load(timeframe: PaperTimeframe, apiKey: string): Promise<PaperCandle[]> {
  return loadSeries("XAU/USD", timeframe, 2000, apiKey);
}

type TwelveInterval = "15min" | "1h" | "4h" | "1day";

// One Twelve Data credit per call, whatever the outputsize.
async function loadSeries(symbol: TwelveSymbol, timeframe: TwelveInterval, outputsize: number, apiKey: string): Promise<PaperCandle[]> {
  const url = new URL("https://api.twelvedata.com/time_series");
  url.search = new URLSearchParams({
    symbol,
    interval: timeframe,
    outputsize: String(outputsize),
    timezone: "UTC",
    order: "ASC",
    format: "JSON",
  }).toString();

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `apikey ${apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw createError({ statusCode: 503, statusMessage: `Twelve Data ${symbol} ${timeframe} inaccessible. Aucun signal ou trade de remplacement.` });
  }
  if (!response.ok) {
    throw createError({
      statusCode: response.status === 429 ? 429 : 502,
      statusMessage: response.status === 429
        ? "Quota Twelve Data atteint. Le moteur paper est suspendu jusqu’à récupération de données réelles."
        : `Twelve Data refuse ${symbol} ${timeframe}. Vérifiez les droits de votre offre.`,
    });
  }

  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw createError({ statusCode: 502, statusMessage: "Réponse Twelve Data illisible. Aucun mode DEMO." });
  }
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success || parsed.data.meta.interval !== timeframe || parsed.data.meta.symbol !== symbol) {
    throw createError({
      statusCode: 422,
      statusMessage: `Bougies Twelve Data ${symbol} ${timeframe} indisponibles ou invalides (abonnement, quota ou profondeur historique). Aucun prix inventé.`,
    });
  }

  const candles = parsed.data.values.map(candle => ({
    time: Date.parse(candle.datetime.length === 10 ? `${candle.datetime}T00:00:00Z` : `${candle.datetime.replace(" ", "T")}Z`),
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  })).sort((a, b) => a.time - b.time);
  if (!candles.every((candle, index) =>
    Number.isFinite(candle.time)
    && candle.time <= Date.now()
    && candle.high >= Math.max(candle.open, candle.close)
    && candle.low <= Math.min(candle.open, candle.close)
    && (!index || candle.time > candles[index - 1].time))) {
    throw createError({ statusCode: 502, statusMessage: `Historique ${symbol} ${timeframe} incohérent. Simulation bloquée.` });
  }
  return candles;
}

export async function getPaperMarketFeed(apiKey: string, beforeRefresh?: () => void): Promise<PaperFeed> {
  if (cache && cache.expires > Date.now()) return cache.data;
  if (pending) return pending;
  beforeRefresh?.();
  if (retryAfter > Date.now()) {
    throw createError({ statusCode: 429, statusMessage: "Historique paper indisponible récemment. Attendez une minute avant de réessayer." });
  }

  pending = Promise.all([load("1h", apiKey), load("4h", apiKey)])
    .then(([hour, fourHours]) => {
      const data: PaperFeed = { source: "TWELVE_DATA", fetchedAt: Date.now(), series: { "1h": hour, "4h": fourHours } };
      cache = { data, expires: Date.now() + 300000 };
      return data;
    })
    .catch(error => {
      retryAfter = Date.now() + 60000;
      throw error;
    })
    .finally(() => { pending = null; });
  return pending;
}

let goldCache: { data: GoldM15Feed; expires: number } | null = null;
let goldPending: Promise<GoldM15Feed> | null = null;
let goldRetryAfter = 0;

/**
 * GOLD M15 Cloud feed: XAU/USD 15min (5000 bars, ~52 trading days, enough for EMA200 and D1 momentum)
 * and EUR/USD 15min for the EUR conversion. 2 credits per cycle; M30/H4/D1 are rebuilt from M15.
 */
export async function getGoldM15Feed(apiKey: string): Promise<GoldM15Feed> {
  if (goldCache && goldCache.expires > Date.now()) return goldCache.data;
  if (goldPending) return goldPending;
  if (goldRetryAfter > Date.now()) {
    throw createError({ statusCode: 429, statusMessage: "Flux GOLD M15 indisponible récemment. Nouvel essai au prochain cycle." });
  }
  goldPending = Promise.all([loadSeries("XAU/USD", "15min", 5000, apiKey), loadSeries("EUR/USD", "15min", 5000, apiKey)])
    .then(([xau, eurusd]) => {
      const data: GoldM15Feed = { source: "TWELVE_DATA", fetchedAt: Date.now(), xau, eurusd };
      goldCache = { data, expires: Date.now() + 60000 };
      return data;
    })
    .catch(error => {
      goldRetryAfter = Date.now() + 60000;
      throw error;
    })
    .finally(() => { goldPending = null; });
  return goldPending;
}

/**
 * Compte d'essai « repli dans la tendance » EUR/USD H4 : bougies H1 regroupées en H4 UTC côté serveur
 * (Twelve Data découpe ses H4 sur d'autres horaires). 1 crédit par cycle, seulement si le compte est actif.
 */
export async function getSwingCandles(symbol: "EUR/USD", interval: "1h", apiKey: string) {
  // 5 000 bougies H1 ≈ 208 jours ≈ 1 250 bougies H4 : assez pour l'EMA200 H4.
  return loadSeries(symbol, interval, 5000, apiKey);
}

/**
 * Comptes d'essai « cassure du range asiatique » : M15 USD/JPY ou GBP/USD (1 crédit par marché et par cycle,
 * seulement pendant la fenêtre utile ou avec une position ouverte). 5 000 bougies : le moteur exige 1 000 bougies
 * clôturées et l'historique couvre largement un week-end ou quelques cycles sautés.
 */
export async function getAsiaCandles(symbol: "USD/JPY" | "GBP/USD" | "USD/CAD" | "USD/CHF", apiKey: string) {
  return loadSeries(symbol, "15min", 5000, apiKey);
}

export function getTwelveDataApiKey(runtimeKey = ""): string {
  const apiKey = process.env.TWELVE_DATA_API_KEY?.trim() || runtimeKey.trim();
  if (!apiKey) {
    throw createError({ statusCode: 503, statusMessage: "Twelve Data n’est pas configuré. Aucun signal ni trade paper ne peut être généré." });
  }
  return apiKey;
}
