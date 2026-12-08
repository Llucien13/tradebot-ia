import { defineHandler } from "nitro";
import { getHeader, setResponseHeader } from "nitro/h3";
import { listCloudPaperAccounts, verifyCronRequest } from "../../../utils/cloud-paper";
import { goldTradingHours, sendPushToUser } from "../../../utils/cloud-push";
import { isAsiaSlot } from "../../../../src/lib/paper/gold-m15-model";

// Chien de garde appelé toutes les heures par pg_cron (minute 8) : si le moteur est en marche
// mais qu'aucun cycle n'a tourné depuis plus de 40 min pendant les heures de marché, on prévient.
// Fenêtre 40–100 min : une ou deux alertes au maximum par panne.
const asiaWindow = (t: number) => { const d = new Date(t), wd = d.getUTCDay(), h = d.getUTCHours(); return wd >= 1 && wd <= 5 && h >= 7 && h < 23; };

export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const settings = await verifyCronRequest(getHeader(event, "authorization"));
  const now = Date.now();
  if (!goldTradingHours(now) || !goldTradingHours(now - 40 * 60_000)) return { checked: 0, alerts: 0, marketOpen: false };
  const accounts = await listCloudPaperAccounts(settings);
  let checked = 0, alerts = 0;
  const alerted = new Set<string>();
  for (const account of accounts) {
    if (account.kind !== "GOLD_M15" || !account.running) continue;
    // Range asiatique : volontairement non avancé hors de sa fenêtre (semaine 07:00–23:00 UTC) sans position ouverte.
    // Sans cette exclusion, fausse alerte chaque nuit (constat du 08/12/2026, 01:08 heure de Paris).
    if (isAsiaSlot(account.slot) && !account.state.positions.length && !(asiaWindow(now) && asiaWindow(now - 40 * 60_000))) continue;
    checked++;
    const last = account.state.lastCycle?.at ?? account.state.resumedAt ?? null;
    if (last === null) continue;
    const ageMin = Math.round((now - last) / 60_000);
    if (ageMin < 40 || ageMin > 100 || alerted.has(account.user_id)) continue;
    alerted.add(account.user_id);
    alerts += await sendPushToUser(settings, account.user_id, [{
      title: "⚠️ Le bot ne tourne plus",
      body: `Aucun cycle depuis ${ageMin} min pendant les heures de marché. Ouvrez l’application pour vérifier l’état du système.`,
      tag: "watchdog",
    }]);
  }
  return { checked, alerts, marketOpen: true };
});
