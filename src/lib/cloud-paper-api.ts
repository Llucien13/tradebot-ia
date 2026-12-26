// Seul le module de connexion de Supabase est chargé (allègement du 23/12/2026) : l'application ne lit jamais la base
// directement, tout passe par /api. supabase-js complet ajoutait stockage, temps réel et requêtes SQL inutiles.
import { AuthClient, type Session } from "@supabase/auth-js";
type SupabaseClient = { auth: InstanceType<typeof AuthClient> };
import { z } from "zod";
import { accountInputSchema, paperCapitalSchema, paperStateSchema } from "@/lib/paper/model";
import { goldCapitalSchema, goldRulesSchema, goldSlotSchema, goldStateSchema, type GoldSlot } from "@/lib/paper/gold-m15-model";
import { strategySchema } from "@/lib/strategies";
import type { Overview } from "@/lib/pro/overview";
import { cloudMonitorJournalSchema, cloudMonitorSnapshotSchema } from "@/lib/cloud-monitor-model";
import type { ReferenceSummary } from "@/lib/pro/reference";

const setupSchema = z.object({
  account: accountInputSchema.extend({ initialCapital: paperCapitalSchema }),
  strategy: strategySchema,
});
const storageKey = "tradebot.cloud-paper.session.v1";
let publicConfigPending: Promise<{ url: string; anonKey: string }> | null = null;
let cloudClientPending: Promise<SupabaseClient> | null = null;

export interface CloudPaperSession {
  authenticated: true;
}

export interface CloudPaperSnapshot {
  configured: boolean;
  revision: number | null;
  running: boolean;
  lastCycleAt: string | null;
  state: z.infer<typeof paperStateSchema> | z.infer<typeof goldStateSchema> | null;
  /** Legacy strategy, GOLD M15 rules, or the archived legacy strategy kept after a migration. */
  strategy: z.infer<typeof strategySchema> | z.infer<typeof goldRulesSchema> | null;
}

const snapshotStateSchema = z.union([goldStateSchema, paperStateSchema]);
const snapshotStrategySchema = z.union([goldRulesSchema, strategySchema]);

async function config() {
  if (!publicConfigPending) {
    publicConfigPending = fetch("/api/cloud-paper/public-config", {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    }).then(async response => {
      if (!response.ok) throw new Error("Configuration publique Supabase indisponible côté serveur.");
      const parsed = z.object({
        url: z.string().url().refine(value => {
          try {
            const url = new URL(value);
            return url.protocol === "https:" && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
          } catch {
            return false;
          }
        }),
        anonKey: z.string().min(20).max(4096).refine(value =>
          /^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(value)
          || value.split(".").length === 3 && value.split(".").every(part => /^[A-Za-z0-9_-]+$/.test(part)),
        ),
      }).safeParse(await response.json());
      if (!parsed.success) throw new Error("Configuration publique Supabase absente ou invalide.");
      return parsed.data;
    }).catch(error => {
      publicConfigPending = null;
      if (error instanceof Error && error.message.startsWith("Configuration publique Supabase")) throw error;
      throw new Error("Impossible de joindre la configuration Cloud. Réessayez dans quelques instants.");
    });
  }
  return publicConfigPending;
}

async function cloudAuthClient(): Promise<SupabaseClient> {
  if (!cloudClientPending) {
    cloudClientPending = config().then(({ url, anonKey }) => {
      if (typeof window === "undefined") throw new Error("La connexion Cloud doit être ouverte dans un navigateur.");
      let storage: Storage;
      try {
        // Session conservée sur l'appareil (choix de l'utilisateur, 04/12/2026) : on reste connecté
        // à l'application iPhone / PC jusqu'à « Se déconnecter ». L'ancienne session d'onglet est effacée.
        storage = window.localStorage;
        window.sessionStorage?.removeItem(storageKey);
      } catch {
        throw new Error("Le stockage de session est indisponible dans ce navigateur.");
      }
      // Mêmes réglages que createClient de supabase-js (adresse /auth/v1, clé publique en en-tête, même clé de stockage) :
      // la session déjà enregistrée sur l'iPhone et le PC reste valable.
      return { auth: new AuthClient({
        url: `${url.replace(/\/+$/, "")}/auth/v1`,
        headers: { Authorization: `Bearer ${anonKey}`, apikey: anonKey },
        autoRefreshToken: true,
        detectSessionInUrl: false,
        persistSession: true,
        storage,
        storageKey,
      }) };
    }).catch(error => {
      cloudClientPending = null;
      throw error;
    });
  }
  return cloudClientPending;
}

