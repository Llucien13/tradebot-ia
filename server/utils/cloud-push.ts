import { createHash, createECDH } from "node:crypto";
import webpush from "web-push";
import { z } from "zod";
import { serviceRequest } from "./cloud-paper";
import { GOLD_SLOT_LABEL, GOLD_SLOT_SHORT, GOLD_SLOTS, type GoldM15State, type GoldSlot } from "../../src/lib/paper/gold-m15-model";
import { exitLabels } from "../../src/lib/pro/metrics";
import { computeOverview, STRATEGY_ROWS, strategyOfSlot } from "../../src/lib/pro/overview";
import { computeReference } from "../../src/lib/pro/reference";

// Notifications Web Push (iPhone en application d'écran d'accueil, PC). PAPER uniquement, LIVE OFF.
// La clé VAPID est dérivée côté serveur d'un secret déjà présent (VAPID_PRIVATE_KEY si défini,
// sinon CRON_SECRET) : aucune clé supplémentaire à stocker ni à manipuler. Si ce secret change,
// les appareils doivent simplement réactiver les notifications.
type Settings = Parameters<typeof serviceRequest>[0];

export interface PushMessage {
  title: string;
  body: string;
  tag?: string;
  url?: string;
}

let vapidCache: { publicKey: string; privateKey: string } | null = null;

export function vapidKeys() {
  if (vapidCache) return vapidCache;
  const explicit = process.env.VAPID_PRIVATE_KEY?.trim();
  const seedSource = process.env.CRON_SECRET?.trim();
  let privateKey: Buffer;
  if (explicit) privateKey = Buffer.from(explicit, "base64url");
  else if (seedSource && seedSource.length >= 16) privateKey = createHash("sha256").update(`tradebot-vapid-v1:${seedSource}`).digest();
  else throw new Error("Clé de notification indisponible (secret serveur absent).");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(privateKey);
  vapidCache = { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: privateKey.toString("base64url") };
  return vapidCache;
}

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).refine(value => value.startsWith("https://"), "HTTPS requis"),
  keys: z.object({ p256dh: z.string().min(16).max(256), auth: z.string().min(8).max(128) }),
});

const storedSchema = z.array(z.object({ endpoint: z.string(), p256dh: z.string(), auth: z.string() }));

export async function savePushSubscription(settings: Settings, userId: string, sub: z.infer<typeof pushSubscriptionSchema>, userAgent?: string) {
  await serviceRequest(settings, "cloud_push_subscriptions?on_conflict=endpoint", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ endpoint: sub.endpoint, user_id: userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: userAgent?.slice(0, 300) ?? null }),
  });
}

export async function deletePushSubscription(settings: Settings, userId: string, endpoint: string) {
  await serviceRequest(settings, `cloud_push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}&user_id=eq.${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  });
}

export async function countPushSubscriptions(settings: Settings, userId: string): Promise<number> {
  const rows = await serviceRequest<unknown>(settings, `cloud_push_subscriptions?select=endpoint&user_id=eq.${encodeURIComponent(userId)}`);
  return Array.isArray(rows) ? rows.length : 0;
}

/** Envoie à tous les appareils de l'utilisateur ; supprime les abonnements expirés. Ne lève jamais. */
export async function sendPushToUser(settings: Settings, userId: string, messages: PushMessage[]): Promise<number> {
  if (!messages.length) return 0;
  let sent = 0;
  const delivered = messages.map(() => 0);
  try {
    const keys = vapidKeys();
    const rows = storedSchema.parse(await serviceRequest<unknown>(settings, `cloud_push_subscriptions?select=endpoint,p256dh,auth&user_id=eq.${encodeURIComponent(userId)}`));
    for (const row of rows) {
      let ok = false;
      for (const message of messages) {
        try {
          await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            JSON.stringify({ url: "/", ...message }),
            { vapidDetails: { subject: "https://tradebot-ia-1ab6.vercel.app", publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 3600, urgency: "high" },
          );
          sent++;
          delivered[messages.indexOf(message)]++;
          ok = true;
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await deletePushSubscription(settings, userId, row.endpoint).catch(() => undefined);
            break;
          }
          console.error("Notification non envoyée :", status ?? "erreur réseau");
        }
      }
      if (ok) {
        await serviceRequest(settings, `cloud_push_subscriptions?endpoint=eq.${encodeURIComponent(row.endpoint)}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ last_success_at: new Date().toISOString() }),
        }).catch(() => undefined);
      }
    }
  } catch (error) {
    console.error("Notifications indisponibles :", error instanceof Error ? error.message : "erreur inconnue");
  }
  // Historique (best-effort) : chaque notification est gardée 90 jours, même si aucun appareil ne l'a reçue.
  await serviceRequest(settings, "cloud_push_history", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(messages.map((m, i) => ({ user_id: userId, title: m.title.slice(0, 300), body: m.body.slice(0, 2000), tag: m.tag?.slice(0, 200) ?? null, delivered: delivered[i] }))),
  }).catch(error => console.error("Historique des notifications non enregistré :", error instanceof Error ? error.message : "erreur inconnue"));
  return sent;
}

