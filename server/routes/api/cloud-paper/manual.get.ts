import { defineHandler } from "nitro";
import { setResponseHeader } from "nitro/h3";
import { requireCloudPaperUser } from "../../../utils/cloud-paper";
import { listManualTrades } from "../../../utils/cloud-manual";

// Trades manuels de l'utilisateur connecté.
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { id, settings } = await requireCloudPaperUser(event);
  return { trades: await listManualTrades(settings, id) };
});
