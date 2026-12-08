import { createError } from "nitro/h3";
import { z } from "zod";
import { serviceRequest } from "./cloud-paper";
import type { GoldM15Feed } from "../../src/lib/paper/gold-m15-engine";

// Bougies M15 XAU/USD pour le graphique de l'application. PAPER uniquement, LIVE OFF.
// On n'enregistre que des bougies déjà téléchargées par le cycle (aucun crédit Twelve Data en plus).
type Settings = Parameters<typeof serviceRequest>[0];

const MARKET_ID = "XAU/USD:M15";
const M15_MS = 15 * 60_000;
/** ~31 jours de cotation : assez pour M15, M30, H4 et une soixantaine de bougies D1. */
export const MARKET_MAX_BARS = 3000;

/** Format compact : [ouverture UTC en secondes, open, high, low, close]. */
export type MarketBar = [number, number, number, number, number];

const marketRowSchema = z.object({
  candles: z.array(z.tuple([z.number().int().positive(), z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive()])),
  last_bar: z.string().nullable(),
  updated_at: z.string(),
});

/** Marchés affichés dans l'appli (08/12/2026 : graphiques forex en plus de l'or). */
export const CHART_SYMBOLS = ["XAU/USD", "EUR/USD", "USD/JPY", "GBP/USD"] as const;
export type ChartSymbol = typeof CHART_SYMBOLS[number];
const DIGITS: Record<ChartSymbol, number> = { "XAU/USD": 3, "EUR/USD": 5, "USD/JPY": 3, "GBP/USD": 5 };
const roundTo = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
const marketId = (symbol: ChartSymbol) => symbol === "XAU/USD" ? MARKET_ID : `${symbol}:M15`;

type Candle = GoldM15Feed["xau"][number];

/** Garde uniquement les bougies clôturées au moment du téléchargement. */
export function closedMarketBars(feed: GoldM15Feed, maxBars = MARKET_MAX_BARS, symbol: ChartSymbol = "XAU/USD", bars: Candle[] = feed.xau): MarketBar[] {
  const d = DIGITS[symbol];
  return bars
    .filter(candle => candle.time + M15_MS <= feed.fetchedAt)
    .slice(-maxBars)
    .map(candle => [Math.round(candle.time / 1000), roundTo(candle.open, d), roundTo(candle.high, d), roundTo(candle.low, d), roundTo(candle.close, d)]);
}

/** Enregistre des bougies déjà téléchargées par le cycle (aucun crédit en plus). */
export async function saveMarket(settings: Settings, feed: GoldM15Feed, symbol: ChartSymbol, bars: Candle[]): Promise<number> {
  const candles = closedMarketBars(feed, MARKET_MAX_BARS, symbol, bars);
  if (!candles.length) return 0;
  await serviceRequest(settings, "cloud_paper_market?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: marketId(symbol),
      candles,
      last_bar: new Date(candles[candles.length - 1][0] * 1000).toISOString(),
      updated_at: new Date(feed.fetchedAt).toISOString(),
    }),
  });
  return candles.length;
}

export const saveGoldMarket = (settings: Settings, feed: GoldM15Feed) => saveMarket(settings, feed, "XAU/USD", feed.xau);

/** Heure du dernier enregistrement des bougies (sans les bougies) : sert de « dernier passage du bot ». */
export async function readMarketUpdatedAt(settings: Settings, symbol: ChartSymbol = "XAU/USD"): Promise<string | null> {
  const rows = await serviceRequest<unknown>(settings, `cloud_paper_market?select=updated_at&id=eq.${encodeURIComponent(marketId(symbol))}&limit=1`);
  const first = Array.isArray(rows) ? rows[0] as { updated_at?: unknown } | undefined : undefined;
  return typeof first?.updated_at === "string" ? first.updated_at : null;
}

export async function readGoldMarket(settings: Settings, symbol: ChartSymbol = "XAU/USD") {
  const rows = await serviceRequest<unknown>(
    settings,
    `cloud_paper_market?select=candles,last_bar,updated_at&id=eq.${encodeURIComponent(marketId(symbol))}&limit=1`,
  );
  if (!Array.isArray(rows)) throw createError({ statusCode: 502, statusMessage: `Bougies ${symbol} invalides dans le stockage.` });
  if (!rows.length) return { symbol, timeframe: "M15", candles: [] as MarketBar[], lastBar: null, updatedAt: null };
  const parsed = marketRowSchema.safeParse(rows[0]);
  if (!parsed.success) throw createError({ statusCode: 502, statusMessage: `Bougies ${symbol} invalides dans le stockage.` });
  return {
    symbol,
    timeframe: "M15",
    candles: parsed.data.candles as MarketBar[],
    lastBar: parsed.data.last_bar,
    updatedAt: parsed.data.updated_at,
  };
}
