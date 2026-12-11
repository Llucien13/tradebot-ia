import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  type ChartSymbol,
  clearCloudPaperSession,
  readCloudAccounts,
  readCloudMarket,
  readCloudPaperJournal,
  readCloudPaperSession,
  hasStoredCloudSession,
  readCloudPaperState,
  setCloudPaperRunning,
  setupGoldM15CloudPaper,
  signInCloudPaper,
  type CloudAccountSummary,
  type CloudMarketBar,
  type CloudPaperSession,
  type CloudPaperSnapshot,
} from "@/lib/cloud-paper-api";
import { ASIA_SLOTS, GOLD_SLOT_CAPITAL, GOLD_SLOT_LABEL, goldCapitalSchema, goldSlotSchema, isGoldM15State, SWING_SLOTS, type GoldM15State } from "@/lib/paper/gold-m15-model";
import { SWING_CONFIGS } from "@/lib/paper/swing-pullback";
import { ASIA_CONFIGS } from "@/lib/paper/asian-range";
import { COMBO_LABEL, COMBO_SLOTS, isComboSlot, mergeJournals, mergeSnapshots, type ViewSlot } from "@/lib/pro/combo";

// Source unique de l'application Monitoring PRO : le compte PAPER Cloud GOLD M15 (Supabase).
// PAPER uniquement, LIVE OFF : aucune action ici ne peut atteindre un broker.

export type CloudJournalEvent = Awaited<ReturnType<typeof readCloudPaperJournal>>[number];
/** Marché affiché pour un compte : forex pour les comptes EUR/USD H4 et range, or pour les autres (combinés compris). */
export function symbolOfSlot(slot: ViewSlot): ChartSymbol {
  if (isComboSlot(slot)) return "XAU/USD";
  const sid = SWING_SLOTS[slot], aid = ASIA_SLOTS[slot];
  return (sid ? SWING_CONFIGS[sid].symbol : aid ? ASIA_CONFIGS[aid].symbol : "XAU/USD") as ChartSymbol;
}

export interface CloudMarket { symbol: ChartSymbol; candles: CloudMarketBar[]; lastBar: string | null; updatedAt: string | null }

interface CloudValue {
  checkingSession: boolean;
  session: CloudPaperSession | null;
  snapshot: CloudPaperSnapshot | null;
  gold: GoldM15State | null;
  journal: CloudJournalEvent[];
  market: CloudMarket | null;
  chartSymbol: ChartSymbol;
  /** Compte affiché : 20k (« main »), 40k ou 80k. */
  slot: ViewSlot;
  setSlot: (slot: ViewSlot) => void;
  accounts: CloudAccountSummary[];
  marketError: string;
  error: string;
  notice: string;
  busy: boolean;
  refreshing: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  createAccount: (capital: number) => Promise<void>;
  setRunning: (running: boolean) => Promise<void>;
  clearMessages: () => void;
}

const Context = createContext<CloudValue | null>(null);

export function useCloud() {
  const value = useContext(Context);
  if (!value) throw new Error("useCloud doit être utilisé dans CloudProvider.");
  return value;
}

const message = (reason: unknown, fallback: string) => reason instanceof Error ? reason.message : fallback;

const SLOT_KEY = "tradebot.pro.account";
const storedSlot = (): ViewSlot => {
  try {
    const raw = window.localStorage.getItem(SLOT_KEY) ?? "main";
    return raw in COMBO_SLOTS ? raw as ViewSlot : goldSlotSchema.catch("main").parse(raw);
  } catch { return "main"; }
};

