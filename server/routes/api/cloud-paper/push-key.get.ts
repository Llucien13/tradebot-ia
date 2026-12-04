import { defineHandler } from "nitro";
import { createError, setResponseHeader } from "nitro/h3";
import { vapidKeys } from "../../../utils/cloud-push";

// Clé publique des notifications (publique par nature, nécessaire à l'abonnement du navigateur).
export default defineHandler(event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  try {
    return { publicKey: vapidKeys().publicKey };
  } catch {
    throw createError({ statusCode: 503, statusMessage: "Notifications indisponibles sur le serveur." });
  }
});
