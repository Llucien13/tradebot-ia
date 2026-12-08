import { defineHandler } from "nitro";
import { getQuery, setResponseHeader } from "nitro/h3";
import { requireCloudPaperUser } from "../../../utils/cloud-paper";
import { CHART_SYMBOLS, readGoldMarket, type ChartSymbol } from "../../../utils/cloud-paper-market";

// Bougies M15 enregistrées par le cycle (or, EUR/USD, USD/JPY, GBP/USD), lecture seule, utilisateur connecté.
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { settings } = await requireCloudPaperUser(event);
  const asked = getQuery(event).symbol;
  const symbol: ChartSymbol = typeof asked === "string" && (CHART_SYMBOLS as readonly string[]).includes(asked) ? asked as ChartSymbol : "XAU/USD";
  return readGoldMarket(settings, symbol);
});
