import { defineHandler } from "nitro";
import { getHeader, setResponseHeader } from "nitro/h3";
import { advancePaper } from "../../../../src/lib/paper/engine";
import { advanceGoldM15 } from "../../../../src/lib/paper/gold-m15-engine";
import {
  commitCloudPaperCycle,
  listCloudPaperAccounts,
  verifyCronRequest,
  type GoldCloudPaperRow,
  type LegacyCloudPaperRow,
} from "../../../utils/cloud-paper";
import { cloudGoldEventsForCycle, cloudPaperEventsForCycle, cloudPaperFeedFreshness } from "../../../utils/cloud-paper-state";
import { getGoldM15Feed, getPaperMarketFeed, getTwelveDataApiKey } from "../../../utils/paper-market-feed";
import { saveGoldMarket } from "../../../utils/cloud-paper-market";
import { accountsCycleMessages, isDailySummaryCycle, sendPushToUser, type AccountCycle } from "../../../utils/cloud-push";
import { ftmoChallenge } from "../../../../src/lib/pro/ftmo";

// Called every 15 minutes by the Supabase scheduler (pg_cron) and GitHub Actions (backup),
// and once a day by the Vercel cron.
// The response only carries counters: it is visible in public workflow logs.
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const settings = await verifyCronRequest(getHeader(event, "authorization"));
  const accounts = await listCloudPaperAccounts(settings);
  const legacy = accounts.filter((account): account is LegacyCloudPaperRow =>
    account.kind === "LEGACY" && (account.running || account.state.position !== null || account.state.pending !== null));
  const goldConfigured = accounts.some(account => account.kind === "GOLD_M15");
  const gold = accounts.filter((account): account is GoldCloudPaperRow =>
    account.kind === "GOLD_M15" && (account.running || account.state.positions.length > 0));
  if (!legacy.length && !goldConfigured) return { processed: 0, message: "Aucun compte Cloud PAPER actif." };

  let committed = 0, conflicts = 0, errors = 0, barsProcessed = 0, marketBars = 0, notified = 0;

  if (goldConfigured) {
    // Même téléchargement que le moteur (2 crédits Twelve Data) : il alimente aussi le graphique,
    // y compris quand le compte est en pause. Un échec d'enregistrement du graphique n'arrête pas le cycle.
    const feed = await getGoldM15Feed(getTwelveDataApiKey());
    try {
      marketBars = await saveGoldMarket(settings, feed);
    } catch (error) {
      console.error("Bougies du graphique non enregistrées :", error instanceof Error ? error.message : "erreur inconnue");
    }
    // Notifications regroupées par utilisateur : un même signal sur 20k / 40k / 80k = une seule alerte.
    const changes = new Map<string, AccountCycle[]>();
    for (const account of gold) {
      try {
        const next = advanceGoldM15(account.state, feed);
        barsProcessed += next.lastCycle?.barsProcessed ?? 0;
        // Règles FTMO (simulation) : limite de perte dépassée = challenge échoué, moteur mis en pause
        // (les positions ouvertes restent gérées jusqu'à leur sortie). Objectif atteint = simple notification.
        const before = ftmoChallenge(account.state, feed.fetchedAt), after = ftmoChallenge(next, feed.fetchedAt);
        let ftmo: AccountCycle["ftmo"] = null;
        if (after.breached && next.running) {
          next.running = false;
          ftmo = { kind: after.dailyLoss >= after.dailyLimit ? "breach-daily" : "breach-total", loss: after.dailyLoss >= after.dailyLimit ? after.dailyLoss : after.totalLoss, limit: after.dailyLoss >= after.dailyLimit ? after.dailyLimit : after.totalLimit };
        } else if (after.passed && !before.passed) {
          ftmo = { kind: "passed", profit: after.profit, days: after.days, initial: after.initial };
        }
        if (await commitCloudPaperCycle(settings, account, next, cloudGoldEventsForCycle(account.state, next))) {
          committed++;
          const list = changes.get(account.user_id) ?? [];
          list.push({ slot: account.slot, previous: account.state, next, ftmo });
          changes.set(account.user_id, list);
        } else conflicts++;
      } catch (error) {
        errors++;
        console.error("Cycle GOLD M15 refusé :", error instanceof Error ? error.message : "erreur inconnue");
      }
    }
    // Notifications best-effort : une erreur d'envoi n'annule jamais le cycle.
    const summary = isDailySummaryCycle(feed.fetchedAt);
    for (const [userId, list] of changes) notified += await sendPushToUser(settings, userId, accountsCycleMessages(list, summary, feed.fetchedAt));
  }

  let waitingForFreshMarketData = false;
  if (legacy.length) {
    const feed = await getPaperMarketFeed(getTwelveDataApiKey());
    if (!cloudPaperFeedFreshness(feed).fresh) waitingForFreshMarketData = true;
    else {
      for (const account of legacy) {
        const strategy = account.running ? account.strategy : null;
        const next = advancePaper(account.state, strategy, feed);
        if (await commitCloudPaperCycle(settings, account, next, cloudPaperEventsForCycle(account.state, next))) committed++;
        else conflicts++;
      }
    }
  }

  return {
    processed: legacy.length + gold.length,
    gold: gold.length,
    legacy: legacy.length,
    committed,
    conflicts,
    errors,
    barsProcessed,
    marketBars,
    notified,
    ...(waitingForFreshMarketData ? { waitingForFreshMarketData } : {}),
  };
});