function authErrorMessage(error: unknown, purpose: "login" | "session"): string {
  const details = typeof error === "object" && error !== null
    ? error as { status?: unknown; name?: unknown }
    : {};
  const status = typeof details.status === "number" ? details.status : null;
  const name = typeof details.name === "string" ? details.name : "";
  if (name === "AuthInvalidTokenResponseError") return "La réponse d’authentification Supabase est invalide ou non prise en charge.";
  if (purpose === "login" && (status === 400 || status === 401)) {
    return "Adresse e-mail ou mot de passe invalide.";
  }
  if (status === 429) return "Trop de tentatives de connexion. Réessayez plus tard.";
  if (purpose === "session" && (status === 400 || status === 401)) {
    return "Session Cloud expirée; reconnectez-vous.";
  }
  if (status !== null && status >= 500) return "Le service d’authentification Cloud est temporairement indisponible.";
  if (name === "AuthRetryableFetchError" || error instanceof TypeError) {
    return "Impossible de joindre Supabase. Vérifiez votre connexion puis réessayez.";
  }
  if (purpose === "login") return "La réponse d’authentification Supabase est invalide ou non prise en charge.";
  return "Impossible de vérifier la session Cloud. Réessayez ou reconnectez-vous.";
}

function authenticatedSession(session: Session | null): CloudPaperSession | null {
  return session ? { authenticated: true } : null;
}

/** Une session est enregistrée sur l'appareil (même si le réseau ne permet pas de la vérifier). */
export function hasStoredCloudSession(): boolean {
  try {
    return typeof window !== "undefined" && Boolean(window.localStorage.getItem(storageKey));
  } catch {
    return false;
  }
}

export async function readCloudPaperSession(): Promise<CloudPaperSession | null> {
  const client = await cloudAuthClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(authErrorMessage(error, "session"));
  return authenticatedSession(data.session);
}

export async function clearCloudPaperSession(): Promise<void> {
  if (!cloudClientPending) {
    try {
      window.localStorage.removeItem(storageKey);
      window.sessionStorage?.removeItem(storageKey);
      return;
    } catch {
      throw new Error("Impossible d’effacer la session Cloud dans ce navigateur.");
    }
  }
  const client = await cloudClientPending;
  const { error } = await client.auth.signOut({ scope: "local" });
  if (error) throw new Error(authErrorMessage(error, "session"));
}

export async function signInCloudPaper(email: string, password: string): Promise<CloudPaperSession> {
  const client = await cloudAuthClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(authErrorMessage(error, "login"));
  if (!data.session) {
    throw new Error(data.user
      ? "La confirmation de l’adresse e-mail est nécessaire avant la connexion."
      : "Supabase n’a pas retourné de session Cloud valide.");
  }
  return { authenticated: true };
}

/** Adresse e-mail du compte connecté (27/12/2026). */
export async function readCloudAccountEmail(): Promise<string | null> {
  const client = await cloudAuthClient();
  const { data } = await client.auth.getSession();
  return data.session?.user.email ?? null;
}

