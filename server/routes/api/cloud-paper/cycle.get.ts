import { defineHandler } from "nitro";
import { getHeader, setResponseHeader } from "nitro/h3";
import { advancePaper } from "../../../../src/lib/paper/engine";
import { advanceGoldM15 } from "../../../../src/lib/paper/gold-m15-engine";
import { NEWS_DAY_BLOCK_IDS } from "../../../../src/lib/paper/gold-m15-news";
import {
  commitCloudPaperCycle,
  listCloudPaperAccounts,
  verifyCronRequest,
  type GoldCloudPaperRow,
  type LegacyCloudPaperRow,
} from "../../../utils/cloud-paper";
import { cloudGoldEventsForCycle, cloudPaperEventsForCycle, cloudPaperFeedFreshness } from "../../../utils/cloud-paper-state";
import { getAsiaCandles, getGoldM15Feed, getPaperMarketFeed, getSwingCandles, getTwelveDataApiKey } from "../../../utils/paper-market-feed";
import { ASIA_SLOTS, isAsiaSlot, isMixSlot, mixGroupOf, isSwingSlot, SWING_SLOTS } from "../../../../src/lib/paper/gold-m15-model";
import { mergeStates } from "../../../../src/lib/pro/combo";
import { ASIA_CONFIGS, asianRangeSeries, quoteToEurBars } from "../../../../src/lib/paper/asian-range";
import type { GoldM15Feed } from "../../../../src/lib/paper/gold-m15-engine";
import { SWING_CONFIGS, swingSeriesForM15, swingSignalsAllOffsets } from "../../../../src/lib/paper/swing-pullback";
import { saveGoldMarket, saveMarket } from "../../../utils/cloud-paper-market";
import { accountsCycleMessages, dayLossWarning, isDailySummaryCycle, overviewSummaryMessage, pushAlreadySent, sendPushToUser, type AccountCycle } from "../../../utils/cloud-push";
import type { GoldM15State, GoldSlot } from "../../../../src/lib/paper/gold-m15-model";
import { ftmoChallenge } from "../../../../src/lib/pro/ftmo";
import { detectAnomalies } from "../../../../src/lib/pro/anomalies";
import { strategyOfSlot } from "../../../../src/lib/pro/overview";
import { MIX_GROUPS } from "../../../../src/lib/paper/gold-m15-model";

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
  const active = accounts.filter((account): account is GoldCloudPaperRow =>
    account.kind === "GOLD_M15" && (account.running || account.state.positions.length > 0));
  // Comptes GOLD M15 et comptes d'essai « repli dans la tendance » (même moteur de gestion, signaux différents).
  const gold = active.filter(account => !isSwingSlot(account.slot) && !isAsiaSlot(account.slot));
  const swing = active.filter(account => isSwingSlot(account.slot));
  // Comptes d'essai « cassure du range asiatique » (USD/JPY, GBP/USD, EUR/USD).
  const asia = active.filter(account => isAsiaSlot(account.slot));
  if (!legacy.length && !goldConfigured) return { processed: 0, message: "Aucun compte Cloud PAPER actif." };

  let committed = 0, conflicts = 0, errors = 0, barsProcessed = 0, marketBars = 0, notified = 0;

  if (goldConfigured) {
    // Même téléchargement que le moteur (2 crédits Twelve Data) : il alimente aussi le graphique,
    // y compris quand le compte est en pause. Un échec d'enregistrement du graphique n'arrête pas le cycle.
    const feed = await getGoldM15Feed(getTwelveDataApiKey());
    try {
      marketBars = await saveGoldMarket(settings, feed);
      // Graphique EUR/USD : bougies déjà téléchargées pour la conversion en euros (0 crédit).
      await saveMarket(settings, feed, "EUR/USD", feed.eurusd);
    } catch (error) {
      console.error("Bougies du graphique non enregistrées :", error instanceof Error ? error.message : "erreur inconnue");
    }
    // Notifications regroupées par utilisateur : un même signal sur 20k / 40k / 80k = une seule alerte.
    const changes = new Map<string, AccountCycle[]>();
    // EUR/USD H4 : bougies H1 Twelve Data (1 crédit, seulement si un compte d'essai est actif) regroupées en H4 UTC ;
    // gestion des positions sur l'EUR/USD M15 déjà téléchargé pour la conversion en euros.
    const swingSeries: Map<string, (closed: typeof feed.xau) => ReturnType<typeof swingSeriesForM15>> = new Map();
    const swingIds = new Set(swing.map(account => SWING_SLOTS[account.slot]));
    if (swingIds.has("EURUSD_H4")) {
      try {
        const cfg = SWING_CONFIGS.EURUSD_H4;
        // 4 découpages H4 (0, 1, 2, 3 h) calculés sur les mêmes bougies H1 : aucun crédit supplémentaire.
        const signals = swingSignalsAllOffsets(await getSwingCandles("EUR/USD", "1h", getTwelveDataApiKey()), cfg, feed.fetchedAt);
        swingSeries.set("EURUSD_H4", closed => swingSeriesForM15(closed, signals, cfg));
      } catch (error) {
        errors++;
        console.error("Bougies EUR/USD H1 indisponibles :", error instanceof Error ? error.message : "erreur inconnue");
      }
    }
    if (swingIds.has("XAUUSD_DONCH_H1")) {
      // Or · cassure Donchian H1 : bougies H1 reconstruites depuis le XAU/USD M15 déjà téléchargé (0 crédit).
      const cfg = SWING_CONFIGS.XAUUSD_DONCH_H1;
      const signals = swingSignalsAllOffsets(feed.xau, cfg, feed.fetchedAt);
      swingSeries.set("XAUUSD_DONCH_H1", closed => swingSeriesForM15(closed, signals, cfg));
    }
    // Comptes d'essai forex H4 du 26/12/2026 (USD/CAD canal de régression, USD/CHF croisement EMA et rebond Bollinger) :
    // M15 du marché (1 crédit par marché et par cycle, seulement si un compte de ce marché est actif ; les deux USD/CHF partagent
    // le même téléchargement), regroupées en H4 pour les signaux et utilisées telles quelles pour gérer les positions.
    // Conversion en euros par l'EUR/USD M15 déjà téléchargé (EUR/CAD = EUR/USD × USD/CAD, EUR/CHF = EUR/USD × USD/CHF).
    const FOREX_SWING = { USDCAD_REG_H4: { symbol: "USD/CAD", quote: "CAD" }, USDCHF_EMA_H4: { symbol: "USD/CHF", quote: "CHF" }, USDCHF_BB_H4: { symbol: "USD/CHF", quote: "CHF" } } as const;
    const swingFeeds = new Map<string, GoldM15Feed>();
    const forexMarkets = new Map<string, Promise<GoldM15Feed["xau"]>>();
    for (const [id, m] of Object.entries(FOREX_SWING) as [keyof typeof FOREX_SWING, (typeof FOREX_SWING)[keyof typeof FOREX_SWING]][]) {
      if (!swingIds.has(id)) continue;
      try {
        const cfg = SWING_CONFIGS[id];
        if (!forexMarkets.has(m.symbol)) forexMarkets.set(m.symbol, getAsiaCandles(m.symbol, getTwelveDataApiKey()));
        const market = await forexMarkets.get(m.symbol)!;
        const signals = swingSignalsAllOffsets(market, cfg, feed.fetchedAt);
        swingSeries.set(id, closed => swingSeriesForM15(closed, signals, cfg));
        swingFeeds.set(id, { ...feed, xau: market, eurusd: quoteToEurBars(market, feed.eurusd, { quote: m.quote }) });
      } catch (error) {
        errors++;
        console.error(`Bougies ${m.symbol} M15 indisponibles :`, error instanceof Error ? error.message : "erreur inconnue");
      }
    }
    // Range asiatique : M15 du marché téléchargé (1 crédit) seulement en semaine de 07:00 à 23:00 UTC
    // (entrées 07:00–09:00, expiration 14 h) ou si une position est ouverte ; l'EUR/USD M15 est déjà là.
    const asiaFeeds = new Map<string, GoldM15Feed>();
    const nowUTC = new Date(feed.fetchedAt), wd = nowUTC.getUTCDay(), hr = nowUTC.getUTCHours();
    const inWindow = wd >= 1 && wd <= 5 && hr >= 7 && hr < 23;
    for (const id of new Set(asia.filter(a => inWindow || a.state.positions.length > 0).map(a => ASIA_SLOTS[a.slot]!))) {
      const cfg = ASIA_CONFIGS[id];
      try {
        const market = cfg.symbol === "EUR/USD" ? feed.eurusd : await getAsiaCandles(cfg.symbol, getTwelveDataApiKey());
        asiaFeeds.set(id, { ...feed, xau: market, eurusd: quoteToEurBars(market, feed.eurusd, cfg) });
        // Graphique USD/JPY ou GBP/USD : mêmes bougies (0 crédit en plus) ; best-effort.
        if (cfg.symbol !== "EUR/USD") await saveMarket(settings, feed, cfg.symbol, market).catch(error => console.error(`Graphique ${cfg.symbol} non enregistré :`, error instanceof Error ? error.message : "erreur inconnue"));
      } catch (error) {
        errors++;
        console.error(`Bougies ${cfg.symbol} M15 indisponibles :`, error instanceof Error ? error.message : "erreur inconnue");
      }
    }
    // Compte « Tout-en-un 80k » : sous-comptes avancés ici, règles FTMO appliquées ensuite au total.
    const mixNext = new Map<string, GoldCloudPaperRow["state"]>();
    for (const account of [...gold, ...swing, ...asia]) {
      try {
        const swingId = SWING_SLOTS[account.slot], asiaId = ASIA_SLOTS[account.slot];
        // Filtre « jour d'annonce » (10/12/2026) : la liste des stratégies fait foi, y compris pour les comptes créés avant.
        const strategyId = swingId ?? asiaId;
        if (strategyId) {
          const on = NEWS_DAY_BLOCK_IDS.has(strategyId);
          if (on) account.state.rules.cloudOverlay.newsDayBlock = true; else delete account.state.rules.cloudOverlay.newsDayBlock;
        }
        if (swingId && !swingSeries.has(swingId)) continue; // pas de bougies longues : on retente au cycle suivant
        if (asiaId && !asiaFeeds.has(asiaId)) continue; // hors fenêtre ou bougies indisponibles : rattrapage au cycle suivant
        const next = asiaId
          ? advanceGoldM15(account.state, asiaFeeds.get(asiaId)!, { signals: closed => asianRangeSeries(closed, ASIA_CONFIGS[asiaId]) })
          : swingId
          ? advanceGoldM15(account.state, swingId === "EURUSD_H4" ? { ...feed, xau: feed.eurusd } : swingFeeds.get(swingId) ?? feed, { signals: swingSeries.get(swingId) })
          : advanceGoldM15(account.state, feed);
        barsProcessed += next.lastCycle?.barsProcessed ?? 0;
        if (isMixSlot(account.slot)) { mixNext.set(`${account.user_id}|${account.slot}`, next); continue; }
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
    const mixRows = accounts.filter((account): account is GoldCloudPaperRow => account.kind === "GOLD_M15" && isMixSlot(account.slot));
    // Un groupe = un utilisateur × un Tout-en-un (20k, 40k ou 80k).
    for (const key of new Set(mixRows.map(row => `${row.user_id}|${mixGroupOf(row.slot)}`))) {
      const userId = key.split("|")[0];
      const rows = mixRows.filter(row => `${row.user_id}|${mixGroupOf(row.slot)}` === key);
      const nexts = rows.map(row => mixNext.get(`${userId}|${row.slot}`) ?? null);
      if (nexts.every(n => n === null)) continue;
      try {
        const before = ftmoChallenge(mergeStates(rows.map(r => r.state)), feed.fetchedAt);
        const after = ftmoChallenge(mergeStates(rows.map((r, i) => nexts[i] ?? r.state)), feed.fetchedAt);
        let ftmo: AccountCycle["ftmo"] = null;
        if (after.breached && rows.some((r, i) => (nexts[i] ?? r.state).running)) {
          // Limite FTMO dépassée sur le total : tous les sous-comptes en pause (positions ouvertes gérées jusqu'à leur sortie).
          rows.forEach((r, i) => { const n = nexts[i] ?? structuredClone(r.state); n.running = false; nexts[i] = n; });
          ftmo = { kind: after.dailyLoss >= after.dailyLimit ? "breach-daily" : "breach-total", loss: after.dailyLoss >= after.dailyLimit ? after.dailyLoss : after.totalLoss, limit: after.dailyLoss >= after.dailyLimit ? after.dailyLimit : after.totalLimit };
        } else if (after.passed && !before.passed) {
          ftmo = { kind: "passed", profit: after.profit, days: after.days, initial: after.initial };
        }
        for (let i = 0; i < rows.length; i++) {
          const next = nexts[i]; if (!next) continue;
          if (await commitCloudPaperCycle(settings, rows[i], next, cloudGoldEventsForCycle(rows[i].state, next))) {
            committed++;
            const list = changes.get(userId) ?? [];
            list.push({ slot: rows[i].slot, previous: rows[i].state, next, ftmo });
            ftmo = null;
            changes.set(userId, list);
          } else conflicts++;
        }
      } catch (error) {
        errors++;
        console.error("Cycle Tout-en-un refusé :", error instanceof Error ? error.message : "erreur inconnue");
      }
    }
    // Notifications best-effort : une erreur d'envoi n'annule jamais le cycle.
    const summary = isDailySummaryCycle(feed.fetchedAt);
    for (const [userId, list] of changes) notified += await sendPushToUser(settings, userId, accountsCycleMessages(list, false, feed.fetchedAt));
    // Alerte perte du jour à −2 % sur le compte 80k (une par jour), calculée sur l'état le plus récent de chaque compte.
    {
      const latest = new Map<string, Partial<Record<GoldSlot, { state: GoldM15State; running: boolean }>>>();
      for (const row of accounts) if (row.kind === "GOLD_M15") { const m = latest.get(row.user_id) ?? {}; m[row.slot] = { state: row.state, running: row.running }; latest.set(row.user_id, m); }
      for (const [userId, list] of changes) { const m = latest.get(userId) ?? {}; for (const c of list) m[c.slot] = { state: c.next, running: c.next.running }; latest.set(userId, m); }
      for (const [userId, states] of latest) {
        try {
          const warning = dayLossWarning(states, feed.fetchedAt);
          if (warning?.tag && !(await pushAlreadySent(settings, userId, warning.tag))) notified += await sendPushToUser(settings, userId, [warning]);
        } catch (error) { console.error("Alerte perte du jour non calculée :", error instanceof Error ? error.message : "erreur inconnue"); }
        // Détecteur d'anomalies (25/12/2026) sur le compte 80k : une notification par anomalie, jamais de correction automatique.
        try {
          for (const slot of MIX_GROUPS.mix) {
            const a = states[slot as GoldSlot];
            if (!a) continue;
            for (const x of detectAnomalies(slot, strategyOfSlot(slot as GoldSlot)?.def.short ?? slot, a.state, feed.fetchedAt)) {
              if (await pushAlreadySent(settings, userId, x.tag)) continue;
              notified += await sendPushToUser(settings, userId, [{ title: "🔎 Anomalie détectée (compte 80k)", body: `${x.text} Rien n'a été modifié : à vérifier. (PAPER)`, tag: x.tag }]);
            }
          }
        } catch (error) { console.error("Contrôle d'anomalies non réalisé :", error instanceof Error ? error.message : "erreur inconnue"); }
      }
    }
    if (summary) {
      // Bilan du soir : tous les comptes de l'utilisateur (y compris ceux non avancés à ce cycle), état le plus récent.
      const byUser = new Map<string, Partial<Record<GoldSlot, { state: GoldM15State; running: boolean }>>>();
      for (const row of accounts) if (row.kind === "GOLD_M15") { const m = byUser.get(row.user_id) ?? {}; m[row.slot] = { state: row.state, running: row.running }; byUser.set(row.user_id, m); }
      for (const [userId, list] of changes) { const m = byUser.get(userId) ?? {}; for (const c of list) m[c.slot] = { state: c.next, running: c.next.running }; byUser.set(userId, m); }
      for (const [userId, states] of byUser) notified += await sendPushToUser(settings, userId, [overviewSummaryMessage(states, feed.fetchedAt)]);
    }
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
    processed: legacy.length + gold.length + swing.length + asia.length,
    gold: gold.length,
    swing: swing.length,
    asia: asia.length,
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
