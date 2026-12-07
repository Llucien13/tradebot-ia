import { defineHandler } from "nitro";
import { getQuery, setResponseHeader } from "nitro/h3";
import { requireCloudPaperUser } from "../../../utils/cloud-paper";
import { readPushHistory } from "../../../utils/cloud-push";

/** Historique des notifications de l'utilisateur connecté (90 jours). PAPER uniquement. */
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { id, settings } = await requireCloudPaperUser(event);
  const query = getQuery(event);
  const raw = typeof query.limit === "string" ? Number(query.limit) : 100;
  const limit = Number.isInteger(raw) ? Math.min(200, Math.max(1, raw)) : 100;
  const before = typeof query.before === "string" && !Number.isNaN(Date.parse(query.before)) ? new Date(query.before).toISOString() : undefined;
  return { notifications: await readPushHistory(settings, id, limit, before) };
});