const accountErrorMessage = (error: { message?: string; status?: number; code?: string }) => {
  const m = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
  if (m.includes("email_exists") || m.includes("already been registered")) return "Cette adresse e-mail est déjà utilisée.";
  if (m.includes("same_password") || m.includes("should be different")) return "Le nouveau mot de passe doit être différent de l’ancien.";
  if (m.includes("weak_password") || m.includes("password should")) return "Mot de passe trop faible : au moins 8 caractères, mélangez lettres et chiffres.";
  if (m.includes("email_address_invalid") || m.includes("invalid format")) return "Adresse e-mail invalide.";
  if (m.includes("reauthentication")) return "Par sécurité, déconnectez-vous puis reconnectez-vous avant de réessayer.";
  if (error.status === 429) return "Trop de tentatives. Réessayez plus tard.";
  return "Modification impossible pour le moment. Réessayez plus tard.";
};

/**
 * Changement d'adresse e-mail (27/12/2026) : Supabase envoie un lien de confirmation ; l'adresse ne change qu'après le clic.
 * Selon les réglages Supabase, un lien est aussi envoyé à l'ancienne adresse et les deux doivent être confirmés.
 */
export async function changeCloudEmail(newEmail: string): Promise<void> {
  const client = await cloudAuthClient();
  const redirect = typeof window !== "undefined" ? window.location.origin : undefined;
  const { error } = await client.auth.updateUser({ email: newEmail.trim() }, redirect ? { emailRedirectTo: redirect } : undefined);
  if (error) throw new Error(accountErrorMessage(error));
}

/** Changement de mot de passe (27/12/2026) : l'ancien mot de passe est vérifié par une reconnexion avant d'enregistrer le nouveau. */
export async function changeCloudPassword(currentPassword: string, newPassword: string): Promise<void> {
  const client = await cloudAuthClient();
  const { data } = await client.auth.getSession();
  const email = data.session?.user.email;
  if (!email) throw new Error("Session Cloud expirée; reconnectez-vous.");
  const check = await client.auth.signInWithPassword({ email, password: currentPassword });
  if (check.error) throw new Error(check.error.status === 400 ? "Mot de passe actuel incorrect." : authErrorMessage(check.error, "login"));
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw new Error(accountErrorMessage(error));
}

async function cloudRequest<T>(
  path: string,
  session: CloudPaperSession,
  method = "GET",
  body?: unknown,
): Promise<T> {
  if (!session.authenticated) throw new Error("Session Cloud expirée; reconnectez-vous.");
  const client = await cloudAuthClient();
  const { data: authData, error: authError } = await client.auth.getSession();
  if (authError) throw new Error(authErrorMessage(authError, "session"));
  if (!authData.session) throw new Error("Session Cloud expirée; reconnectez-vous.");

  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${authData.session.access_token}`,
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Réponse Cloud PAPER illisible (HTTP ${response.status}).`);
  }
  if (response.status === 401) {
    await clearCloudPaperSession();
    throw new Error("Session Cloud expirée; reconnectez-vous.");
  }
  if (!response.ok) {
    const error = z.object({ statusMessage: z.string().optional(), message: z.string().optional() }).safeParse(payload);
    throw new Error(error.success
      ? error.data.statusMessage || error.data.message || `Cloud PAPER : HTTP ${response.status}.`
      : `Cloud PAPER : HTTP ${response.status}.`);
  }
  return payload as T;
}

export async function readCloudPaperState(session: CloudPaperSession, account: GoldSlot = "main") {
  const response = await cloudRequest<unknown>(`/api/cloud-paper/state?account=${account}`, session);
  const parsed = z.object({
    configured: z.boolean(),
    revision: z.number().int().nonnegative().nullable(),
    running: z.boolean(),
    lastCycleAt: z.string().datetime({ offset: true }).nullable().optional(),
    state: snapshotStateSchema.nullable(),
    strategy: snapshotStrategySchema.nullable(),
  }).safeParse(response);
  if (!parsed.success) throw new Error("État Cloud PAPER invalide; aucun état local n’est substitué.");
  return { ...parsed.data, lastCycleAt: parsed.data.lastCycleAt ?? null } as CloudPaperSnapshot;
}