/** Dernières notifications de l'utilisateur (plus récentes d'abord). */
export async function readPushHistory(settings: Settings, userId: string, limit = 100, before?: string) {
  const filter = before ? `&created_at=lt.${encodeURIComponent(before)}` : "";
  const rows = await serviceRequest<unknown>(settings, `cloud_push_history?select=id,title,body,tag,delivered,created_at&user_id=eq.${encodeURIComponent(userId)}${filter}&order=created_at.desc&limit=${limit}`);
  return z.array(z.object({ id: z.number(), title: z.string(), body: z.string(), tag: z.string().nullable(), delivered: z.number(), created_at: z.string() })).parse(rows);
}

const eur = (value: number, sign = false) =>
  `${sign && value > 0 ? "+" : ""}${value.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const pxDigits = (symbol?: string) => symbol === "EUR/USD" || symbol === "GBP/USD" ? 5 : symbol === "USD/JPY" ? 3 : 2;
const px = (value: number, symbol?: string) => value.toLocaleString("fr-FR", { minimumFractionDigits: pxDigits(symbol), maximumFractionDigits: pxDigits(symbol) });
const marketName = (symbol?: string) => symbol && symbol !== "XAU/USD" ? symbol : "or";

/** Notifications des positions ouvertes / clôturées pendant ce cycle. */
export function goldCycleMessages(previous: GoldM15State, next: GoldM15State): PushMessage[] {
  const messages: PushMessage[] = [];
  const known = new Set([...previous.positions.map(p => p.id), ...previous.trades.map(t => t.id)]);
  for (const p of [...next.positions, ...next.trades].filter(item => !known.has(item.id))) {
    messages.push({
      title: `📈 Position ouverte · ${p.side === 1 ? "BUY" : "SELL"} or`,
      body: `Entrée ${px(p.entry)} · SL ${px(p.sl)} · TP ${px(p.tp)} · ${p.lots} lot · risque ${eur(p.riskEUR)} (PAPER)`,
      tag: `open-${p.id}`,
    });
  }
  const knownTrades = new Set(previous.trades.map(t => t.id));
  for (const t of next.trades.filter(trade => !knownTrades.has(trade.id))) {
    messages.push({
      title: `${t.pnlEUR >= 0 ? "✅" : "❌"} Position clôturée · ${eur(t.pnlEUR, true)}`,
      body: `${t.side === 1 ? "BUY" : "SELL"} or ${px(t.entry)} → ${px(t.exit)} · ${exitLabels[t.reason]} · solde ${eur(next.balance)} (PAPER)`,
      tag: `close-${t.id}`,
    });
  }
  return messages;
}

const parisKey = (time: number) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(time);

/** Cycle du résumé quotidien : premier passage après 22:00 UTC, du lundi au vendredi. */
export function isDailySummaryCycle(now: number) {
  const d = new Date(now);
  return d.getUTCDay() >= 1 && d.getUTCDay() <= 5 && d.getUTCHours() === 22 && d.getUTCMinutes() < 15;
}

export function dailySummaryMessage(state: GoldM15State, now: number): PushMessage {
  const today = parisKey(now);
  const trades = state.trades.filter(t => parisKey(t.exitTime) === today);
  const pnl = trades.reduce((sum, t) => sum + t.pnlEUR, 0);
  const wins = trades.filter(t => t.pnlEUR > 0).length;
  const total = state.balance - state.account.initialCapital;
  return {
    title: `📊 Résumé du jour · ${eur(pnl, true)}`,
    body: `${trades.length} trade${trades.length > 1 ? "s" : ""} clôturé${trades.length > 1 ? "s" : ""} (${wins} gagnant${wins > 1 ? "s" : ""}) · ${state.positions.length} position${state.positions.length > 1 ? "s" : ""} ouverte${state.positions.length > 1 ? "s" : ""} · total ${eur(total, true)} (PAPER)`,
    tag: `summary-${today}`,
  };
}

/** Marché de l'or ouvert (hors pause quotidienne 21:00–23:00 UTC et week-end). */
export function goldTradingHours(now: number) {
  const d = new Date(now);
  const day = d.getUTCDay(), hour = d.getUTCHours();
  if (day === 6) return false;
  if (day === 0) return hour >= 23;
  if (hour === 21 || hour === 22) return false;
  if (day === 5) return hour < 21;
  return true;
}

/* ───────── Plusieurs comptes (20k / 40k / 80k) ───────── */

export type FtmoEvent =
  | { kind: "breach-daily" | "breach-total"; loss: number; limit: number }
  | { kind: "passed"; profit: number; days: number; initial: number };
export interface AccountCycle { slot: GoldSlot; previous: GoldM15State; next: GoldM15State; ftmo?: FtmoEvent | null }

/** Notification « challenge échoué » ou « objectif atteint » d'un compte. */
export function ftmoMessage(slot: GoldSlot, event: FtmoEvent): PushMessage {
  const mix = slot.startsWith("mix");
  const name = mix ? `Tout-en-un ${slot.startsWith("mix20") ? "20k" : slot.startsWith("mix40") ? "40k" : "80k"}` : GOLD_SLOT_LABEL[slot];
  if (event.kind === "passed") {
    return {
      title: `🏆 Objectif FTMO atteint · compte ${name}`,
      body: `${eur(event.profit, true)} (+${(event.profit / event.initial * 100).toFixed(1).replace(".", ",")} %) en ${event.days} jours de trading. Le compte continue de trader. (PAPER)`,
      tag: `ftmo-passed-${slot}`,
    };
  }
  return {
    title: `⛔ Challenge FTMO échoué · compte ${name}`,
    body: `${event.kind === "breach-daily" ? "Perte du jour" : "Perte totale"} ${eur(event.loss)} ≥ ${eur(event.limit)} (${event.kind === "breach-daily" ? "5" : "10"} %). ${mix ? "Tous les sous-comptes mis en pause" : "Moteur mis en pause"} ; les positions ouvertes restent gérées. (PAPER)`,
    tag: `ftmo-breach-${slot}`,
  };
}

const order: readonly GoldSlot[] = GOLD_SLOTS;
const label = (slot: GoldSlot) => GOLD_SLOT_SHORT[slot];

/**
 * Regroupe les notifications de tous les comptes d'un utilisateur : les comptes partagent les signaux,
 * donc une ouverture ou une clôture identique ne produit qu'une alerte, avec le détail par compte.
 */
export function accountsCycleMessages(list: AccountCycle[], summary: boolean, now: number): PushMessage[] {
  const items = [...list].sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  if (items.length === 1 && items[0].slot === "main") {
    const only = items[0];
    const messages = goldCycleMessages(only.previous, only.next);
    if (only.ftmo) messages.push(ftmoMessage(only.slot, only.ftmo));
    if (summary) messages.push(dailySummaryMessage(only.next, now));
    return messages;
  }
  const messages: PushMessage[] = [];
  const opens = new Map<string, { slot: GoldSlot; p: GoldM15State["positions"][number] }[]>();
  const closes = new Map<string, { slot: GoldSlot; t: GoldM15State["trades"][number] }[]>();
  const symbolOf = new Map<string, string>();
  for (const { slot, previous, next } of items) {
    // Clé = stratégie + marché + position : or M15, or H1 et EUR/USD au même instant restent séparés.
    const sym = next.rules.symbol, strat = next.rules.name;
    const known = new Set([...previous.positions.map(p => p.id), ...previous.trades.map(t => t.id)]);
    for (const p of [...next.positions, ...next.trades].filter(item => !known.has(item.id))) { const k = `${strat}|${sym}|${p.id}`; symbolOf.set(k, sym); opens.set(k, [...(opens.get(k) ?? []), { slot, p }]); }
    const knownTrades = new Set(previous.trades.map(t => t.id));
    for (const t of next.trades.filter(trade => !knownTrades.has(trade.id))) { const k = `${strat}|${sym}|${t.id}`; symbolOf.set(k, sym); closes.set(k, [...(closes.get(k) ?? []), { slot, t }]); }
  }
  // Notification courte : nom de la stratégie, montant du plus petit compte classique (20k en général), multiplicateur des autres tailles.
  const pick = <T extends { slot: GoldSlot }>(group: T[]) => {
    const info = group.map(g => ({ g, s: strategyOfSlot(g.slot) }));
    // Depuis le 23/12/2026 : montant du compte de référence (Tout-en-un 80k, sous-comptes mix-*), celui que Lucien suit.
    const ref = info.find(x => x.s?.inMix && x.s.tier === 80000) ?? info.filter(x => x.s && !x.s.inMix).sort((x, y) => x.s!.tier - y.s!.tier)[0] ?? info.sort((x, y) => (x.s?.tier ?? 0) - (y.s?.tier ?? 0))[0];
    const tiers = [...new Set(info.filter(x => x.s && !x.s.inMix).map(x => x.s!.tier))].sort((x, y) => x - y);
    return { ref: ref.g, name: ref.s?.def.short ?? marketName(ref.g.slot), tier: ref.s?.tier ?? 20000, tiers: ref.s?.inMix ? [] : tiers, mix: !!ref.s?.inMix };
  };
  const scale = (tier: number, tiers: number[]) => tiers.filter(t => t !== tier).map(t => `×${t / tier} en ${t / 1000}k`).join(", ");
  for (const [id, group] of opens) {
    const { ref, name } = pick(group); const p = ref.p, sym = symbolOf.get(id);
    messages.push({
      title: `📈 ${name} · ${p.side === 1 ? "achat" : "vente"}`,
      body: `Entrée ${px(p.entry, sym)} · stop ${px(p.sl, sym)} · objectif ${px(p.tp, sym)} (PAPER)`,
      tag: `open-${id}`,
    });
  }
  for (const [id, group] of closes) {
    const { ref, name, tier, tiers, mix } = pick(group); const t = ref.t, sym = symbolOf.get(id);
    const others = scale(tier, tiers);
    messages.push({
      title: `${t.pnlEUR > 0 ? "✅" : "❌"} ${name} · ${eur(t.pnlEUR, true)}`,
      body: `${t.side === 1 ? "Achat" : "Vente"} ${px(t.entry, sym)} → ${px(t.exit, sym)} · ${exitLabels[t.reason]} · ${mix ? "compte FTMO 80k" : `compte ${tier / 1000}k${others ? ` (${others})` : ""}`} (PAPER)`,
      tag: `close-${id}`,
    });
  }
  for (const item of items) if (item.ftmo) messages.push(ftmoMessage(item.slot, item.ftmo));
  if (summary) messages.push(overviewSummaryMessage(Object.fromEntries(items.map(i => [i.slot, { state: i.next, running: i.next.running }])), now));
  return messages;
}

/** Résumé du soir : une ligne par stratégie active aujourd'hui (comptes 20k), puis semaine et total. */
/**
 * Bilan du soir (23/12/2026) : celui du compte FTMO 80k (Tout-en-un), le vendredi c'est le bilan de la semaine.
 * Sans compte Tout-en-un, ancien bilan par taille de compte.
 */
export function overviewSummaryMessage(states: Partial<Record<GoldSlot, { state: GoldM15State; running: boolean } | null>>, now: number): PushMessage {
  const ref = computeReference(states, now);
  if (ref.configured) {
    const friday = new Date(now).getUTCDay() === 5;
    const p = friday ? ref.periods.week : ref.periods.today;
    const n = p.wins + p.losses, total = ref.equity - ref.capital, left = ref.ftmo.target - total;
    return {
      title: `${friday ? "📅 Bilan de la semaine" : "📊 Bilan du jour"} · ${eur(p.net, true)} (compte 80k)`,
      body: `${n} trade${n > 1 ? "s" : ""} terminé${n > 1 ? "s" : ""} : ${p.wins} gagnant${p.wins > 1 ? "s" : ""}, ${p.losses} perdant${p.losses > 1 ? "s" : ""}${friday ? "" : ` · semaine ${eur(ref.periods.week.net, true)}`}\nTotal ${eur(total, true)} · ${left > 0 ? `objectif FTMO : il reste ${eur(left)}` : "objectif FTMO atteint"} · ${ref.positions.length} position${ref.positions.length > 1 ? "s" : ""} ouverte${ref.positions.length > 1 ? "s" : ""} (PAPER)`,
      tag: `summary-${parisKey(now)}`,
    };
  }
  const tier = ([20000, 40000, 80000] as const).find(t => STRATEGY_ROWS.some(d => !d.variant && d.slots[t].every(s => states[s]))) ?? 20000;
  const o = computeOverview(states, tier, now);
  const active = o.rows.filter(r => !r.variant && r.configured && r.today !== 0);
  const lines = active.length
    ? active.map(r => `${r.today > 0 ? "✅" : "❌"} ${r.short} ${eur(r.today, true)}`)
    : ["Aucun trade clôturé aujourd'hui"];
  return {
    title: `📊 Bilan du jour · ${eur(o.total.today, true)} (comptes ${tier / 1000}k)`,
    body: `${lines.join("\n")}\nSemaine ${eur(o.total.week, true)} · Total ${eur(o.total.total, true)} · ${o.total.open} position${o.total.open > 1 ? "s" : ""} ouverte${o.total.open > 1 ? "s" : ""} (PAPER)`,
    tag: `summary-${parisKey(now)}`,
  };
}

/**
 * Alerte « perte du jour » (23/12/2026) : compte FTMO 80k à −2 % (−1 600 €) sur la journée, positions ouvertes comprises,
 * bien avant la limite FTMO de −5 %. Une seule alerte par jour (étiquette datée, vérifiée dans l'historique).
 */
export const DAY_LOSS_WARN = 0.02;
export function dayLossWarning(states: Partial<Record<GoldSlot, { state: GoldM15State; running: boolean } | null>>, now: number): PushMessage | null {
  const ref = computeReference(states, now);
  if (!ref.configured) return null;
  const warn = -ref.capital * DAY_LOSS_WARN;
  if (ref.ftmo.dayResult > warn) return null;
  return {
    title: `⚠️ Perte du jour ${eur(ref.ftmo.dayResult, true)} (compte 80k)`,
    body: `Plus de 2 % perdus aujourd'hui, positions ouvertes comprises. Limite FTMO : ${eur(ref.ftmo.dayLimit)} (5 %), il reste ${eur(ref.ftmo.dayResult - ref.ftmo.dayLimit)} de marge. Le bot continue selon ses règles. (PAPER)`,
    tag: `daywarn-${parisKey(now)}`,
  };
}

/** Vrai si une notification avec cette étiquette a déjà été envoyée (historique des 90 derniers jours). */
export async function pushAlreadySent(settings: Settings, userId: string, tag: string): Promise<boolean> {
  try {
    const rows = await serviceRequest<unknown>(settings, `cloud_push_history?select=id&user_id=eq.${encodeURIComponent(userId)}&tag=eq.${encodeURIComponent(tag)}&limit=1`);
    return Array.isArray(rows) && rows.length > 0;
  } catch { return true; }
}
