import { defineHandler } from "nitro";
import { setResponseHeader } from "nitro/h3";
import { requireCloudPaperUser, serviceRequest } from "../../../utils/cloud-paper";
import { listManualTrades } from "../../../utils/cloud-manual";

// Export complet (25/12/2026) : comptes PAPER (état, trades, positions) et trades manuels de l'utilisateur connecté,
// en JSON, pour garder une copie chez soi. Lecture seule.
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { id, settings } = await requireCloudPaperUser(event);
  const accounts = await serviceRequest<unknown[]>(settings, `cloud_paper_accounts?select=slot,kind,running,state,updated_at&user_id=eq.${encodeURIComponent(id)}&order=slot.asc`);
  return { exportedAt: new Date().toISOString(), mode: "PAPER", accounts, manualTrades: await listManualTrades(settings, id) };
});