export async function setupCloudPaper(
  session: CloudPaperSession,
  account: z.infer<typeof setupSchema>["account"],
  strategy: z.infer<typeof strategySchema>,
) {
  return cloudRequest<{ configured: boolean; running: boolean; initialCapital: number; currency: string }>(
    "/api/cloud-paper/setup",
    session,
    "POST",
    setupSchema.parse({ account, strategy }),
  );
}

export async function setupGoldM15CloudPaper(
  session: CloudPaperSession,
  initialCapital: z.infer<typeof goldCapitalSchema>,
  migrateLegacy = false,
  account: GoldSlot = "main",
) {
  return cloudRequest<{ configured: boolean; running: boolean; engine: "GOLD_M15"; initialCapital: number; currency: string; migrated?: boolean }>(
    "/api/cloud-paper/setup",
    session,
    "POST",
    { engine: "GOLD_M15", initialCapital: goldCapitalSchema.parse(initialCapital), migrateLegacy, account },
  );
}

export async function setCloudPaperRunning(
  session: CloudPaperSession,
  running: boolean,
  expectedRevision: number,
  account: GoldSlot = "main",
) {
  return cloudRequest<{ configured: boolean; revision: number; running: boolean; state: CloudPaperSnapshot["state"] }>(
    "/api/cloud-paper/control",
    session,
    "POST",
    { running, expectedRevision, account },
  );
}

export async function readCloudPaperJournal(session: CloudPaperSession, account: GoldSlot = "main") {
  const response = await cloudRequest<unknown>(`/api/cloud-paper/journal?limit=100&account=${account}`, session);
  const parsed = z.object({
    events: z.array(z.object({
      event_id: z.string(),
      event_type: z.enum(["SIGNAL", "POSITION_OPENED", "POSITION_CLOSED", "ENTRY_CANCELLED"]),
      occurred_at: z.string().datetime({ offset: true }),
      payload: z.record(z.string(), z.unknown()),
    })),
  }).safeParse(response);
  if (!parsed.success) throw new Error("Journal Cloud PAPER invalide.");
  return parsed.data.events;
}

/** Bilan par stratégie (20k, 40k, 80k). */
export interface OverviewPayload { tiers: Overview[]; lastCycle: string | null; at: number; reference: ReferenceSummary | null }
export async function readCloudOverview(session: CloudPaperSession): Promise<OverviewPayload> {
  const response = await cloudRequest<unknown>("/api/cloud-paper/overview", session);
  const sums = { today: z.number(), week: z.number(), total: z.number(), wins: z.number(), losses: z.number(), open: z.number() };
  const row = z.object({ key: z.string(), label: z.string(), short: z.string(), variant: z.boolean(), configured: z.boolean(), running: z.boolean(), ...sums, streak: z.number().default(0), maxStreak: z.number().default(0) });
  const position = z.object({ key: z.string(), label: z.string(), slot: z.string(), symbol: z.string(), side: z.number(), entry: z.number(), sl: z.number(), tp: z.number(), lots: z.number(), entryTime: z.number(), floating: z.number().nullable() });
  const parsed = z.object({
    at: z.number().default(() => Date.now()), lastCycle: z.string().nullable().default(null),
    // Compte de référence (Tout-en-un 80k) : calculé par le serveur, repris tel quel.
    reference: z.object({ periods: z.object({}).passthrough(), strategies: z.array(z.unknown()) }).passthrough().nullable().default(null),
    tiers: z.array(z.object({ tier: z.union([z.literal(20000), z.literal(40000), z.literal(80000)]), rows: z.array(row), total: z.object(sums), positions: z.array(position).default([]), days: z.record(z.string(), z.object({ pnl: z.number(), n: z.number() })).default({}) })),
  }).safeParse(response);
  if (!parsed.success) throw new Error("Bilan invalide.");
  return parsed.data as unknown as OverviewPayload;
}

