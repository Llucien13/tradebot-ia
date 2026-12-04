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

const round = (value: number) => Math.round(value * 1000) / 1000;

/** Garde uniquement les bougies clôturées au moment du téléchargement. */
export function closedMarketBars(feed: GoldM15Feed, maxBars = MARKET_MAX_BARS): MarketBar[] {
  return feed.xau
    .filter(candle => candle.time + M15_MS <= feed.fetchedAt)
    .slice(-maxBars)
    .map(candle => [Math.round(candle.time / 1000), round(candle.open), round(candle.high), round(candle.low), round(candle.close)]);
}

export async function saveGoldMarket(settings: Settings, feed: GoldM15Feed): Promise<number> {
  const candles = closedMarketBars(feed);
  if (!candles.length) return 0;
  await serviceRequest(settings, "cloud_paper_market?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: MARKET_ID,
      candles,
      last_bar: new Date(candles[candles.length - 1][0] * 1000).toISOString(),
      updated_at: new Date(feed.fetchedAt).toISOString(),
    }),
  });
  return candles.length;
}

export async function readGoldMarket(settings: Settings) {
  const rows = await serviceRequest<unknown>(
    settings,
    `cloud_paper_market?select=candles,last_bar,updated_at&id=eq.${encodeURIComponent(MARKET_ID)}&limit=1`,
  );
  if (!Array.isArray(rows)) throw createError({ statusCode: 502, statusMessage: "Bougies XAU/USD invalides dans le stockage." });
  if (!rows.length) return { symbol: "XAU/USD", timeframe: "M15", candles: [] as MarketBar[], lastBar: null, updatedAt: null };
  const parsed = marketRowSchema.safeParse(rows[0]);
  if (!parsed.success) throw createError({ statusCode: 502, statusMessage: "Bougies XAU/USD invalides dans le stockage." });
  return {
    symbol: "XAU/USD",
    timeframe: "M15",
    candles: parsed.data.candles as MarketBar[],
    lastBar: parsed.data.last_bar,
    updatedAt: parsed.data.updated_at,
  };
}
