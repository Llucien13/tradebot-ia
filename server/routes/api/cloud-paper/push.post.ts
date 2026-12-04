import { defineHandler } from "nitro";
import { createError, getHeader, readBody, setResponseHeader } from "nitro/h3";
import { z } from "zod";
import { requireCloudPaperUser } from "../../../utils/cloud-paper";
import { countPushSubscriptions, deletePushSubscription, pushSubscriptionSchema, savePushSubscription, sendPushToUser } from "../../../utils/cloud-push";

// Abonnement, désabonnement, test et état des notifications de l'appareil (utilisateur connecté).
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("subscribe"), subscription: pushSubscriptionSchema }),
  z.object({ action: z.literal("unsubscribe"), endpoint: z.string().url().max(2048) }),
  z.object({ action: z.literal("test") }),
  z.object({ action: z.literal("status") }),
]);

export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { id, settings } = await requireCloudPaperUser(event);
  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) throw createError({ statusCode: 422, statusMessage: "Commande de notification invalide." });
  const body = parsed.data;
  if (body.action === "subscribe") {
    await savePushSubscription(settings, id, body.subscription, getHeader(event, "user-agent"));
    const sent = await sendPushToUser(settings, id, [{ title: "🔔 Notifications activées", body: "Vous serez prévenu à chaque ouverture et clôture de position PAPER, et chaque soir avec le résumé du jour.", tag: "welcome" }]);
    return { ok: true, sent, devices: await countPushSubscriptions(settings, id) };
  }
  if (body.action === "unsubscribe") {
    await deletePushSubscription(settings, id, body.endpoint);
    return { ok: true, devices: await countPushSubscriptions(settings, id) };
  }
  if (body.action === "test") {
    const sent = await sendPushToUser(settings, id, [{ title: "🔔 Test TradeBot IA", body: "Les notifications fonctionnent sur cet appareil. PAPER uniquement · LIVE OFF.", tag: "test" }]);
    return { ok: sent > 0, sent, devices: await countPushSubscriptions(settings, id) };
  }
  return { ok: true, devices: await countPushSubscriptions(settings, id) };
});