export interface CloudPushHistoryItem { id: number; title: string; body: string; tag: string | null; delivered: number; created_at: string }

/** Historique des notifications envoyées (90 jours, plus récentes d'abord). */
export async function readCloudPushHistory(session: CloudPaperSession, before?: string, limit = 100): Promise<CloudPushHistoryItem[]> {
  const q = `limit=${limit}${before ? `&before=${encodeURIComponent(before)}` : ""}`;
  const response = await cloudRequest<unknown>(`/api/cloud-paper/notifications?${q}`, session);
  const parsed = z.object({
    notifications: z.array(z.object({ id: z.number(), title: z.string(), body: z.string(), tag: z.string().nullable(), delivered: z.number(), created_at: z.string() })),
  }).safeParse(response);
  if (!parsed.success) throw new Error("Historique des notifications invalide.");
  return parsed.data.notifications as CloudPushHistoryItem[];
}

export async function readCloudMonitorState(session: CloudPaperSession) {
  const response = await cloudRequest<unknown>("/api/paper-monitor/state", session);
  const parsed = z.object({
    configured: z.boolean(),
    snapshot: cloudMonitorSnapshotSchema.nullable(),
    syncedAt: z.string().datetime({ offset: true }).nullable(),
  }).safeParse(response);
  if (!parsed.success) throw new Error("État du monitoring PC Cloud invalide.");
  return parsed.data;
}

export async function readCloudMonitorJournal(session: CloudPaperSession, offset = 0, limit = 50) {
  const query = new URLSearchParams({ offset: String(offset), limit: String(limit) });
  const response = await cloudRequest<unknown>(`/api/paper-monitor/journal?${query}`, session);
  const parsed = cloudMonitorJournalSchema.safeParse(response);
  if (!parsed.success) throw new Error("Journal du monitoring PC Cloud invalide.");
  return parsed.data;
}

/** Bougie compacte : [ouverture UTC en secondes, open, high, low, close]. */
export type CloudMarketBar = [number, number, number, number, number];

export type ChartSymbol = "XAU/USD" | "EUR/USD" | "USD/JPY" | "GBP/USD";
export interface CloudQuote { symbol: string; last: number | null; change: number | null; changePct?: number | null; high: number | null; low: number | null; time: number | null }
/** Observation du marché (façon MT5) : dernier prix et variation du jour des 4 marchés. */
export async function readCloudQuotes(session: CloudPaperSession): Promise<CloudQuote[]> {
  const response = await cloudRequest<unknown>("/api/cloud-paper/quotes", session);
  const n = z.number().nullable();
  const parsed = z.object({ quotes: z.array(z.object({ symbol: z.string(), last: n, change: n, changePct: n.optional(), high: n, low: n, time: n })) }).safeParse(response);
  if (!parsed.success) throw new Error("Cours invalides.");
  return parsed.data.quotes as CloudQuote[];
}

export async function readCloudMarket(session: CloudPaperSession, symbol: ChartSymbol = "XAU/USD") {
  const response = await cloudRequest<unknown>(`/api/cloud-paper/market?symbol=${encodeURIComponent(symbol)}`, session);
  const parsed = z.object({
    symbol: z.enum(["XAU/USD", "EUR/USD", "USD/JPY", "GBP/USD"]),
    timeframe: z.literal("M15"),
    candles: z.array(z.tuple([z.number().int().positive(), z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive()])),
    lastBar: z.string().nullable(),
    updatedAt: z.string().nullable(),
  }).safeParse(response);
  if (!parsed.success) throw new Error(`Bougies ${symbol} invalides.`);
  return { symbol: parsed.data.symbol as ChartSymbol, candles: parsed.data.candles as CloudMarketBar[], lastBar: parsed.data.lastBar ?? null, updatedAt: parsed.data.updatedAt ?? null };
}

export interface CloudPushResult { ok: boolean; sent?: number; devices: number }
const pushResultSchema = z.object({ ok: z.boolean(), sent: z.number().int().optional(), devices: z.number().int() });

