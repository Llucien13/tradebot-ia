import { defineHandler } from "nitro";
import { createError, readBody, setResponseHeader } from "nitro/h3";
import { z } from "zod";
import { requireCloudPaperUser } from "../../../utils/cloud-paper";
import { closeManualTrade, createManualTrade, deleteManualTrade, listManualTrades, manualCloseSchema, manualCreateSchema } from "../../../utils/cloud-manual";

// Ajout, clôture et suppression d'un trade manuel (journal uniquement : aucun ordre n'est envoyé).
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), trade: manualCreateSchema }),
  z.object({ action: z.literal("close"), close: manualCloseSchema }),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }),
]);

export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { id, settings } = await requireCloudPaperUser(event);
  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) throw createError({ statusCode: 422, statusMessage: "Trade manuel invalide : vérifiez les champs." });
  const body = parsed.data;
  if (body.action === "create") await createManualTrade(settings, id, body.trade);
  else if (body.action === "close") await closeManualTrade(settings, id, body.close);
  else await deleteManualTrade(settings, id, body.id);
  return { trades: await listManualTrades(settings, id) };
});
