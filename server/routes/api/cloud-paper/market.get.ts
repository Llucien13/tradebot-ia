import { defineHandler } from "nitro";
import { setResponseHeader } from "nitro/h3";
import { requireCloudPaperUser } from "../../../utils/cloud-paper";
import { readGoldMarket } from "../../../utils/cloud-paper-market";

// Bougies XAU/USD M15 enregistrées par le cycle (lecture seule, utilisateur connecté).
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { settings } = await requireCloudPaperUser(event);
  return readGoldMarket(settings);
});