export function CloudProvider({ children }: { children: ReactNode }) {
  const [slot, setSlotState] = useState<ViewSlot>(storedSlot);
  const [accounts, setAccounts] = useState<CloudAccountSummary[]>([]);
  const [checkingSession, setChecking] = useState(true);
  const [session, setSession] = useState<CloudPaperSession | null>(null);
  const [snapshot, setSnapshot] = useState<CloudPaperSnapshot | null>(null);
  const [journal, setJournal] = useState<CloudJournalEvent[]>([]);
  const [market, setMarket] = useState<CloudMarket | null>(null);
  const [marketError, setMarketError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Dernier état connu de chaque compte : affichage immédiat au changement de compte, mise à jour en arrière-plan.
  const cache = useRef(new Map<ViewSlot, { snapshot: CloudPaperSnapshot; journal: CloudJournalEvent[] }>());
  const slotRef = useRef(slot);
  slotRef.current = slot;

  const expire = useCallback((reason: unknown) => {
    if (reason instanceof Error && reason.message.includes("Session Cloud expirée")) setSession(null);
  }, []);

  const loadState = useCallback(async (active: CloudPaperSession) => {
    const asked = slot;
    setRefreshing(true);
    try {
      let nextSnapshot: CloudPaperSnapshot, nextJournal: CloudJournalEvent[], nextAccounts: Awaited<ReturnType<typeof readCloudAccounts>> | null;
      if (isComboSlot(slot)) {
        // Compte combiné : les comptes réels sont lus puis additionnés.
        const subs = COMBO_SLOTS[slot];
        const [snaps, journals, acc] = await Promise.all([
          Promise.all(subs.map(s => readCloudPaperState(active, s))), Promise.all(subs.map(s => readCloudPaperJournal(active, s))), readCloudAccounts(active).catch(() => null),
        ]);
        nextSnapshot = mergeSnapshots(snaps, COMBO_LABEL[slot]); nextJournal = mergeJournals(...journals); nextAccounts = acc;
      } else {
        [nextSnapshot, nextJournal, nextAccounts] = await Promise.all([
          readCloudPaperState(active, slot), readCloudPaperJournal(active, slot), readCloudAccounts(active).catch(() => null),
        ]);
      }
      cache.current.set(asked, { snapshot: nextSnapshot, journal: nextJournal });
      if (nextAccounts) setAccounts(nextAccounts);
      // Réponse arrivée après un changement de compte : gardée en cache, pas affichée sur le mauvais compte.
      if (slotRef.current !== asked) return;
      setSnapshot(nextSnapshot);
      setJournal(nextJournal);
      setError("");
    } catch (reason) {
      setError(message(reason, "Lecture du compte PAPER Cloud impossible."));
      expire(reason);
    } finally {
      setRefreshing(false);
    }
  }, [expire, slot]);

  // Graphique du marché du compte affiché (or, EUR/USD, USD/JPY ou GBP/USD).
  // Connu dès le changement de compte (sans attendre son état) : pas d'ancien graphique sous un mauvais nom.
  const chartSymbol: ChartSymbol = symbolOfSlot(slot);
  const marketCache = useRef(new Map<ChartSymbol, CloudMarket>());
  const chartSymbolRef = useRef(chartSymbol);
  chartSymbolRef.current = chartSymbol;
  const loadMarket = useCallback(async (active: CloudPaperSession) => {
    const asked = chartSymbol;
    try {
      const next = await readCloudMarket(active, asked);
      marketCache.current.set(asked, next);
      if (chartSymbolRef.current !== asked) return;
      setMarket(next);
      setMarketError("");
    } catch (reason) {
      expire(reason);
      // Erreur d'un autre marché (changement en cours) : jamais affichée sur ce graphique.
      if (chartSymbolRef.current !== asked) return;
      setMarketError(message(reason, `Bougies ${asked} indisponibles.`));
      // Nouvel essai rapide plutôt que d'attendre le prochain passage (60 s).
      window.setTimeout(() => { if (chartSymbolRef.current === asked && !marketCache.current.has(asked)) void loadMarketRef.current?.(active); }, 5_000);
    }
  }, [expire, chartSymbol]);
  const loadMarketRef = useRef<typeof loadMarket | null>(null);
  loadMarketRef.current = loadMarket;
  useEffect(() => { setMarket(marketCache.current.get(chartSymbol) ?? null); setMarketError(""); }, [chartSymbol]);

  useEffect(() => {
    let alive = true;
    readCloudPaperSession()
      .then(stored => { if (alive && stored) setSession(stored); })
      .catch(reason => {
        if (!alive) return;
        // Réseau absent ou lent au lancement : on garde la session enregistrée au lieu de
        // renvoyer vers l'écran de connexion ; seule une session réellement expirée déconnecte.
        if (hasStoredCloudSession() && !(reason instanceof Error && reason.message.includes("Session Cloud expirée"))) setSession({ authenticated: true });
        else setError(message(reason, "Vérification de la session impossible."));
      })
      .finally(() => { if (alive) setChecking(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!session) { cache.current.clear(); setSnapshot(null); setJournal([]); setMarket(null); return; }
    void loadState(session);
    void loadMarket(session);
    // Le moteur tourne toutes les 15 min : 30 s pour l'état, 60 s pour les bougies suffisent largement.
    const stateTimer = window.setInterval(() => { if (!document.hidden) void loadState(session); }, 30_000);
    const marketTimer = window.setInterval(() => { if (!document.hidden) void loadMarket(session); }, 60_000);
    const onVisible = () => { if (!document.hidden) { void loadState(session); void loadMarket(session); } };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(stateTimer); window.clearInterval(marketTimer); document.removeEventListener("visibilitychange", onVisible); };
  }, [session, loadState, loadMarket]);

  const run = useCallback(async (task: () => Promise<void>, fallback: string) => {
    setBusy(true); setError(""); setNotice("");
    try { await task(); } catch (reason) { setError(message(reason, fallback)); expire(reason); } finally { setBusy(false); }
  }, [expire]);

  const value = useMemo<CloudValue>(() => ({
    checkingSession, session, snapshot, journal, market, chartSymbol, marketError, error, notice, busy, refreshing, slot, accounts,
    setSlot: next => {
      if (next === slot) return;
      try { window.localStorage.setItem(SLOT_KEY, next); } catch { /* préférence facultative */ }
      const known = cache.current.get(next);
      setSnapshot(known?.snapshot ?? null); setJournal(known?.journal ?? []); setError(""); setNotice("");
      slotRef.current = next;
      setSlotState(next);
    },
    gold: snapshot?.state && isGoldM15State(snapshot.state) ? snapshot.state : null,
    login: (email, password) => run(async () => { setSession(await signInCloudPaper(email.trim(), password)); }, "Connexion impossible."),
    logout: () => run(async () => { await clearCloudPaperSession(); setSession(null); }, "Déconnexion impossible."),
    refresh: async () => { if (session) await Promise.all([loadState(session), loadMarket(session)]); },
    createAccount: capital => run(async () => {
      if (!session) return;
      if (isComboSlot(slot)) {
        // Compte combiné : crée d'un coup les sous-comptes manquants (moteurs arrêtés).
        const missing = COMBO_SLOTS[slot].filter(s => !accounts.find(a => a.slot === s)?.configured);
        for (const s of missing) await setupGoldM15CloudPaper(session, GOLD_SLOT_CAPITAL[s], false, s);
        setNotice(missing.length ? `${COMBO_LABEL[slot]} : ${missing.length} sous-compte(s) créé(s). Le moteur reste arrêté jusqu’au démarrage.` : "Tous les sous-comptes existent déjà.");
        await loadState(session);
        return;
      }
      const amount = slot === "main" ? goldCapitalSchema.parse(capital) : GOLD_SLOT_CAPITAL[slot];
      const result = await setupGoldM15CloudPaper(session, amount, false, slot);
      setNotice(`Compte PAPER ${GOLD_SLOT_LABEL[slot]} créé (${result.initialCapital.toLocaleString("fr-FR")} €). Le moteur reste arrêté jusqu’au démarrage.`);
      await loadState(session);
    }, "Création du compte impossible."),
    setRunning: running => run(async () => {
      if (!session) return;
      if (isComboSlot(slot)) {
        // Compte combiné : démarre ou met en pause tous les sous-comptes (révision relue pour chacun).
        let changed = 0;
        for (const s of COMBO_SLOTS[slot]) {
          const snap = await readCloudPaperState(session, s);
          if (!snap.configured || snap.running === running || snap.revision == null) continue;
          await setCloudPaperRunning(session, running, snap.revision, s); changed++;
        }
        setNotice(running ? `${COMBO_LABEL[slot]} : ${changed} sous-compte(s) démarré(s). LIVE reste désactivé.` : `${COMBO_LABEL[slot]} : ${changed} sous-compte(s) en pause. Les positions ouvertes restent gérées.`);
        await loadState(session);
        return;
      }
      if (snapshot?.revision == null) return;
      await setCloudPaperRunning(session, running, snapshot.revision, slot);
      setNotice(running ? "Moteur PAPER démarré. LIVE reste désactivé, aucun ordre réel." : "Nouvelles entrées en pause. Les positions ouvertes restent gérées.");
      await loadState(session);
    }, "Commande refusée."),
    clearMessages: () => { setError(""); setNotice(""); },
  }), [checkingSession, session, snapshot, journal, market, chartSymbol, marketError, error, notice, busy, refreshing, slot, accounts, run, loadState, loadMarket]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