/** Notifications de l'appareil : abonnement, désabonnement, test, état. */
export async function cloudPushCommand(
  session: CloudPaperSession,
  body: { action: "subscribe"; subscription: PushSubscriptionJSON } | { action: "unsubscribe"; endpoint: string } | { action: "test" } | { action: "status" },
): Promise<CloudPushResult> {
  const parsed = pushResultSchema.safeParse(await cloudRequest<unknown>("/api/cloud-paper/push", session, "POST", body));
  if (!parsed.success) throw new Error("Réponse des notifications illisible.");
  return parsed.data;
}

export async function readCloudPushKey(): Promise<string> {
  const response = await fetch("/api/cloud-paper/push-key", { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Notifications indisponibles sur le serveur.");
  const parsed = z.object({ publicKey: z.string().min(40).max(200) }).safeParse(await response.json());
  if (!parsed.success) throw new Error("Clé de notification invalide.");
  return parsed.data.publicKey;
}

export interface ManualTrade {
  id: string; symbol: string; side: "BUY" | "SELL"; lots: number; entry: number; exit: number | null;
  openedAt: number; closedAt: number | null; pnlEUR: number | null; note: string | null;
}
const manualListSchema = z.object({ trades: z.array(z.object({
  id: z.string(), symbol: z.string(), side: z.enum(["BUY", "SELL"]), lots: z.number(), entry: z.number(), exit: z.number().nullable(),
  openedAt: z.number(), closedAt: z.number().nullable(), pnlEUR: z.number().nullable(), note: z.string().nullable(),
})) });

export type ManualTradeCommand =
  | { action: "create"; trade: { symbol: string; side: "BUY" | "SELL"; lots: number; entry: number; exit: number | null; openedAt: string; closedAt: string | null; pnlEUR: number | null; note: string | null } }
  | { action: "close"; close: { id: string; exit: number; closedAt: string; pnlEUR: number } }
  | { action: "delete"; id: string };

/** Journal des trades manuels (aucun ordre envoyé). */
/** Export complet en JSON (comptes PAPER + trades manuels), pour garder une copie chez soi (25/12/2026). */
export async function readCloudExport(session: CloudPaperSession): Promise<unknown> {
  return cloudRequest<unknown>("/api/cloud-paper/export", session);
}

export async function readManualTrades(session: CloudPaperSession): Promise<ManualTrade[]> {
  const parsed = manualListSchema.safeParse(await cloudRequest<unknown>("/api/cloud-paper/manual", session));
  if (!parsed.success) throw new Error("Journal manuel illisible.");
  return parsed.data.trades as ManualTrade[];
}

export async function manualTradeCommand(session: CloudPaperSession, command: ManualTradeCommand): Promise<ManualTrade[]> {
  const parsed = manualListSchema.safeParse(await cloudRequest<unknown>("/api/cloud-paper/manual", session, "POST", command));
  if (!parsed.success) throw new Error("Journal manuel illisible.");
  return parsed.data.trades as ManualTrade[];
}

export interface CloudAccountSummary {
  slot: GoldSlot; configured: boolean; running: boolean; capital: number;
  balance: number | null; equity: number | null; trades: number; positions: number;
}

/** Résumé des comptes PAPER 20k / 40k / 80k. */
export async function readCloudAccounts(session: CloudPaperSession): Promise<CloudAccountSummary[]> {
  const parsed = z.object({ accounts: z.array(z.object({
    slot: goldSlotSchema, configured: z.boolean(), running: z.boolean(), capital: z.number(),
    balance: z.number().nullable(), equity: z.number().nullable(), trades: z.number(), positions: z.number(),
  })) }).safeParse(await cloudRequest<unknown>("/api/cloud-paper/accounts", session));
  if (!parsed.success) throw new Error("Liste des comptes illisible.");
  return parsed.data.accounts as CloudAccountSummary[];
}
